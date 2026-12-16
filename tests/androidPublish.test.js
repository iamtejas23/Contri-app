// scripts/publish-release.sh against a fake GitHub: what it publishes, and what it refuses.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { after, test } from 'node:test'

import { config, ROOT, versionReferences } from '../scripts/android-tools.mjs'

const work = mkdtempSync(join(tmpdir(), 'contri-publish-'))
after(() => rmSync(work, { recursive: true, force: true }))

// The changelog must have a section for the version, so use the current one.
const TAG = `v${versionReferences()['package.json']}`
const CI = { TAG: 'ci-9.9.9-17', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main' }
const files = (tag) => {
  const label = tag.startsWith('ci-') ? '9.9.9-ci.17' : tag
  return { APK: `Contri-App-${label}.apk`, SUMS: `contri-${label}-sha256.txt` }
}
const { APK, SUMS } = files(TAG)
const sha = (text) => createHash('sha256').update(text).digest('hex')

// Keeps the uploaded files in $FAKE and writes every call that changes something to its log.
const fakeGh = `#!/usr/bin/env bash
case "$1 $2" in
  "api repos/o/r/git/matching-refs/tags/"*) printf 'refs/tags/%s\\n' $FAKE_TAGS ;;
  "api repos/o/r/releases/tags/"*) echo "$FAKE_PRERELEASE" ;;
  "api repos/o/r/commits/"*) echo "$FAKE_TAG_COMMIT" ;;
  "api --paginate") printf '%s\\n' $FAKE_RELEASES ;;
  "api repos/o/r/releases/latest") if [[ -f "$FAKE/live" ]]; then cat "$FAKE/live"; else echo v0.0.1; fi ;;
  "release create") echo "create $*" >> "$FAKE/log"; mkdir "$FAKE/files"; cp "$4" "$5" "$FAKE/files/"; while [[ "$1" != --notes-file ]]; do shift; done; cp "$2" "$FAKE/notes" ;;
  "release download") mkdir -p "$5"; cp "$FAKE/files/"* "$5/"; [[ -z "$FAKE_BAD_DRAFT" ]] || echo x >> "$(ls "$5/"*.apk)" ;;
  "release edit") echo "edit \${*:4}" >> "$FAKE/log"
    if [[ "$4" == --draft=true ]]; then rm -f "$FAKE/live" "$FAKE/public"; else touch "$FAKE/public"; [[ "$5" != --latest ]] || echo "$3" > "$FAKE/live"; fi ;;
  *) echo "unexpected: $*" >&2; exit 9 ;;
esac
`
const fakeCurl = `#!/usr/bin/env bash
[[ -z "$FAKE_NO_DOWNLOAD" ]] || exit 22
while [[ "$1" != --output ]]; do shift; done
cp "$FAKE/files/$(basename "$3")" "$2"
[[ -z "$FAKE_BAD_PUBLIC" || "$2" != *.apk ]] || echo x >> "$2"
`

let round = 0
const publish = (env = {}, change = () => {}) => {
  const dir = join(work, String(round += 1))
  const bin = join(dir, 'bin')
  const release = join(dir, 'release')
  for (const path of [bin, release]) mkdirSync(path, { recursive: true })
  for (const [name, text] of [['gh', fakeGh], ['curl', fakeCurl]]) { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
  const { APK: apk, SUMS: sums } = files(env.TAG || TAG)
  writeFileSync(join(release, apk), 'apk bytes')
  writeFileSync(join(release, sums), `${sha('apk bytes')}  ${apk}\n`)
  change(release)
  const result = spawnSync('bash', ['scripts/publish-release.sh', release], {
    cwd: ROOT, encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`, HOME: dir, FAKE: dir, FAKE_TAG_COMMIT: 'c1', FAKE_RELEASES: 'v0.0.1', FAKE_BAD_DRAFT: '', FAKE_BAD_PUBLIC: '', FAKE_NO_DOWNLOAD: '', FAKE_TAGS: '', FAKE_PRERELEASE: 'true',
      GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'c1', GITHUB_RUN_ID: '7', GITHUB_SERVER_URL: 'https://github.test', TAG, EXPECTED_SHA256: sha('apk bytes'), ...env,
    },
  })
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '')
  return { ok: result.status === 0, out: result.stdout + result.stderr, log: read('log'), notes: read('notes'), latest: read('live').trim() || 'v0.0.1', public: existsSync(join(dir, 'public')) }
}

test('the file from the build job is drafted, compared, published and compared again', () => {
  const result = publish()
  assert.ok(result.ok, result.out)
  assert.match(result.log, /^create .*--verify-tag --draft --title Contri v[\d.]+ [^]*\nedit --draft=false --latest\n$/)
  assert.doesNotMatch(result.log, /prerelease|--target/)
  assert.equal(result.latest, TAG)
  assert.match(result.notes, /is the official build/)
  assert.ok(result.out.includes(`The public APK is the file this run built: ${sha('apk bytes')}`))
})

test('nothing is created when the tag, the release or the file is not right', () => {
  for (const [env, change, expected] of [
    [{ FAKE_RELEASES: `v0.0.1 ${TAG}` }, undefined, /already exists\. Releases are never replaced/],
    [{ FAKE_TAG_COMMIT: 'c2' }, undefined, /no longer points to the commit/],
    [{}, (dir) => writeFileSync(join(dir, APK), 'another apk'), /not the file the build job verified/],
    [{}, (dir) => rmSync(join(dir, APK)), /APK or checksum file is missing/],
    [{}, (dir) => writeFileSync(join(dir, SUMS), `${sha('other')}  ${APK}\n`), /FAILED/],
    [{ EXPECTED_SHA256: '' }, undefined, /are needed/],
    [{ TAG: `${TAG}-ci.1` }, undefined, /are needed/],
    [{ GITHUB_ACTIONS: '' }, undefined, /GitHub Actions only/],
  ]) {
    const result = publish(env, change)
    assert.equal(result.ok, false)
    assert.match(result.out, expected)
    assert.equal(result.log, '', String(expected))
  }
})

test('an altered upload stays a draft, and an altered public file is taken back', () => {
  const draft = publish({ FAKE_BAD_DRAFT: '1' })
  assert.deepEqual([draft.ok, draft.public, /edit/.test(draft.log)], [false, false, false])
  assert.match(draft.out, /stays a draft/)
  for (const env of [{ FAKE_BAD_PUBLIC: '1' }, { FAKE_NO_DOWNLOAD: '1' }, { ...CI, FAKE_BAD_PUBLIC: '1' }, { ...CI, FAKE_NO_DOWNLOAD: '1' }]) {
    const live = publish(env)
    assert.deepEqual([live.ok, live.public, live.latest], [false, false, 'v0.0.1'])
    assert.match(live.log, /edit --draft=false [^\n]+\nedit --draft=true\n$/)
  }
})

test('a push to main becomes a pre-release of that commit, and the latest release stays', () => {
  const result = publish(CI)
  assert.ok(result.ok, result.out)
  assert.match(result.log, /^create release create ci-9\.9\.9-17 Contri-App-9\.9\.9-ci\.17\.apk contri-9\.9\.9-ci\.17-sha256\.txt --target c1 --prerelease --draft --title Contri 9\.9\.9-ci\.17 [^\n]*\nedit --draft=false --prerelease --latest=false\n$/)
  assert.deepEqual([result.public, result.latest], [true, 'v0.0.1'])
  assert.ok(result.out.includes(`The public APK is the file this run built: ${sha('apk bytes')}`))
  for (const part of ['Commit: c1', 'Build number: 17', 'versionCode 9009010', sha('apk bytes'), config.signingCertSha256, 'not an official release', 'https://github.test/o/r/actions/runs/7']) {
    assert.ok(result.notes.includes(part), part)
  }
})

test('a pre-release is refused for a used tag or release, and outside a push to main', () => {
  for (const [env, expected] of [
    [{ FAKE_RELEASES: `v0.0.1 ${CI.TAG}` }, /already exists\. Releases are never replaced/],
    [{ FAKE_TAGS: CI.TAG }, /already exists\. Tags are never moved/],
    [{ GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/1/merge' }, /pushes to main only/],
    [{ GITHUB_REF: 'refs/heads/other' }, /pushes to main only/],
    [{ EXPECTED_SHA256: sha('other') }, /not the file the build job verified/],
  ]) {
    const result = publish({ ...CI, ...env })
    assert.deepEqual([result.ok, result.log], [false, ''], String(expected))
    assert.match(result.out, expected)
  }
  // Tag 170 is another build, not this one.
  assert.ok(publish({ ...CI, FAKE_TAGS: `${CI.TAG}0` }).ok)
})

test('a pre-release that GitHub lists wrongly is taken back', () => {
  for (const env of [{ FAKE_PRERELEASE: 'false' }, { FAKE_TAG_COMMIT: 'c2' }]) {
    const result = publish({ ...CI, ...env })
    assert.deepEqual([result.ok, result.public], [false, false])
  }
})
