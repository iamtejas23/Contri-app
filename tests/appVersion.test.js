import assert from 'node:assert/strict'
import test from 'node:test'

import {
  RELEASE_CACHE_KEY,
  RELEASE_CACHE_TTL_MS,
  RELEASES_PAGE_URL,
  compareVersions,
  fetchLatestRelease,
  getUpdateStatus,
  isCacheFresh,
  parseVersion,
  readCachedRelease,
  toStableRelease,
  writeCachedRelease,
} from '../src/lib/appVersion.js'

const memoryStorage = () => {
  const data = new Map()
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data }
}

const response = (status, body, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: async () => { if (body instanceof Error) throw body; return body },
})

const releasePayload = {
  tag_name: 'v1.3.2',
  html_url: `${RELEASES_PAGE_URL}/tag/v1.3.2`,
  published_at: '2026-12-11T16:04:05Z',
  draft: false,
  prerelease: false,
}

test('parses and compares versions, ignoring CI suffixes for ordering', () => {
  assert.deepEqual(parseVersion('v1.3.2'), { major: 1, minor: 3, patch: 2, suffix: '' })
  assert.equal(parseVersion('1.3.3-ci.5').suffix, '-ci.5')
  assert.equal(parseVersion('latest'), null)
  assert.equal(compareVersions('1.3.1', 'v1.3.2'), -1)
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1)
  assert.equal(compareVersions('1.3.2-ci.4', 'v1.3.2'), 0)
  assert.equal(compareVersions('nope', 'v1.3.2'), null)
})

test('only stable, non-draft releases with plain vX.Y.Z tags are accepted', () => {
  assert.equal(toStableRelease(releasePayload).version, '1.3.2')
  assert.equal(toStableRelease({ ...releasePayload, prerelease: true }), null)
  assert.equal(toStableRelease({ ...releasePayload, draft: true }), null)
  assert.equal(toStableRelease({ ...releasePayload, tag_name: 'v1.3.0-debug' }), null)
  assert.equal(toStableRelease(null), null)
})

test('release links are limited to the project releases page', () => {
  const evil = toStableRelease({ ...releasePayload, html_url: 'https://evil.example/x' })
  assert.equal(evil.url, `${RELEASES_PAGE_URL}/tag/v1.3.2`)
})

test('update status compares the installed native version with the latest release', () => {
  const latest = toStableRelease(releasePayload)
  assert.equal(getUpdateStatus('1.3.1', latest), 'update-available')
  assert.equal(getUpdateStatus('1.3.2', latest), 'up-to-date')
  assert.equal(getUpdateStatus('1.3.3-ci.7', latest), 'ahead')
  assert.equal(getUpdateStatus(null, latest), 'unknown')
  assert.equal(getUpdateStatus('1.3.2', null), 'unknown')
  assert.equal(getUpdateStatus('garbage', latest), 'unknown')
})

test('cache round-trips, expires and ignores corrupt data', () => {
  const storage = memoryStorage()
  const latest = toStableRelease(releasePayload)
  writeCachedRelease(latest, 1_000, storage)
  const cached = readCachedRelease(storage)
  assert.equal(cached.tag, 'v1.3.2')
  assert.equal(isCacheFresh(cached, 1_000 + RELEASE_CACHE_TTL_MS - 1), true)
  assert.equal(isCacheFresh(cached, 1_000 + RELEASE_CACHE_TTL_MS), false)
  storage.setItem(RELEASE_CACHE_KEY, '{not json')
  assert.equal(readCachedRelease(storage), null)
  storage.setItem(RELEASE_CACHE_KEY, JSON.stringify({ tag: 'v2.0.0-beta', fetchedAt: 1 }))
  assert.equal(readCachedRelease(storage), null)
})

test('fetchLatestRelease returns the stable release without auth headers', async () => {
  let seen
  const release = await fetchLatestRelease({
    online: true,
    fetchImpl: async (url, init) => { seen = { url, init }; return response(200, releasePayload) },
  })
  assert.equal(release.tag, 'v1.3.2')
  assert.match(seen.url, /\/releases\/latest$/)
  assert.equal(seen.init.headers.Authorization, undefined)
})

test('when a CI build is Latest, the newest stable release is taken from the list', async () => {
  const ci = (run) => ({ ...releasePayload, tag_name: `ci-1.3.3-${run}` })
  const lookup = async (pages) => {
    const urls = []
    const release = await fetchLatestRelease({
      online: true,
      fetchImpl: async (url) => {
        urls.push(url)
        return response(200, /\/latest$/.test(url) ? ci(200) : pages[Number(/&page=(\d+)$/.exec(url)[1]) - 1])
      },
    }).catch((error) => error.kind)
    return [release.tag || release, urls.length]
  }
  const older = { ...releasePayload, tag_name: 'v1.3.1' }
  assert.deepEqual(await lookup([[ci(200), older, releasePayload]]), ['v1.3.2', 2])
  assert.deepEqual(await lookup([Array.from({ length: 100 }, (_, i) => ci(200 - i)), [releasePayload]]), ['v1.3.2', 3])
  assert.deepEqual(await lookup([[ci(1)]]), ['invalid', 2])
})

test('fetchLatestRelease reports offline, rate limiting, HTTP errors, bad payloads and timeouts', async () => {
  const kindOf = async (options) => {
    try { await fetchLatestRelease(options); return 'ok' } catch (error) { return error.kind }
  }
  assert.equal(await kindOf({ online: false, fetchImpl: async () => response(200, releasePayload) }), 'offline')
  assert.equal(await kindOf({ online: true, fetchImpl: async () => response(403, {}, { 'x-ratelimit-remaining': '0' }) }), 'rate-limited')
  assert.equal(await kindOf({ online: true, fetchImpl: async () => response(429, {}) }), 'rate-limited')
  assert.equal(await kindOf({ online: true, fetchImpl: async () => response(500, {}) }), 'http')
  assert.equal(await kindOf({ online: true, fetchImpl: async () => response(200, new Error('bad json')) }), 'invalid')
  assert.equal(await kindOf({ online: true, fetchImpl: async () => response(200, { ...releasePayload, prerelease: true }) }), 'invalid')
  assert.equal(await kindOf({ online: true, fetchImpl: async () => { throw new TypeError('Failed to fetch') } }), 'network')
  assert.equal(await kindOf({
    online: true,
    timeoutMs: 10,
    fetchImpl: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }),
  }), 'timeout')
})
