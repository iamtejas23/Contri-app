// Latest stable release lookup + comparison with the installed app version.
// Public, unauthenticated GitHub API; no tokens. Pure helpers are exported for tests.

export const RELEASES_LATEST_URL = 'https://api.github.com/repos/iamtejas23/Contri-app/releases/latest'
export const RELEASES_LIST_URL = 'https://api.github.com/repos/iamtejas23/Contri-app/releases?per_page=100'
export const RELEASES_PAGE_URL = 'https://github.com/iamtejas23/Contri-app/releases'
export const RELEASE_CACHE_KEY = 'contri-latest-release'
export const RELEASE_CACHE_TTL_MS = 6 * 60 * 60 * 1000

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/

/** "v1.3.2" | "1.3.2" | "1.3.3-ci.5" -> { major, minor, patch, suffix } or null. */
export const parseVersion = (value) => {
  const text = String(value ?? '').trim()
  const match = VERSION_RE.exec(text)
  if (!match) return null
  const suffix = text.replace(/^v?\d+\.\d+\.\d+/, '')
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), suffix }
}

/** Compares X.Y.Z only; returns -1, 0 or 1, or null when either side is unparseable. */
export const compareVersions = (a, b) => {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (!left || !right) return null
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1
  }
  return 0
}

const isTrustedReleaseUrl = (url) => typeof url === 'string' && url.startsWith(`${RELEASES_PAGE_URL}/`)

/** Validates a GitHub release payload; drafts, pre-releases and odd tags are rejected. */
export const toStableRelease = (payload) => {
  if (!payload || typeof payload !== 'object' || payload.draft || payload.prerelease) return null
  const tag = String(payload.tag_name || '')
  const parsed = parseVersion(tag)
  if (!parsed || parsed.suffix) return null
  return {
    tag,
    version: `${parsed.major}.${parsed.minor}.${parsed.patch}`,
    url: isTrustedReleaseUrl(payload.html_url) ? payload.html_url : `${RELEASES_PAGE_URL}/tag/${encodeURIComponent(tag)}`,
    publishedAt: payload.published_at || null,
  }
}

/**
 * 'up-to-date' | 'update-available' | 'ahead' (newer test build) | 'unknown'
 * A CI/test build (e.g. 1.3.3-ci.5) of the same X.Y.Z as the release counts as up to date.
 */
export const getUpdateStatus = (installedVersion, latestRelease) => {
  if (!installedVersion || !latestRelease) return 'unknown'
  const result = compareVersions(installedVersion, latestRelease.version)
  if (result === null) return 'unknown'
  if (result < 0) return 'update-available'
  if (result > 0) return 'ahead'
  return 'up-to-date'
}

export const readCachedRelease = (storage = globalThis.localStorage) => {
  try {
    const raw = storage?.getItem(RELEASE_CACHE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    const release = toStableRelease({ tag_name: data?.tag, html_url: data?.url, published_at: data?.publishedAt })
    if (!release || !Number.isFinite(data?.fetchedAt)) return null
    return { ...release, fetchedAt: data.fetchedAt }
  } catch {
    return null
  }
}

export const writeCachedRelease = (release, now = Date.now(), storage = globalThis.localStorage) => {
  try {
    storage?.setItem(RELEASE_CACHE_KEY, JSON.stringify({ tag: release.tag, url: release.url, publishedAt: release.publishedAt, fetchedAt: now }))
  } catch {
    /* storage full or unavailable: the live value is still shown */
  }
}

export const isCacheFresh = (cached, now = Date.now()) => Boolean(cached && now - cached.fetchedAt < RELEASE_CACHE_TTL_MS)

export class ReleaseLookupError extends Error {
  constructor(kind, message) {
    super(message)
    this.kind = kind // 'offline' | 'rate-limited' | 'http' | 'invalid' | 'timeout' | 'network'
  }
}

const newestStable = (payloads) => payloads.map(toStableRelease).filter(Boolean)
  .sort((a, b) => compareVersions(b.version, a.version))[0] || null

/**
 * Fetches the latest stable release. Throws ReleaseLookupError with a `kind`.
 * GitHub's "Latest" can be a CI build from main; then the release list has the stable one.
 */
export const fetchLatestRelease = async ({ fetchImpl = globalThis.fetch, timeoutMs = 8000, online = globalThis.navigator?.onLine ?? true } = {}) => {
  if (online === false) throw new ReleaseLookupError('offline', 'You are offline.')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const read = async (url) => {
    let response
    try {
      response = await fetchImpl(url, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller.signal,
        cache: 'no-store',
      })
    } catch (error) {
      throw new ReleaseLookupError(error?.name === 'AbortError' ? 'timeout' : 'network', 'Could not reach GitHub.')
    }
    const remaining = response.headers?.get?.('x-ratelimit-remaining')
    if (response.status === 429 || (response.status === 403 && remaining === '0')) {
      throw new ReleaseLookupError('rate-limited', 'GitHub is rate-limiting update checks.')
    }
    if (!response.ok) throw new ReleaseLookupError('http', `GitHub returned ${response.status}.`)
    try {
      return await response.json()
    } catch {
      throw new ReleaseLookupError('invalid', 'GitHub returned an unexpected response.')
    }
  }
  try {
    const latest = toStableRelease(await read(RELEASES_LATEST_URL))
    if (latest) return latest
    for (let page = 1; page <= 10; page += 1) {
      const releases = await read(`${RELEASES_LIST_URL}&page=${page}`)
      if (!Array.isArray(releases)) break
      const stable = newestStable(releases)
      if (stable) return stable
      if (releases.length < 100) break
    }
    throw new ReleaseLookupError('invalid', 'No stable release found.')
  } finally {
    clearTimeout(timer)
  }
}
