// The checks around an official Android build in CI: secrets, version, APK contents.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'

import { isStableTag } from '../docs/release-data.js'
import { config } from '../scripts/android-tools.mjs'
import { APP_SECRETS, decode, parseWebEnv, runCommand, servicesProblems, SIGNING_SECRETS, webEnvProblems } from '../scripts/ci-config.mjs'
import { planVersion } from '../scripts/ci-version.mjs'
import { newestRelease } from '../scripts/newest-release.mjs'
import { archiveProblems, assetProblems, firebaseProblems } from '../scripts/verify-apk.mjs'
import { toRelease } from '../src/lib/appVersion.js'

const work = mkdtempSync(join(tmpdir(), 'contri-pipeline-'))
after(() => rmSync(work, { recursive: true, force: true }))

const env = {
  VITE_FIREBASE_API_KEY: 'key', VITE_FIREBASE_AUTH_DOMAIN: 'demo.example', VITE_FIREBASE_PROJECT_ID: 'demo-contri',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123', VITE_FIREBASE_APP_ID: '1:123:web:a', VITE_SUPABASE_URL: 'https://db.example', VITE_SUPABASE_ANON_KEY: 'anon',
}
const services = {
  project_info: { project_id: 'demo-contri', project_number: '123' },
  client: [{
    client_info: { mobilesdk_app_id: '1:123:android:b', android_client_info: { package_name: config.packageId } },
    oauth_client: [{ client_type: 1, android_info: { certificate_hash: 'AA11' } }, { client_type: 3, client_id: 'web-client' }],
  }],
}

test('missing secrets are named, and nothing is built without them', () => {
  const all = Object.fromEntries([...APP_SECRETS, ...SIGNING_SECRETS].map((name) => [`HAS_${name}`, 'true']))
  assert.match(runCommand('preflight', all), /All Android secrets are set/)
  for (const name of [...APP_SECRETS, ...SIGNING_SECRETS]) {
    assert.throws(() => runCommand('preflight', { ...all, [`HAS_${name}`]: 'false' }), (error) => error.message.endsWith(`:\n- ${name}`))
  }
  assert.throws(() => runCommand('app', {}), /ANDROID_WEB_ENV_BASE64\n- ANDROID_GOOGLE_SERVICES_BASE64/)
  assert.throws(() => runCommand('signing', {}, join(work, 'none.p12')), /ANDROID_KEYSTORE_BASE64/)
  assert.throws(() => decode('X', 'not base64!'), /X is not valid base64/)
})

test('only a key with the official certificate is accepted, and a refused one is not left behind', () => {
  // A throwaway key, for this test only.
  const store = join(work, 'other.p12')
  const password = 'throwaway-password'
  execFileSync('keytool', ['-genkeypair', '-keystore', store, '-storetype', 'PKCS12', '-storepass', password, '-alias', 'other',
    '-keyalg', 'RSA', '-keysize', '2048', '-validity', '1', '-dname', 'CN=Contri test'], { stdio: 'ignore' })
  const secrets = {
    ...globalThis.process.env, ANDROID_KEYSTORE_BASE64: readFileSync(store).toString('base64'),
    ANDROID_KEYSTORE_PASSWORD: password, ANDROID_KEY_ALIAS: 'other', ANDROID_KEY_PASSWORD: password,
  }
  const target = join(work, 'signing.p12')
  assert.throws(() => runCommand('signing', secrets, target), new RegExp(`expected ${config.signingCertSha256}`))
  for (const wrong of [{ ANDROID_KEYSTORE_PASSWORD: 'nope-nope' }, { ANDROID_KEY_ALIAS: 'nobody' }]) {
    assert.throws(() => runCommand('signing', { ...secrets, ...wrong }, target), (error) => /cannot be opened/.test(error.message) && !error.message.includes(password))
  }
  assert.equal(existsSync(target), false)
})

test('the app settings must be complete, belong together, and hold no server credential', () => {
  assert.deepEqual(webEnvProblems(env), [])
  assert.deepEqual(parseWebEnv('# note\nVITE_A="x=y"\r\n\nVITE_B=z\n'), { VITE_A: 'x=y', VITE_B: 'z' })
  const jwt = (role) => `h.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.s`
  assert.deepEqual(webEnvProblems({ ...env, VITE_SUPABASE_ANON_KEY: jwt('anon') }), [])
  assert.match(webEnvProblems({ ...env, VITE_SUPABASE_ANON_KEY: jwt('service_role') }).join(), /server credential/)
  assert.match(webEnvProblems({ ...env, FIREBASE_PRIVATE_KEY: 'x' }).join(), /not a VITE_/)
  assert.match(webEnvProblems({ ...env, VITE_FIREBASE_APP_ID: '' }).join(), /VITE_FIREBASE_APP_ID is missing/)

  assert.deepEqual(servicesProblems(services, env), [])
  assert.match(servicesProblems({ type: 'service_account', private_key: 'x' }, env).join(), /service account/)
  assert.match(servicesProblems({ ...services, client: [] }, env).join(), /no Android app/)
  assert.match(servicesProblems(services, { ...env, VITE_FIREBASE_PROJECT_ID: 'other' }).join(), /another Firebase project/)
})

