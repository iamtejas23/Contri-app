#!/usr/bin/env node
// Checks that an APK is what we meant to build and that phones will accept it.
//
//   node scripts/verify-apk.mjs app.apk --version 1.5.0 --previous last-stable.apk
//   node scripts/verify-apk.mjs app.apk --version 1.5.2 --version-name 1.5.2-ci.42 --previous last-stable.apk --newest last-build.apk
//
// Test builds only differ in their version name. Nothing here can be skipped.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { buildTool, config, readRepoFile, ROOT, run, versionCodeFor } from './android-tools.mjs'
import { androidClient, readLocalConfig, REQUIRED_WEB_ENV } from './ci-config.mjs'

const attempt = (command, args) => {
  try { run(command, args); return true } catch { return false }
}
const listFiles = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(dir, join(entry.parentPath, entry.name)))

export const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')

/** What Android's installer looks at. */
export const readIdentity = (apk) => {
  const badging = run(buildTool('aapt2'), ['dump', 'badging', apk])
  let signature = ''
  try { signature = run(buildTool('apksigner'), ['verify', '--verbose', '--print-certs', apk]) } catch { /* reported as unsigned */ }
  const field = (pattern) => pattern.exec(badging)?.[1]
  return {
    packageId: field(/^package: name='([^']+)'/m),
    versionCode: Number(field(/versionCode='(\d+)'/)),
    versionName: field(/versionName='([^']+)'/),
    minSdk: Number(field(/^(?:minSdkVersion|sdkVersion):'(\d+)'/m)),
    targetSdk: Number(field(/^targetSdkVersion:'(\d+)'/m)),
    testOnly: /^testOnly|testOnly='-1'/m.test(badging),
    launchable: /^launchable-activity:/m.test(badging),
    permissions: [...new Set([...badging.matchAll(/^uses-permission[^:]*: name='([^']+)'/gm)].map((match) => match[1]))].sort(),
    nativeAbis: [...(field(/^native-code: (.+)$/m) || '').matchAll(/'([^']+)'/g)].map((match) => match[1]),
    certs: [...signature.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/g)].map((match) => match[1]),
    sha1Certs: [...signature.matchAll(/certificate SHA-1 digest: ([0-9a-f]{40})/g)].map((match) => match[1]),
    v1Signed: /v1 scheme[^\n]*: true/.test(signature),
    v2Signed: /v2 scheme[^\n]*: true/.test(signature),
  }
}

/** Problems that would stop the install, or that nobody has reviewed. Empty means good. */
export const identityProblems = (apk, { version, versionName = version, previous = null, newest = null }) => {
  const problems = []
  const expect = (label, actual, wanted) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) problems.push(`${label} is ${JSON.stringify(actual)}, expected ${JSON.stringify(wanted)}`)
  }
  expect('package ID', apk.packageId, config.packageId)
  expect('versionName', apk.versionName, versionName)
  expect('versionCode', apk.versionCode, versionCodeFor(version))
  expect('minSdk', apk.minSdk, config.minSdk)
  expect('targetSdk', apk.targetSdk, config.targetSdk)
  expect('native ABIs', apk.nativeAbis, config.nativeAbis)
  expect('permissions', apk.permissions, [...config.permissions].sort())
  if (apk.testOnly) problems.push('the APK is testOnly, which phones refuse to install')
  if (!apk.launchable) problems.push('there is no launcher activity')
  // Android 6 (minSdk 23) only reads v1 signatures; everything newer uses v2.
  if (!apk.v1Signed) problems.push('there is no valid v1 (JAR) signature')
  if (!apk.v2Signed) problems.push('there is no valid APK Signature Scheme v2 signature')
  expect('signing certificate', apk.certs, [config.signingCertSha256])
  if (previous) {
    expect('package ID of the previous release', previous.packageId, apk.packageId)
    expect('signing certificate compared with the previous release', apk.certs, previous.certs)
    if (!(apk.versionCode > previous.versionCode)) problems.push(`versionCode ${apk.versionCode} is not above the previous ${previous.versionCode}, so phones would refuse the update`)
  }
  if (newest) {
    // People may also have the newest CI build. Android accepts an equal versionCode, not a lower one.
    expect('signing certificate compared with the newest build', apk.certs, newest.certs)
    if (!(apk.versionCode >= newest.versionCode)) problems.push(`versionCode ${apk.versionCode} is below ${newest.versionCode} of the newest build ${newest.versionName}, so phones that have it would refuse the update`)
  }
  return problems
}

/** An interrupted or damaged file. Runs first, because nothing else can be read from one. */
export const archiveProblems = (apk) => {
  if (!existsSync(apk)) return ['there is no APK: the build did not finish']
  if (!attempt('unzip', ['-tqq', apk])) return ['the archive is corrupt or incomplete']
  return []
}

const ENTRIES = ['AndroidManifest.xml', 'resources.arsc', 'classes.dex', 'assets/capacitor.config.json', 'assets/capacitor.plugins.json', 'assets/public/index.html']

