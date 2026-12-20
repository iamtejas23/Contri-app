import assert from 'node:assert/strict'
import test from 'node:test'

import {
  checksumFromDigest,
  checksumFromSidecar,
  fetchJson,
  fetchLatestRelease,
  fetchLatestStable,
  formatBytes,
  inlineSegments,
  isPublishedRelease,
  isStableTag,
  isTrustedGitHubUrl,
  latestStableRelease,
  parseReleaseNotes,
  RELEASE_HISTORY_API_URL,
  releaseVersion,
  selectApkAsset,
  selectChecksumAsset,
  validateLatestRelease,
} from '../docs/release-data.js'

const apkAsset = (name = 'app-debug.apk') => ({
  name,
  size: 12_694_449,
  browser_download_url: `https://github.com/iamtejas23/Contri-app/releases/download/tag/${name}`,
  digest: `sha256:${'a'.repeat(64)}`,
})

const release = (tag, published, options = {}) => ({
  tag_name: tag,
  name: `Contri ${tag}`,
  published_at: published,
  draft: false,
  prerelease: false,
  html_url: `https://github.com/iamtejas23/Contri-app/releases/tag/${tag}`,
  assets: [apkAsset(options.apkName), ...(options.checksum ? [{
    name: `contri-${tag}-sha256.txt`,
    size: 88,
    browser_download_url: `https://github.com/iamtejas23/Contri-app/releases/download/${tag}/contri-${tag}-sha256.txt`,
  }] : [])],
})

test('latest stable selection ignores drafts and prereleases and sorts by published date', () => {
  const older = release('v1.0.0', '2026-11-10T09:00:00Z')
  const newer = release('v1.0.1', '2026-11-12T03:00:00Z')
  const draft = { ...release('v1.0.2', '2026-11-13T03:00:00Z'), draft: true }
  const preview = { ...release('v2.0.0-rc.1', '2026-11-14T03:00:00Z'), prerelease: true }
  assert.equal(latestStableRelease([older, preview, draft, newer]), newer)
})

test('latest release response must be stable and contain valid metadata', () => {
  const stable = release('v1.0.1', '2026-11-12T03:00:00Z')
  assert.equal(validateLatestRelease(stable), stable)
  assert.throws(() => validateLatestRelease({ ...stable, prerelease: true }), /invalid release metadata/)
  assert.throws(() => validateLatestRelease({ ...stable, published_at: 'unknown' }), /invalid release metadata/)
})

test('APK selection accepts the single APK asset even if its name is generic', () => {
  const current = release('v1.0.1', '2026-11-12T03:00:00Z', { apkName: 'app-debug.apk' })
  assert.equal(selectApkAsset(current).name, 'app-debug.apk')
  assert.equal(selectApkAsset(release('v1.0.2', '2026-11-13T03:00:00Z', { apkName: 'contri-app-v1.0.2.apk' })).name, 'contri-app-v1.0.2.apk')
})

test('ambiguous, zero-size and untrusted APK assets are not offered for download', () => {
  const multiple = release('v1.0.1', '2026-11-12T03:00:00Z')
  multiple.assets.push(apkAsset('other.apk'))
  assert.equal(selectApkAsset(multiple), null)
  multiple.assets[1].browser_download_url = 'http://example.com/other.apk'
  assert.equal(selectApkAsset(multiple).name, 'app-debug.apk')
  const empty = release('v1.0.1', '2026-11-12T03:00:00Z')
  empty.assets[0].size = 0
  assert.equal(selectApkAsset(empty), null)
})

test('checksum sidecar is matched to release tag and uses the APK digest when available', () => {
  const current = release('v1.0.1', '2026-11-12T03:00:00Z', { checksum: true })
  const apk = selectApkAsset(current)
  assert.equal(selectChecksumAsset(current, apk).name, 'contri-v1.0.1-sha256.txt')
  assert.equal(checksumFromDigest(apk.digest), 'a'.repeat(64))
  assert.equal(checksumFromSidecar(`${'b'.repeat(64)}  other.apk\n${'c'.repeat(64)}  app-debug.apk`, apk.name), 'c'.repeat(64))
})

test('GitHub asset URLs are constrained and download sizes use binary units', () => {
  assert.equal(isTrustedGitHubUrl('https://github.com/owner/repo/releases/file.apk'), true)
  assert.equal(isTrustedGitHubUrl('https://evilgithub.com/file.apk'), false)
  assert.equal(isTrustedGitHubUrl('javascript:alert(1)'), false)
  assert.equal(formatBytes(12_694_449), '12.11 MiB')
})

test('release API helper validates HTTP status and sends GitHub JSON accept header', async () => {
  let request
  const payload = { tag_name: 'v1.0.1' }
  const result = await fetchJson('https://api.github.com/test', async (url, options) => {
    request = { url, options }
    return { ok: true, json: async () => payload }
  })
  assert.equal(result, payload)
  assert.equal(request.options.headers.Accept, 'application/vnd.github+json')
  await assert.rejects(fetchJson('https://api.github.com/test', async () => ({ ok: false, status: 403 })), /failed \(403\)/)
})

test('the download panel keeps offering the official version while a CI build is Latest', async () => {
  const stable = release('v1.5.1', '2026-12-16T08:55:12Z')
  const ci = (run) => release(`ci-1.5.2-${run}`, '2026-12-17T08:00:00Z')
  const serve = (latest, ...pages) => async (url) => ({
    ok: true, json: async () => (/\/latest$/.test(url) ? latest : pages[Number(/&page=(\d+)$/.exec(url)[1]) - 1]),
  })
  assert.equal(await fetchLatestStable(serve(stable)), stable)
  assert.equal(await fetchLatestStable(serve(ci(20), [ci(20), stable])), stable)
  assert.equal(await fetchLatestStable(serve(ci(200), Array.from({ length: 100 }, (_, i) => ci(200 - i)), [stable])), stable)
  await assert.rejects(fetchLatestStable(serve(ci(20), [ci(20)])), /no stable release/)
})

