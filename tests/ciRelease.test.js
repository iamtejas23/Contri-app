import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import test from 'node:test'

import { ReleaseError, ciReleaseTag, isCiReleaseTag, planCiRelease, renderReleaseNotes } from '../scripts/ci-release.mjs'
import { computeCiVersion } from '../scripts/ci-version.mjs'
import { isStableRelease, latestStableRelease } from '../docs/release-data.js'
import { toStableRelease } from '../src/lib/appVersion.js'

const SHA = 'a'.repeat(40)
const OTHER_SHA = 'b'.repeat(40)
const TAG = 'v1.3.3-ci.3'
const ciRelease = (extra = {}) => ({ id: 7, tag_name: TAG, prerelease: true, draft: false, target_commitish: SHA, ...extra })

test('release tag is v + the computed CI version name', () => {
  const { name } = computeCiVersion({ latestTag: 'v1.3.2', runNumber: 3, runAttempt: 1 })
  assert.equal(ciReleaseTag(name), 'v1.3.3-ci.3')
  const rerun = computeCiVersion({ latestTag: 'v1.3.2', runNumber: 3, runAttempt: 2 })
  assert.equal(ciReleaseTag(rerun.name), 'v1.3.3-ci.3', 're-runs reuse the tag')
  const manual = computeCiVersion({ latestTag: 'v1.3.2', runNumber: 9, baseVersion: '2.0.0' })
  assert.equal(ciReleaseTag(manual.name), 'v2.0.0-ci.9')
})

test('only X.Y.Z-ci.N names become release tags', () => {
  for (const bad of ['1.3.2', 'v1.3.3-ci.3', '1.3.3-ci.0', '1.3.3-debug', '1.3.3-ci.3;rm', '', undefined]) {
    assert.throws(() => ciReleaseTag(bad), ReleaseError, String(bad))
  }
  assert.equal(ciReleaseTag(' 1.3.3-ci.3 '), 'v1.3.3-ci.3')
  assert.equal(isCiReleaseTag('v1.3.3-ci.3'), true)
  assert.equal(isCiReleaseTag('v1.3.2'), false)
  assert.equal(isCiReleaseTag('v1.3.0-debug'), false)
})

test('creates a release when the tag is new', () => {
  assert.deepEqual(planCiRelease({ tag: TAG, sha: SHA, matches: [] }), { action: 'create', releaseId: null, wasDraft: false })
  // A bare tag left on the same commit (no release) is reused.
  assert.equal(planCiRelease({ tag: TAG, sha: SHA, matches: [], tagCommit: SHA }).action, 'create')
})

test('re-runs update the existing CI pre-release instead of duplicating it', () => {
  assert.deepEqual(planCiRelease({ tag: TAG, sha: SHA, matches: [ciRelease()], tagCommit: SHA }), { action: 'update', releaseId: 7, wasDraft: false })
  // An interrupted earlier attempt can leave a draft; it is finished, not duplicated.
  assert.deepEqual(planCiRelease({ tag: TAG, sha: SHA, matches: [ciRelease({ draft: true })] }), { action: 'update', releaseId: 7, wasDraft: true })
  // Branch-name targets (not a SHA) are accepted when the tag itself matches.
  assert.equal(planCiRelease({ tag: TAG, sha: SHA, matches: [ciRelease({ target_commitish: 'main' })], tagCommit: SHA }).action, 'update')
})

test('never touches stable releases, other commits, non-CI tags or duplicates', () => {
  const refuses = (input, pattern) => assert.throws(() => planCiRelease({ tag: TAG, sha: SHA, ...input }), pattern)
  refuses({ matches: [ciRelease({ prerelease: false })] }, /not a pre-release/)
  refuses({ matches: [ciRelease({ target_commitish: OTHER_SHA })] }, /targets bbbbbbbbbbbb/)
  refuses({ matches: [], tagCommit: OTHER_SHA }, /already points to/)
  refuses({ matches: [ciRelease(), ciRelease({ id: 8 })] }, /2 releases already use/)
  refuses({ matches: [ciRelease({ tag_name: 'v1.3.2' })] }, /different tag/)
  assert.throws(() => planCiRelease({ tag: 'v1.3.2', sha: SHA }), /not a CI release tag/)
  assert.throws(() => planCiRelease({ tag: TAG, sha: 'abc123' }), /full commit SHA/)
})

test('CI pre-releases are ignored by the website and the in-app version check', () => {
  const stable = { tag_name: 'v1.3.2', prerelease: false, draft: false, published_at: '2026-12-11T10:00:00Z', html_url: 'https://github.com/iamtejas23/Contri-app/releases/tag/v1.3.2' }
  const ci = { tag_name: TAG, prerelease: true, draft: false, published_at: '2026-12-12T10:00:00Z', html_url: 'https://github.com/iamtejas23/Contri-app/releases/tag/v1.3.3-ci.3' }
  assert.equal(isStableRelease(ci), false)
  assert.equal(latestStableRelease([ci, stable]).tag_name, 'v1.3.2')
  assert.equal(toStableRelease(ci), null)
  // Even if a CI release were wrongly marked stable, its -ci tag is still rejected in the app.
  assert.equal(toStableRelease({ ...ci, prerelease: false }), null)
})

test('release notes include version, code, commit, date and install steps', () => {
  const notes = renderReleaseNotes({ versionName: '1.3.3-ci.3', versionCode: '2000000031', sha: SHA, buildDate: '2026-12-11T16:24:00Z', apkFile: 'Contri-1.3.3-ci.3-debug.apk', sha256: 'c'.repeat(64), stableTag: 'v1.3.2' })
  for (const expected of ['1.3.3-ci.3', '2000000031', SHA, '2026-12-11T16:24:00Z', 'c'.repeat(64), 'sha256sum -c Contri-1.3.3-ci.3-debug.apk.sha256', 'Uninstall the official Contri app first', '(v1.3.2) is unchanged']) {
    assert.ok(notes.includes(expected), expected)
  }
})

test('CLI prints the decision, writes notes, and fails without output on conflicts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-release-'))
  const base = { ...process.env, GITHUB_ACTIONS: '', VERSION_NAME: '1.3.3-ci.3', VERSION_CODE: '2000000031', COMMIT_SHA: SHA, APK_FILE: 'x.apk', APK_SHA256: 'c'.repeat(64) }
  const ok = spawnSync(process.execPath, ['scripts/ci-release.mjs'], { env: { ...base, GITHUB_OUTPUT: join(dir, 'out'), NOTES_FILE: join(dir, 'notes.md'), MATCHING_RELEASES: '[]' }, encoding: 'utf8' })
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(readFileSync(join(dir, 'out'), 'utf8'), /tag=v1\.3\.3-ci\.3\naction=create\nwas_draft=false/)
  assert.match(readFileSync(join(dir, 'notes.md'), 'utf8'), /versionCode \| 2000000031/)

  const conflict = spawnSync(process.execPath, ['scripts/ci-release.mjs'], { env: { ...base, GITHUB_OUTPUT: join(dir, 'out2'), MATCHING_RELEASES: JSON.stringify([ciRelease({ prerelease: false })]) }, encoding: 'utf8' })
  assert.equal(conflict.status, 1)
  assert.match(conflict.stderr, /not a pre-release/)

  const badJson = spawnSync(process.execPath, ['scripts/ci-release.mjs'], { env: { ...base, MATCHING_RELEASES: 'oops' }, encoding: 'utf8' })
  assert.equal(badJson.status, 1)
})
