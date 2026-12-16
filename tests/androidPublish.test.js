// scripts/publish-release.sh against a fake GitHub: what it publishes, and what it refuses.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { after, test } from 'node:test'

import { ROOT, versionReferences } from '../scripts/android-tools.mjs'

const work = mkdtempSync(join(tmpdir(), 'contri-publish-'))
after(() => rmSync(work, { recursive: true, force: true }))

// The changelog must have a section for the version, so use the current one.
const TAG = `v${versionReferences()['package.json']}`
const APK = `Contri-App-${TAG}.apk`
const SUMS = `contri-${TAG}-sha256.txt`
const sha = (text) => createHash('sha256').update(text).digest('hex')

// Keeps the uploaded files in $FAKE and writes every call that changes something to its log.
const fakeGh = `#!/usr/bin/env bash
case "$1 $2" in
  "api repos/o/r/commits/"*) echo "$FAKE_TAG_COMMIT" ;;
  "api --paginate") printf '%s\\n' $FAKE_RELEASES ;;
  "api repos/o/r/releases/latest") if [[ -f "$FAKE/live" ]]; then cat "$FAKE/live"; else echo v0.0.1; fi ;;
  "release create") echo "create $*" >> "$FAKE/log"; mkdir "$FAKE/files"; cp "$4" "$5" "$FAKE/files/" ;;
  "release download") mkdir -p "$5"; cp "$FAKE/files/"* "$5/"; [[ -z "$FAKE_BAD_DRAFT" ]] || echo x >> "$5/${APK}" ;;
  "release edit") echo "edit $4" >> "$FAKE/log"; if [[ "$4" == --draft=false ]]; then echo "$3" > "$FAKE/live"; else rm "$FAKE/live"; fi ;;
  *) echo "unexpected: $*" >&2; exit 9 ;;
esac
`
const fakeCurl = `#!/usr/bin/env bash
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
  writeFileSync(join(release, APK), 'apk bytes')
  writeFileSync(join(release, SUMS), `${sha('apk bytes')}  ${APK}\n`)
  change(release)
  const result = spawnSync('bash', ['scripts/publish-release.sh', release], {
    cwd: ROOT, encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`, HOME: dir, FAKE: dir, FAKE_TAG_COMMIT: 'c1', FAKE_RELEASES: 'v0.0.1', FAKE_BAD_DRAFT: '', FAKE_BAD_PUBLIC: '',
      GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'c1', GITHUB_RUN_ID: '7', GITHUB_SERVER_URL: 'https://github.test', TAG, EXPECTED_SHA256: sha('apk bytes'), ...env,
    },
  })
  const log = existsSync(join(dir, 'log')) ? readFileSync(join(dir, 'log'), 'utf8') : ''
  return { ok: result.status === 0, out: result.stdout + result.stderr, log, live: existsSync(join(dir, 'live')) }
}

test('the file from the build job is drafted, compared, published and compared again', () => {
  const result = publish()
  assert.ok(result.ok, result.out)
  assert.match(result.log, /^create .*--verify-tag --draft [^]*\nedit --draft=false\n$/)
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
  assert.deepEqual([draft.ok, draft.live, /edit/.test(draft.log)], [false, false, false])
  assert.match(draft.out, /stays a draft/)
  const live = publish({ FAKE_BAD_PUBLIC: '1' })
  assert.deepEqual([live.ok, live.live], [false, false])
  assert.match(live.log, /edit --draft=false\nedit --draft=true\n$/)
})
