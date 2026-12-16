// Release rules that keep an APK phones would refuse from being published.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { config, readRepoFile, versionCodeFor, versionReferences } from '../scripts/android-tools.mjs'
import { identityProblems } from '../scripts/verify-apk.mjs'
import { latestStableRelease } from '../docs/release-data.js'
import { toStableRelease } from '../src/lib/appVersion.js'

const apk = (patch = {}) => ({
  packageId: config.packageId, versionName: '1.5.0', versionCode: 1005001, minSdk: config.minSdk, targetSdk: config.targetSdk,
  testOnly: false, launchable: true, permissions: [...config.permissions].sort(), nativeAbis: [], certs: [config.signingCertSha256], v2Signed: true, ...patch,
})
const previous = apk({ versionName: '1.4.3', versionCode: 1004004 })
const problems = (patch, options = {}) => identityProblems(apk(patch), { version: '1.5.0', previous, ...options }).join('\n')

test('a correct build passes against the previous release', () => {
  assert.equal(problems(), '')
})

test('the CI failures are refused: another key, and a version code outside the official range', () => {
  const ci = { certs: ['831d70fbd0614fa1c228bc5003707c0832bbb49dcea9da25acda01f00698ecff'], versionCode: 2000000131, versionName: '1.4.4-ci.13' }
  const found = problems(ci)
  assert.match(found, /signing certificate is/)
  assert.match(found, /compared with the previous release/)
  assert.match(found, /versionCode is 2000000131, expected 1005001/)
  assert.match(found, /versionName is "1\.4\.4-ci\.13"/)
})

test('anything else that blocks an install or was never reviewed is refused', () => {
  for (const [patch, expected] of [
    [{ packageId: 'com.contriapp.other' }, /package ID/],
    [{ certs: [], v2Signed: false }, /no valid APK Signature Scheme v2/],
    [{ testOnly: true }, /testOnly/],
    [{ launchable: false }, /no launcher activity/],
    [{ minSdk: 26 }, /minSdk/],
    [{ nativeAbis: ['x86_64'] }, /native ABIs/],
    [{ permissions: [...config.permissions, 'android.permission.READ_CONTACTS'].sort() }, /READ_CONTACTS/],
    [{ permissions: config.permissions.slice(1) }, /permissions/],
  ]) assert.match(problems(patch), expected)
  assert.match(problems({}, { previous: apk() }), /not above the previous/)
})

test('CI mode skips only the signing identity', () => {
  const unsignedByUs = { certs: ['a'.repeat(64)] }
  assert.equal(problems(unsignedByUs, { ci: true, previous: null }), '')
  assert.match(problems({ ...unsignedByUs, testOnly: true }, { ci: true, previous: null }), /testOnly/)
})

test('version codes rise with versions and reject anything that is not X.Y.Z', () => {
  assert.equal(versionCodeFor('1.4.3'), 1004004)
  assert.ok(versionCodeFor('1.5.0') > versionCodeFor('1.4.999'))
  for (const bad of ['1.5', 'v1.5.0', '1.5.0-ci.1', '1.1000.0', '3000.0.0', '']) assert.throws(() => versionCodeFor(bad), Error, bad)
})

test('every version reference agrees', () => {
  const { versionCode, ...names } = versionReferences()
  assert.equal(new Set(Object.values(names)).size, 1, JSON.stringify(names))
  assert.equal(versionCode, versionCodeFor(names['package.json']))
})

test('pinned toolchain versions agree across the repository', () => {
  const { toolchain } = config
  assert.equal(readRepoFile('.nvmrc').trim(), toolchain.node)
  assert.match(readRepoFile('android/variables.gradle'), new RegExp(`buildToolsVersion = '${toolchain.buildTools}'`))
  assert.match(readRepoFile('android/gradle/wrapper/gradle-wrapper.properties'), /^distributionSha256Sum=[0-9a-f]{64}$/m)
  const workflow = readRepoFile('.github/workflows/android-apk.yml')
  for (const pinned of [`java-version: "${toolchain.jdk}"`, `build-tools;${toolchain.buildTools}`, `platforms;android-${toolchain.androidPlatform}`, 'node-version-file: .nvmrc']) {
    assert.ok(workflow.includes(pinned), pinned)
  }
})

test('no workflow can publish an APK or write to the repository', () => {
  for (const file of ['android-apk.yml', 'pages.yml']) {
    const workflow = readRepoFile(`.github/workflows/${file}`)
    assert.doesNotMatch(workflow, /contents: write|write-all|gh release|action-gh-release|upload-release|upload-artifact/, file)
  }
})

test('the release script never overwrites, force-pushes, pushes main or creates a key', () => {
  const script = readRepoFile('scripts/release-android.sh')
  assert.doesNotMatch(script, /--clobber|--force|genkeypair|release delete|push origin (?!"refs\/tags)/)
  assert.ok(script.indexOf('cmp "$OUT/$APK" "$DOWNLOAD/draft/$APK"') < script.indexOf('--draft=false'))
})

test('old CI pre-releases are ignored by the website and the in-app version check', () => {
  const stable = { tag_name: 'v1.4.3', prerelease: false, draft: false, published_at: '2026-12-16T01:37:45Z' }
  const ci = { tag_name: 'v1.4.4-ci.13', prerelease: true, draft: false, published_at: '2026-12-16T01:49:39Z' }
  assert.equal(latestStableRelease([ci, stable]).tag_name, 'v1.4.3')
  assert.equal(toStableRelease({ ...ci, prerelease: false }), null)
})