// What the repository page shows as Latest, e.g. "Contri v1.5.2" with tag ci-1.5.2-23.
const ciRelease = (run, published = '2026-12-20T06:16:39Z') => {
  const tag = `ci-1.5.2-${run}`
  const asset = (name, size) => ({ name, size, browser_download_url: `https://github.com/iamtejas23/Contri-app/releases/download/${tag}/${name}` })
  return {
    tag_name: tag, name: 'Contri v1.5.2', published_at: published, draft: false, prerelease: false,
    html_url: `https://github.com/iamtejas23/Contri-app/releases/tag/${tag}`,
    assets: [asset(`contri-1.5.2-ci.${run}-sha256.txt`, 99), asset(`Contri-App-1.5.2-ci.${run}.apk`, 13_515_091)],
  }
}

test('the download panel shows the same release GitHub marks Latest, including a CI build', async () => {
  const latest = ciRelease(23)
  const requested = []
  const result = await fetchLatestRelease(async (url) => { requested.push(url); return { ok: true, json: async () => latest } })
  assert.equal(result, latest)
  assert.deepEqual(requested, ['https://api.github.com/repos/iamtejas23/Contri-app/releases/latest'])
  assert.equal(releaseVersion(latest), 'v1.5.2')
  assert.equal(selectApkAsset(latest).name, 'Contri-App-1.5.2-ci.23.apk')
  assert.equal(selectChecksumAsset(latest, selectApkAsset(latest)).name, 'contri-1.5.2-ci.23-sha256.txt')
  const stable = release('v1.5.1', '2026-12-16T08:55:12Z')
  assert.equal(await fetchLatestRelease(async () => ({ ok: true, json: async () => stable })), stable)
  assert.equal(releaseVersion(stable), 'v1.5.1')
})

test('drafts, pre-releases and unknown tags are never offered or listed', async () => {
  assert.equal(isPublishedRelease(ciRelease(23)), true)
  assert.equal(isPublishedRelease(release('v1.5.1', '2026-12-16T08:55:12Z')), true)
  assert.equal(isPublishedRelease({ ...ciRelease(19), prerelease: true }), false)
  assert.equal(isPublishedRelease({ ...ciRelease(24), draft: true }), false)
  for (const tag of ['v1.3.0-debug', 'v1.3.4-ci.13', 'ci-1.5.2-0', 'ci-1.5-2', 'latest']) {
    assert.equal(isPublishedRelease(release(tag, '2026-12-12T12:00:00Z')), false, tag)
  }
  await assert.rejects(fetchLatestRelease(async () => ({ ok: true, json: async () => ({ ...ciRelease(24), draft: true }) })), /invalid release metadata/)
})

test('CI and testing tags are never treated as stable, even without the prerelease flag', () => {
  const stable = release('v1.3.3', '2026-12-11T16:49:52Z')
  const ci = { ...release('v1.3.4-ci.12', '2026-12-12T10:00:00Z'), prerelease: true }
  const mislabelledCi = release('v1.3.4-ci.13', '2026-12-12T11:00:00Z')
  const debug = release('v1.3.0-debug', '2026-12-12T12:00:00Z')
  assert.equal(latestStableRelease([ci, mislabelledCi, debug, stable]), stable)
  assert.throws(() => validateLatestRelease(mislabelledCi), /invalid release metadata/)
  assert.equal(isStableTag('v1.3.3'), true)
  assert.equal(isStableTag('1.3.3'), true)
  for (const tag of ['v1.3.4-ci.1', 'v1.3.0-debug', 'v2.0.0-rc.1', 'latest', '', undefined]) assert.equal(isStableTag(tag), false, String(tag))
})

test('release history requests a full page so CI pre-releases cannot crowd out stable ones', () => {
  assert.match(RELEASE_HISTORY_API_URL, /\/releases\?per_page=100$/)
})


test('release notes become plain blocks; tables are dropped and only GitHub links are linkable', () => {
  const notes = [
    '## Contri v1.3.3', '', 'Installs as an update over v1.3.2.', '', "### What's new",
    '- Profile pictures are **perfect circles**', '- New `App version` section', '',
    '| | |', '|---|---|', '| Version | 1.3.3 |', '', '> Quoted note',
    '**Full Changelog**: https://github.com/iamtejas23/Contri-app/compare/v1.3.2...v1.3.3',
    '<script>alert(1)</script>',
  ].join('\n')
  const blocks = parseReleaseNotes(notes)
  assert.deepEqual(blocks.map((block) => block.type), ['heading', 'paragraph', 'heading', 'list', 'paragraph', 'paragraph', 'paragraph'])
  assert.deepEqual(blocks[3].items, ['Profile pictures are **perfect circles**', 'New `App version` section'])
  assert.equal(blocks[4].text, 'Quoted note')
  assert.ok(!blocks.some((block) => (block.text || '').includes('|')))
  // Raw HTML stays text; the page renders it with textContent.
  assert.deepEqual(inlineSegments(blocks[6].text), [{ type: 'text', text: '<script>alert(1)</script>' }])
  assert.deepEqual(inlineSegments(blocks[5].text).map((segment) => segment.type), ['bold', 'text', 'link'])
  assert.deepEqual(inlineSegments('see https://evil.example/x'), [{ type: 'text', text: 'see ' }, { type: 'text', text: 'https://evil.example/x' }])
  assert.deepEqual(parseReleaseNotes(''), [])
  assert.deepEqual(parseReleaseNotes(null), [])
})
