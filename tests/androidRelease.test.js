// Release rules that keep an APK phones would refuse from being published.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { config, readRepoFile, versionCodeFor, versionReferences } from '../scripts/android-tools.mjs'
import { identityProblems } from '../scripts/verify-apk.mjs'
import { latestStableRelease } from '../docs/release-data.js'
import { toStableRelease } from '../src/lib/appVersion.js'

const apk = (patch = {}) => ({
  packageId: config.packageId, versionName: '1.5.0', versionCode: 1005001, minSdk: config.minSdk, targetSdk: config.targetSdk,
  testOnly: false, launchable: true, permissions: [...config.permissions].sort(), nativeAbis: [], certs: [config.signingCertSha256], v1Signed: true, v2Signed: true, ...patch,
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
    [{ v1Signed: false }, /v1 \(JAR\) signature/],
    [{ testOnly: true }, /testOnly/],
    [{ launchable: false }, /no launcher activity/],
    [{ minSdk: 26 }, /minSdk/],
    [{ nativeAbis: ['x86_64'] }, /native ABIs/],
    [{ permissions: [...config.permissions, 'android.permission.READ_CONTACTS'].sort() }, /READ_CONTACTS/],
    [{ permissions: config.permissions.slice(1) }, /permissions/],
  ]) assert.match(problems(patch), expected)
  assert.match(problems({}, { previous: apk() }), /not above the previous/)
})

test('a test build differs only in its version name, and is held to every other rule', () => {
  const name = { versionName: '1.5.0-ci.7' }
  assert.equal(problems(name, { versionName: '1.5.0-ci.7' }), '')
  assert.match(problems(name), /versionName/)
  assert.match(problems({ ...name, certs: ['a'.repeat(64)] }, { versionName: '1.5.0-ci.7' }), /signing certificate/)
})

test('a build must install over the newest published build as well', () => {
  const ci = (versionCode, patch = {}) => apk({ versionName: 'newest', versionCode, ...patch })
  for (const code of [1004005, 1005001]) assert.equal(problems({}, { newest: ci(code) }), '')
  assert.match(problems({}, { newest: ci(1006001) }), /below 1006001 of the newest build/)
  assert.match(problems({}, { newest: ci(1005001, { certs: ['a'.repeat(64)] }) }), /signing certificate compared with the newest build/)
  const build = readRepoFile('.github/workflows/android-build.yml')
  assert.match(build, /verify-apk\.mjs .*--previous "\$RUNNER_TEMP\/previous\.apk" --newest "\$RUNNER_TEMP\/newest\.apk"/)
  // "Latest" may be a CI build, so the official version must not be read from it.
  assert.doesNotMatch(build, /releases\/latest/)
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
  const workflow = readRepoFile('.github/workflows/android-build.yml')
  for (const pinned of [`java-version: "${toolchain.jdk}"`, `build-tools;${toolchain.buildTools}`, `platforms;android-${toolchain.androidPlatform}`, 'node-version-file: .nvmrc']) {
    assert.ok(workflow.includes(pinned), pinned)
  }
})

const workflow = (name) => readRepoFile(`.github/workflows/${name}.yml`)
/** Runs a workflow expression as GitHub would: these only use operators JavaScript shares. */
const evaluate = (expression, github, needs) => new Function('github', 'needs', `return ${expression}`)(github, needs)

test('only a job without the signing key can write, and it needs the finished build', () => {
  for (const name of ['android-build', 'pages']) {
    assert.doesNotMatch(workflow(name), /contents: write|write-all|gh release (create|edit|upload|delete)|publish-release/, name)
  }
  for (const [name, job] of [['android-release', 'publish'], ['android-apk', 'publish']]) {
    const [before, publish] = workflow(name).split(new RegExp(`^ {2}${job}:$`, 'm'))
    assert.match(before, /^permissions:\n {2}contents: read$/m, name)
    assert.doesNotMatch(before, /contents: write|publish-release/, name)
    assert.match(publish, /needs: android\n[^]*permissions:\n {6}contents: write\n {4}steps:/, name)
    assert.doesNotMatch(publish, /secrets\.|always\(\)|failure\(\)|cancelled\(\)|continue-on-error|_PAT|^ {2}\w+:$/m, name)
    assert.match(publish, /GH_TOKEN: \$\{\{ github\.token \}\}/, name)
  }
  // The checksum the publishing job waits for exists only after the APK was verified.
  const build = workflow('android-build')
  assert.doesNotMatch(build, /continue-on-error|always\(\)/)
  assert.ok(build.indexOf('scripts/verify-apk.mjs') < build.indexOf('echo "sha256='))
})

