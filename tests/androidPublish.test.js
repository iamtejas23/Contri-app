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
  "api --paginate")
    if [[ "$*" == *prerelease* ]]; then
      [[ -z "$FAKE_LIST_FAILS" || ! -f "$FAKE/public" ]] || exit 1
      printf '%s\\n' $FAKE_PUBLISHED
      if [[ -f "$FAKE/live" ]]; then printf '%s\\n' $FAKE_RACE; fi
      exit
    fi
    printf '%s\\n' $FAKE_RELEASES ;;
  "api repos/o/r/releases/latest") if [[ -n "$FAKE_STUCK" ]]; then echo "$FAKE_STUCK"; elif [[ -f "$FAKE/live" ]]; then cat "$FAKE/live"; else echo "$FAKE_LATEST"; fi ;;
  "release create") echo "create $*" >> "$FAKE/log"; mkdir "$FAKE/files"; cp "$4" "$5" "$FAKE/files/"; while [[ "$1" != --notes-file ]]; do shift; done; cp "$2" "$FAKE/notes" ;;
  "release download") mkdir -p "$5"; cp "$FAKE/files/"* "$5/"; [[ -z "$FAKE_BAD_DRAFT" ]] || echo x >> "$(ls "$5/"*.apk)" ;;
  "release edit") echo "edit \${*:3}" >> "$FAKE/log"
    if [[ "$4" == --draft=true ]]; then rm -f "$FAKE/public"; elif [[ "$4" == --latest ]]; then [[ -f "$FAKE/public" ]] || exit 8; echo "$3" > "$FAKE/live"; else touch "$FAKE/public"; fi ;;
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
      PATH: `${bin}:${process.env.PATH}`, HOME: dir, FAKE: dir, FAKE_TAG_COMMIT: 'c1', FAKE_RELEASES: 'v0.0.1', FAKE_BAD_DRAFT: '', FAKE_BAD_PUBLIC: '', FAKE_NO_DOWNLOAD: '', FAKE_TAGS: '', FAKE_STUCK: '', FAKE_LATEST: 'v0.0.1', FAKE_PRERELEASE: 'false', FAKE_PUBLISHED: 'v0.0.1', FAKE_RACE: '', FAKE_LIST_FAILS: '', RETRY_WAIT: '0',
      GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'c1', GITHUB_RUN_ID: '7', GITHUB_SERVER_URL: 'https://github.test', TAG, EXPECTED_SHA256: sha('apk bytes'), ...env,
    },
  })
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '')
  return { ok: result.status === 0, out: result.stdout + result.stderr, log: read('log'), notes: read('notes'), latest: read('live').trim() || env.FAKE_LATEST || 'v0.0.1', public: existsSync(join(dir, 'public')) }
}

test('the file from the build job is drafted, compared, published and compared again', () => {
  const result = publish()
  assert.ok(result.ok, result.out)
  assert.match(result.log, /^create .*--verify-tag --draft --title Contri v[\d.]+ [^]*\nedit v[\d.]+ --draft=false --prerelease=false --latest=false\nedit v[\d.]+ --latest\n$/)
  assert.doesNotMatch(result.log, /--prerelease |--target/)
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
    // It was never Latest, so nobody was pointed to it.
    assert.match(live.log, /edit \S+ --draft=false [^\n]+ --latest=false\nedit \S+ --draft=true\n$/)
  }
})

test('a push to main becomes a normal release of that commit, and Latest once its download matched', () => {
  const result = publish(CI)
  assert.ok(result.ok, result.out)
  assert.match(result.log, /^create release create ci-9\.9\.9-17 Contri-App-9\.9\.9-ci\.17\.apk contri-9\.9\.9-ci\.17-sha256\.txt --target c1 --draft --title Contri 9\.9\.9-ci\.17 \(CI build\) [^\n]*\nedit ci-9\.9\.9-17 --draft=false --prerelease=false --latest=false\nedit ci-9\.9\.9-17 --latest\n$/)
  assert.deepEqual([result.public, result.latest], [true, CI.TAG])
  assert.ok(result.out.includes(`The public APK is the file this run built: ${sha('apk bytes')}`))
  for (const part of ['Commit: c1', 'Build number: 17', 'versionCode 9009010', sha('apk bytes'), config.signingCertSha256, 'not a stable release', config.packageId, '9 bytes', '[v0.0.1](https://github.test/o/r/releases/tag/v0.0.1)', 'https://github.test/o/r/actions/runs/7']) {
    assert.ok(result.notes.includes(part), part)
  }
})

test('a CI build is refused for a used tag or release, and outside a push to main', () => {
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

test('builds that finish out of order never take Latest from a newer one', () => {
  const publishing = 'edit ci-9.9.9-17 --draft=false --prerelease=false --latest=false\n'
  // A newer build, or the official version this build led up to, is already published.
  for (const newer of ['ci-9.9.9-18', 'v9.9.9', 'ci-10.0.0-3']) {
    const result = publish({ ...CI, FAKE_PUBLISHED: `v0.0.1 ${newer}`, FAKE_LATEST: newer })
    assert.ok(result.ok, result.out)
    assert.ok(result.log.endsWith(publishing), result.log)
    assert.deepEqual([result.public, result.latest], [true, newer])
  }
  // It appears at the last moment, after this run took Latest: this run gives it back.
  const race = publish({ ...CI, FAKE_RACE: 'ci-9.9.9-18' })
  assert.ok(race.ok, race.out)
  assert.ok(race.log.endsWith(`${publishing}edit ci-9.9.9-17 --latest\nedit ci-9.9.9-18 --latest\n`), race.log)
  assert.equal(race.latest, 'ci-9.9.9-18')
  // An older one does not matter.
  assert.equal(publish({ ...CI, FAKE_PUBLISHED: 'v0.0.1 ci-9.9.9-9 v9.9.8' }).latest, CI.TAG)
})

test('the run fails when GitHub does not confirm Latest, or cannot list the releases', () => {
  const stuck = publish({ ...CI, FAKE_STUCK: 'v0.0.1' })
  assert.equal(stuck.ok, false)
  assert.match(stuck.out, /GitHub shows v0\.0\.1 as Latest instead of ci-9\.9\.9-17/)
  const unlisted = publish({ ...CI, FAKE_LIST_FAILS: '1' })
  assert.deepEqual([unlisted.ok, unlisted.latest], [false, 'v0.0.1'])
})

test('a release that GitHub shows wrongly is taken back', () => {
  for (const env of [{ FAKE_PRERELEASE: 'true' }, { FAKE_TAG_COMMIT: 'c2' }]) {
    const result = publish({ ...CI, ...env })
    assert.deepEqual([result.ok, result.public], [false, false])
  }
})
