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
  toRelease,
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

test('only published releases with an official or main-build tag are accepted', () => {
  assert.equal(toRelease(releasePayload).version, '1.3.2')
  assert.equal(toRelease({ ...releasePayload, prerelease: true }), null)
  assert.equal(toRelease({ ...releasePayload, draft: true }), null)
  assert.equal(toRelease({ ...releasePayload, tag_name: 'v1.3.0-debug' }), null)
  assert.equal(toRelease({ ...releasePayload, tag_name: 'ci-1.5.2-24' }).version, '1.5.2-ci.24')
  assert.equal(toRelease({ ...releasePayload, tag_name: 'ci-1.5.2-24', prerelease: true }), null)
  assert.equal(toRelease({ ...releasePayload, tag_name: 'ci-1.5.2-0' }), null)
  assert.equal(toRelease(null), null)
})

test('release links are limited to the project releases page', () => {
  const evil = toRelease({ ...releasePayload, html_url: 'https://evil.example/x' })
  assert.equal(evil.url, `${RELEASES_PAGE_URL}/tag/v1.3.2`)
})

test('update status compares the installed native version with the latest release', () => {
  const latest = toRelease(releasePayload)
  assert.equal(getUpdateStatus('1.3.1', latest), 'update-available')
  assert.equal(getUpdateStatus('1.3.2', latest), 'up-to-date')
  assert.equal(getUpdateStatus('1.3.3-ci.7', latest), 'ahead')
  assert.equal(getUpdateStatus(null, latest), 'unknown')
  assert.equal(getUpdateStatus('1.3.2', null), 'unknown')
  assert.equal(getUpdateStatus('garbage', latest), 'unknown')
})

test('builds from main are compared by run number, and the official version comes after them', () => {
  const build = toRelease({ ...releasePayload, tag_name: 'ci-1.5.2-24' })
  assert.equal(getUpdateStatus('1.5.2-ci.24', build), 'up-to-date')
  assert.equal(getUpdateStatus('1.5.2-ci.9', build), 'update-available')
  assert.equal(getUpdateStatus('1.5.1', build), 'update-available')
  assert.equal(getUpdateStatus('1.5.2-ci.25', build), 'ahead')
  assert.equal(getUpdateStatus('1.5.2', build), 'ahead')
  assert.equal(getUpdateStatus('1.5.2-ci.24', toRelease({ ...releasePayload, tag_name: 'v1.5.2' })), 'update-available')
})

test('a main build survives the cache', () => {
  const storage = memoryStorage()
  writeCachedRelease(toRelease({ ...releasePayload, tag_name: 'ci-1.5.2-24' }), 1_000, storage)
  assert.equal(readCachedRelease(storage).version, '1.5.2-ci.24')
})

test('cache round-trips, expires and ignores corrupt data', () => {
  const storage = memoryStorage()
  const latest = toRelease(releasePayload)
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

test('fetchLatestRelease returns the official release without auth headers', async () => {
  let seen
  const release = await fetchLatestRelease({
    online: true,
    fetchImpl: async (url, init) => { seen = { url, init }; return response(200, releasePayload) },
  })
  assert.equal(release.tag, 'v1.3.2')
  assert.match(seen.url, /\/releases\/latest$/)
  assert.equal(seen.init.headers.Authorization, undefined)
})

test('a main build marked Latest is returned with a single request', async () => {
  const urls = []
  const release = await fetchLatestRelease({
    online: true,
    fetchImpl: async (url) => { urls.push(url); return response(200, { ...releasePayload, tag_name: 'ci-1.5.2-24' }) },
  })
  assert.equal(release.version, '1.5.2-ci.24')
  assert.equal(urls.length, 1)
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