test('stable releases still start from a vX.Y.Z tag only', () => {
  assert.match(workflow('android-release'), /^on:\n {2}push:\n {4}tags: \["v\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+"\]\n\n/m)
  assert.match(workflow('android-apk'), /^ {2}push:\n {4}branches: \[main\]\n {4}paths-ignore:/m)
  assert.doesNotMatch(workflow('android-apk'), /tags:/)
})

test('only a push to main makes a release, and forks and Dependabot never get secrets', () => {
  const text = workflow('android-apk')
  const publishes = /^ {4}if: \$\{\{ (.+) \}\}$/m.exec(text)[1]
  const trusted = /^ {6}trusted: \$\{\{ (.+) \}\}$/m.exec(text)[1]
  const run = (event_name, ref, { repo = 'o/r', actor = 'dev', sha256 = 'abc' } = {}) => {
    const github = { event_name, ref, actor, repository: 'o/r', event: { pull_request: { head: { repo: { full_name: repo } } } } }
    return [evaluate(trusted, github), evaluate(publishes, github, { android: { outputs: { sha256 } } })]
  }
  assert.deepEqual(run('push', 'refs/heads/main'), [true, true])
  assert.deepEqual(run('pull_request', 'refs/pull/1/merge'), [true, false])
  assert.deepEqual(run('pull_request', 'refs/pull/1/merge', { repo: 'fork/r', sha256: '' }), [false, false])
  assert.deepEqual(run('pull_request', 'refs/pull/1/merge', { actor: 'dependabot[bot]', sha256: '' }), [false, false])
  assert.deepEqual(run('push', 'refs/heads/main', { actor: 'dependabot[bot]', sha256: '' }), [false, false])
  assert.deepEqual(run('workflow_dispatch', 'refs/heads/main'), [true, false])
  assert.deepEqual(run('workflow_dispatch', 'refs/heads/other'), [true, false])
  // Without a verified APK there is nothing to publish.
  assert.equal(run('push', 'refs/heads/main', { sha256: '' })[1], false)
})

test('two pushes to main both finish; a newer push to a pull request replaces the older run', () => {
  const text = workflow('android-apk')
  const group = /group: android-build-check-\$\{\{ (.+) \}\}/.exec(text)[1]
  const cancel = /cancel-in-progress: \$\{\{ (.+) \}\}/.exec(text)[1]
  const main = (run_id) => ({ event_name: 'push', ref: 'refs/heads/main', run_id })
  const pull = (run_id) => ({ event_name: 'pull_request', ref: 'refs/pull/1/merge', run_id })
  assert.notEqual(evaluate(group, main(1)), evaluate(group, main(2)))
  assert.equal(evaluate(group, pull(1)), evaluate(group, pull(2)))
  assert.deepEqual([evaluate(cancel, main(1)), evaluate(cancel, pull(1))], [false, true])
})

test('the signing key stays away from forks and third-party test code, and every action is pinned', () => {
  for (const name of ['android-apk', 'android-build', 'android-release']) {
    const text = readRepoFile(`.github/workflows/${name}.yml`)
    assert.doesNotMatch(text, /^\s*pull_request_target:|secrets: inherit|genkeypair|firebase deploy|vercel (deploy|--prod)/m, name)
    for (const [, action] of text.matchAll(/uses: (\S+)/g)) assert.match(action, /^\.\/|@[0-9a-f]{40}$/, action)
  }
  const [check] = readRepoFile('.github/workflows/android-build.yml').split(/^jobs:$/m)[1].split(/^ {2}build:$/m)
  for (const line of check.split('\n').filter((text) => text.includes('secrets.'))) assert.match(line, /!= '' \}\}$/)
})

test('old CI pre-releases are ignored by the website and the in-app version check', () => {
  const stable = { tag_name: 'v1.4.3', prerelease: false, draft: false, published_at: '2026-12-16T01:37:45Z' }
  const ci = { tag_name: 'v1.4.4-ci.13', prerelease: true, draft: false, published_at: '2026-12-16T01:49:39Z' }
  assert.equal(latestStableRelease([ci, stable]).tag_name, 'v1.4.3')
  assert.equal(toStableRelease({ ...ci, prerelease: false }), null)
})