test('a release carries exactly its tag, and only moves forward', () => {
  const plan = (options) => planVersion({ repoVersion: '1.5.2', latestTag: 'v1.5.1', ...options })
  assert.deepEqual(plan({ tag: 'v1.5.2' }), { tag: 'v1.5.2', version: '1.5.2', name: '1.5.2', code: 1005003, file: 'Contri-App-v1.5.2.apk', sums: 'contri-v1.5.2-sha256.txt' })
  assert.throws(() => plan({ tag: 'v1.5.3' }), /does not match/)
  assert.throws(() => plan({ tag: 'v1.5.2', latestTag: 'v1.5.2' }), /not above/)
  assert.throws(() => plan({ tag: 'v1.5.2', latestTag: 'v1.6.0' }), /not above/)
  for (const tag of ['1.5.2', 'v1.5', 'v1.5.2-ci.1', 'v1.5.2\nx=y']) assert.throws(() => plan({ tag }), Error, tag)
})

test('a test build is above the installed release, and the next release installs over it', () => {
  const released = planVersion({ repoVersion: '1.5.1', latestTag: 'v1.5.1', run: '42' })
  assert.deepEqual([released.name, released.code], ['1.5.2-ci.42', 1005003])
  assert.equal(planVersion({ repoVersion: '1.5.2', latestTag: 'v1.5.1', run: '43' }).code, 1005003)
  assert.equal(planVersion({ repoVersion: '1.6.0', latestTag: 'v1.5.1', run: '44' }).name, '1.6.0-ci.44')
  for (const run of ['', '0', '1\n2', undefined]) assert.throws(() => planVersion({ repoVersion: '1.5.1', latestTag: 'v1.5.1', run }))
})

test('every published build gets a new version, so a push never repeats the last one', () => {
  const next = (newestTag, repoVersion = '1.5.1') => planVersion({ repoVersion, latestTag: 'v1.5.1', newestTag, run: '27' })
  assert.deepEqual([next('ci-1.5.2-26').tag, next('ci-1.5.2-26').name, next('ci-1.5.2-26').code], ['ci-1.5.3-27', '1.5.3-ci.27', 1005004])
  assert.equal(next('ci-1.5.3-26').version, '1.5.4')
  assert.equal(next('v1.5.4').version, '1.5.5')
  assert.equal(next('ci-1.5.9-26').version, '1.5.10')
  // A version set by hand in package.json wins while it is higher.
  assert.equal(next('ci-1.5.9-26', '1.6.0').version, '1.6.0')
  assert.equal(next('ci-1.6.0-26', '1.6.0').version, '1.6.1')
  // The release keeps its own version, whatever the newest build is.
  assert.equal(planVersion({ repoVersion: '1.5.4', latestTag: 'v1.5.1', newestTag: 'ci-1.5.3-26', tag: 'v1.5.4' }).version, '1.5.4')
  assert.throws(() => next('ci-1.5.3-27'), /already published/)
  for (const bad of ['', 'latest', 'ci-1.5.2-0']) assert.throws(() => next(bad), /not the tag/, bad)
})

test('every run gets its own tag, name and files, and none can pass for a stable tag', () => {
  const plans = ['17', '18', '117'].map((run) => planVersion({ repoVersion: '1.5.1', latestTag: 'v1.5.1', run }))
  assert.deepEqual(plans[0], { tag: 'ci-1.5.2-17', version: '1.5.2', name: '1.5.2-ci.17', code: 1005003, file: 'Contri-App-1.5.2-ci.17.apk', sums: 'contri-1.5.2-ci.17-sha256.txt' })
  for (const key of ['tag', 'name', 'file', 'sums']) assert.equal(new Set(plans.map((plan) => plan[key])).size, plans.length, key)
  for (const { tag, name } of plans) {
    assert.doesNotMatch(tag, /^v/)
    assert.equal(isStableTag(tag), false)
    // The app compares this with its own installed version name.
    assert.equal(toRelease({ tag_name: tag, prerelease: false, draft: false }).version, name)
    assert.throws(() => planVersion({ repoVersion: '1.5.2', latestTag: 'v1.5.1', tag }), /not a vX\.Y\.Z tag/)
  }
})

