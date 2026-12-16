#!/usr/bin/env node
// Checks that an APK is what we meant to build and that phones will accept it.
//
//   node scripts/verify-apk.mjs app.apk --version 1.5.0 --previous last-stable.apk
//   node scripts/verify-apk.mjs app.apk --version 1.5.0 --ci
//
// --ci skips the signer and the private app config, which CI does not have. An APK
// that passes only with --ci must never be published.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { buildTool, config, readRepoFile, ROOT, run, versionCodeFor } from './android-tools.mjs'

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
    v2Signed: /v2 scheme[^\n]*: true/.test(signature),
  }
}

/** Problems that would stop the install, or that nobody has reviewed. Empty means good. */
export const identityProblems = (apk, { version, previous = null, ci = false }) => {
  const problems = []
  const expect = (label, actual, wanted) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) problems.push(`${label} is ${JSON.stringify(actual)}, expected ${JSON.stringify(wanted)}`)
  }
  expect('package ID', apk.packageId, config.packageId)
  expect('versionName', apk.versionName, version)
  expect('versionCode', apk.versionCode, versionCodeFor(version))
  expect('minSdk', apk.minSdk, config.minSdk)
  expect('targetSdk', apk.targetSdk, config.targetSdk)
  expect('native ABIs', apk.nativeAbis, config.nativeAbis)
  expect('permissions', apk.permissions, [...config.permissions].sort())
  if (apk.testOnly) problems.push('the APK is testOnly, which phones refuse to install')
  if (!apk.launchable) problems.push('there is no launcher activity')
  if (!apk.v2Signed) problems.push('there is no valid APK Signature Scheme v2 signature')
  if (!ci) expect('signing certificate', apk.certs, [config.signingCertSha256])
  if (previous) {
    expect('package ID of the previous release', previous.packageId, apk.packageId)
    expect('signing certificate compared with the previous release', apk.certs, previous.certs)
    if (!(apk.versionCode > previous.versionCode)) problems.push(`versionCode ${apk.versionCode} is not above the previous ${previous.versionCode}, so phones would refuse the update`)
  }
  return problems
}

/** The archive itself: intact, aligned, and holding this exact web build and every plugin. */
const contentProblems = (apk, { ci }) => {
  const problems = []
  if (!attempt('unzip', ['-tqq', apk])) return ['the archive is corrupt']
  if (!attempt(buildTool('zipalign'), ['-c', '-P', '16', '4', apk])) problems.push('the archive is not aligned')

  const dir = mkdtempSync(join(tmpdir(), 'contri-apk-'))
  try {
    run('unzip', ['-qq', '-o', apk, 'assets/*', '*.dex', 'resources.arsc', '-d', dir])
    const dist = join(ROOT, 'dist')
    if (!existsSync(join(dist, 'index.html'))) return [...problems, 'dist/ is missing: run the web build first']
    const packaged = join(dir, 'assets/public')
    // aapt leaves out dotfiles; see ignoreAssetsPattern in build.gradle.
    for (const file of listFiles(dist).filter((name) => !/(^|\/)\./.test(name))) {
      const target = join(packaged, file)
      if (!existsSync(target)) problems.push(`web asset missing from the APK: ${file}`)
      else if (sha256(target) !== sha256(join(dist, file))) problems.push(`web asset differs from dist/: ${file}`)
    }
    const index = existsSync(join(packaged, 'index.html')) ? readFileSync(join(packaged, 'index.html'), 'utf8') : ''
    for (const [, path] of index.matchAll(/(?:src|href)="\/([^"#?]+)"/g)) {
      if (!existsSync(join(packaged, path))) problems.push(`index.html points to a missing file: ${path}`)
    }

    const dex = readdirSync(dir).filter((name) => name.endsWith('.dex')).map((name) => readFileSync(join(dir, name)))
    const plugins = JSON.parse(readFileSync(join(dir, 'assets/capacitor.plugins.json'), 'utf8'))
    for (const { pkg, classpath } of plugins) {
      const descriptor = `L${classpath.replaceAll('.', '/')};`
      if (!dex.some((bytes) => bytes.includes(descriptor))) problems.push(`native code missing for ${pkg}`)
    }
    const registered = new Set(plugins.map(({ pkg }) => pkg))
    const { dependencies } = JSON.parse(readRepoFile('package.json'))
    for (const name of Object.keys(dependencies)) {
      if (/^@capacitor(-firebase)?\//.test(name) && !['@capacitor/core', '@capacitor/android'].includes(name) && !registered.has(name)) {
        problems.push(`plugin not registered: ${name}`)
      }
    }
    if (JSON.parse(readFileSync(join(dir, 'assets/capacitor.config.json'), 'utf8')).server?.url) problems.push('the APK loads a development server')

    if (!ci) {
      const scripts = listFiles(packaged).filter((name) => name.endsWith('.js')).map((name) => readFileSync(join(packaged, name), 'utf8')).join('\n')
      for (const [, name, value] of readRepoFile('.env').matchAll(/^(VITE_(?:FIREBASE_(?:API_KEY|PROJECT_ID|APP_ID)|SUPABASE_URL))=["']?([^"'\r\n]*)/gm)) {
        // Names only: values never reach the log.
        if (!value || !scripts.includes(value)) problems.push(`${name} is not in the web build, so sign-in or receipts would fail`)
      }
      if (!run(buildTool('aapt2'), ['dump', 'resources', apk]).includes('string/google_app_id')) problems.push('google-services.json was not applied, so push would fail')
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return problems
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { version: { type: 'string' }, previous: { type: 'string' }, ci: { type: 'boolean', default: false } },
  })
  const [apk] = positionals
  if (!apk || !values.version) {
    console.error('Usage: verify-apk.mjs <apk> --version X.Y.Z [--previous <apk>] [--ci]')
    process.exit(2)
  }
  const identity = readIdentity(apk)
  const previous = values.previous ? readIdentity(values.previous) : null
  console.log(JSON.stringify({ size: statSync(apk).size, sha256: sha256(apk), ...identity }, null, 2))
  if (previous) console.log(`Previous release: ${previous.versionName} (${previous.versionCode}), certificate ${previous.certs.join()}`)
  const problems = [...identityProblems(identity, { ...values, previous }), ...contentProblems(apk, values)]
  if (problems.length) {
    console.error(`REFUSED:\n- ${problems.join('\n- ')}`)
    process.exit(1)
  }
  console.log(values.ci ? 'Structure is valid. CI builds are never published.' : 'All release checks passed.')
}