/** The unpacked APK in `dir` holds this exact web build and the native code of every plugin. */
export const assetProblems = ({ dir, dist, dependencies }) => {
  const absent = ENTRIES.filter((name) => !existsSync(join(dir, name)))
  if (absent.length) return absent.map((name) => `missing from the APK: ${name}`)
  if (!existsSync(join(dist, 'index.html'))) return ['dist/ is missing: run the web build first']

  const problems = []
  const packaged = join(dir, 'assets/public')
  // aapt leaves out dotfiles; see ignoreAssetsPattern in build.gradle.
  for (const file of listFiles(dist).filter((name) => !/(^|\/)\./.test(name))) {
    const target = join(packaged, file)
    if (!existsSync(target)) problems.push(`web asset missing from the APK: ${file}`)
    else if (sha256(target) !== sha256(join(dist, file))) problems.push(`web asset differs from dist/: ${file}`)
  }
  for (const [, path] of readFileSync(join(packaged, 'index.html'), 'utf8').matchAll(/(?:src|href)="\/([^"#?]+)"/g)) {
    if (!existsSync(join(packaged, path))) problems.push(`index.html points to a missing file: ${path}`)
  }

  const dex = readdirSync(dir).filter((name) => name.endsWith('.dex')).map((name) => readFileSync(join(dir, name)))
  const plugins = JSON.parse(readFileSync(join(dir, 'assets/capacitor.plugins.json'), 'utf8'))
  for (const { pkg, classpath } of plugins) {
    const descriptor = `L${classpath.replaceAll('.', '/')};`
    if (!dex.some((bytes) => bytes.includes(descriptor))) problems.push(`native code missing for ${pkg}`)
  }
  const registered = new Set(plugins.map(({ pkg }) => pkg))
  for (const name of Object.keys(dependencies)) {
    if (/^@capacitor(-firebase)?\//.test(name) && !['@capacitor/core', '@capacitor/android'].includes(name) && !registered.has(name)) {
      problems.push(`plugin not registered: ${name}`)
    }
  }
  if (JSON.parse(readFileSync(join(dir, 'assets/capacitor.config.json'), 'utf8')).server?.url) problems.push('the APK loads a development server')
  return problems
}

/** Sign-in, push and receipts need these values inside the APK. Names only: values never reach the log. */
export const firebaseProblems = ({ resources, scripts, env, services, sha1Certs }) => {
  const problems = []
  for (const name of REQUIRED_WEB_ENV) {
    if (!env[name] || !scripts.includes(env[name])) problems.push(`${name} is not in the web build, so sign-in, sync or receipts would fail`)
  }
  const client = androidClient(services)
  if (!client) return [...problems, `google-services.json has no app ${config.packageId}`]
  const oauth = client.oauth_client || []
  for (const [name, wanted] of Object.entries({
    google_app_id: client.client_info.mobilesdk_app_id,
    gcm_defaultSenderId: services.project_info?.project_number,
    project_id: services.project_info?.project_id,
    default_web_client_id: oauth.find((entry) => entry.client_type === 3)?.client_id,
  })) {
    const packaged = new RegExp(`string/${name}\\s+\\(\\) "([^"]*)"`).exec(resources)?.[1]
    if (!wanted || packaged !== wanted) problems.push(`${name} does not match google-services.json, so push or Google sign-in would fail`)
  }
  const registered = oauth.map((entry) => entry.android_info?.certificate_hash?.toLowerCase()).filter(Boolean)
  if (!sha1Certs.some((hash) => registered.includes(hash))) problems.push('Firebase does not list this signing certificate, so Google sign-in would fail')
  if (/-----BEGIN (?:RSA )?PRIVATE KEY-----\\?n?[A-Za-z0-9+/]{40}|"type":\s*"service_account"/.test(scripts)) problems.push('a server credential is inside the web build')
  return problems
}

const contentProblems = (apk, identity) => {
  const problems = []
  if (!attempt(buildTool('zipalign'), ['-c', '-P', '16', '4', apk])) problems.push('the archive is not aligned')
  const dir = mkdtempSync(join(tmpdir(), 'contri-apk-'))
  try {
    // unzip also fails when one pattern matches nothing; assetProblems names what is absent.
    attempt('unzip', ['-qq', '-o', apk, 'assets/*', '*.dex', 'resources.arsc', 'AndroidManifest.xml', '-d', dir])
    problems.push(...assetProblems({ dir, dist: join(ROOT, 'dist'), dependencies: JSON.parse(readRepoFile('package.json')).dependencies }))
    const packaged = join(dir, 'assets/public')
    const scripts = existsSync(packaged)
      ? listFiles(packaged).filter((name) => name.endsWith('.js')).map((name) => readFileSync(join(packaged, name), 'utf8')).join('\n')
      : ''
    problems.push(...firebaseProblems({ resources: run(buildTool('aapt2'), ['dump', 'resources', apk]), scripts, sha1Certs: identity.sha1Certs, ...readLocalConfig() }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return problems
}

const refuse = (problems) => {
  if (!problems.length) return
  console.error(`REFUSED:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { version: { type: 'string' }, 'version-name': { type: 'string' }, previous: { type: 'string' }, newest: { type: 'string' } },
  })
  const [apk] = positionals
  if (!apk || !values.version || !values.previous) {
    console.error('Usage: verify-apk.mjs <apk> --version X.Y.Z [--version-name X.Y.Z-ci.N] --previous <apk> [--newest <apk>]')
    process.exit(2)
  }
  refuse([...archiveProblems(apk), ...archiveProblems(values.previous).map((problem) => `previous release: ${problem}`),
    ...(values.newest ? archiveProblems(values.newest).map((problem) => `newest build: ${problem}`) : [])])
  const identity = readIdentity(apk)
  const previous = readIdentity(values.previous)
  const newest = values.newest ? readIdentity(values.newest) : null
  console.log(JSON.stringify({ size: statSync(apk).size, sha256: sha256(apk), ...identity }, null, 2))
  console.log(`Previous release: ${previous.versionName} (${previous.versionCode}), certificate ${previous.certs.join()}`)
  if (newest) console.log(`Newest build: ${newest.versionName} (${newest.versionCode}), certificate ${newest.certs.join()}`)
  refuse([...identityProblems(identity, { version: values.version, versionName: values['version-name'], previous, newest }), ...contentProblems(apk, identity)])
  console.log('All release checks passed.')
}