test('the newest release is found by version and run number, not by publishing order', () => {
  const tags = ['ci-1.5.2-9', 'v1.5.1', 'ci-1.5.2-20', 'v1.5.0', 'v1.4.4-ci.13', 'v1.3.0-debug', 'ci-1.5.2-0', 'latest', '']
  assert.equal(newestRelease(tags), 'ci-1.5.2-20')
  assert.equal(newestRelease(tags, { stable: true }), 'v1.5.1')
  assert.equal(newestRelease([...tags, 'v1.5.2']), 'v1.5.2')
  assert.equal(newestRelease([...tags, 'v1.5.2', 'ci-1.5.3-21']), 'ci-1.5.3-21')
  assert.equal(newestRelease(['v1.10.0', 'v1.9.0']), 'v1.10.0')
  assert.equal(newestRelease(['latest']), undefined)
})

test('a missing, partial or damaged APK is refused before anything is read from it', () => {
  assert.match(archiveProblems(join(work, 'absent.apk')).join(), /did not finish/)
  const partial = join(work, 'partial.apk')
  writeFileSync(partial, Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(500)]))
  assert.match(archiveProblems(partial).join(), /corrupt or incomplete/)
})

test('web files, native code and plugins must all be inside the APK', () => {
  const base = join(work, 'base')
  const write = (path, text) => { mkdirSync(dirname(join(base, path)), { recursive: true }); writeFileSync(join(base, path), text) }
  const web = { 'index.html': '<script src="/assets/app.js"></script>', 'assets/app.js': 'app' }
  for (const [path, text] of Object.entries(web)) { write(`dist/${path}`, text); write(`apk/assets/public/${path}`, text) }
  write('dist/.well-known/x', 'left out by aapt')
  write('apk/AndroidManifest.xml', 'm'); write('apk/resources.arsc', 'r'); write('apk/classes.dex', 'Lcom/demo/Camera;')
  write('apk/assets/capacitor.config.json', '{}')
  write('apk/assets/capacitor.plugins.json', JSON.stringify([{ pkg: '@capacitor/camera', classpath: 'com.demo.Camera' }]))

  let round = 0
  const check = (change = () => {}, dependencies = { '@capacitor/core': '1', '@capacitor/camera': '1' }) => {
    const copy = join(work, `copy-${round += 1}`)
    cpSync(base, copy, { recursive: true })
    change((path, text) => (text === undefined ? rmSync(join(copy, path)) : writeFileSync(join(copy, path), text)))
    return assetProblems({ dir: join(copy, 'apk'), dist: join(copy, 'dist'), dependencies }).join()
  }
  assert.equal(check(), '')
  for (const name of ['resources.arsc', 'classes.dex', 'assets/capacitor.plugins.json', 'assets/public/index.html']) {
    assert.match(check((edit) => edit(`apk/${name}`)), new RegExp(`missing from the APK: ${name}`))
  }
  assert.match(check((edit) => edit('apk/assets/public/assets/app.js')), /web asset missing/)
  assert.match(check((edit) => edit('apk/assets/public/assets/app.js', 'old build')), /differs from dist/)
  assert.match(check((edit) => edit('apk/classes.dex', 'other code')), /native code missing for @capacitor\/camera/)
  assert.match(check(undefined, { '@capacitor/camera': '1', '@capacitor/share': '1' }), /plugin not registered: @capacitor\/share/)
  assert.match(check((edit) => edit('apk/assets/capacitor.config.json', '{"server":{"url":"http://x"}}')), /development server/)
})

test('the APK must hold this Firebase project, for this signing certificate', () => {
  const resource = (name, value) => `resource 0x1 string/${name}\n      () "${value}"\n`
  const good = {
    env, services, sha1Certs: ['aa11'], scripts: Object.values(env).join(' '),
    resources: resource('google_app_id', '1:123:android:b') + resource('gcm_defaultSenderId', '123') + resource('project_id', 'demo-contri') + resource('default_web_client_id', 'web-client'),
  }
  const check = (patch) => firebaseProblems({ ...good, ...patch }).join()
  assert.equal(check(), '')
  assert.match(check({ resources: '' }), /google_app_id.*gcm_defaultSenderId.*project_id.*default_web_client_id/)
  assert.match(check({ scripts: '' }), /VITE_FIREBASE_API_KEY is not in the web build/)
  assert.match(check({ sha1Certs: ['bb22'] }), /does not list this signing certificate/)
  assert.match(check({ services: { ...services, client: [] } }), /has no app/)
  assert.match(check({ scripts: `${good.scripts} -----BEGIN PRIVATE KEY-----\\n${'A'.repeat(64)}` }), /server credential/)
})
