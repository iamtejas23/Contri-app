// Latest release lookup + comparison with the installed app version.
// Public, unauthenticated GitHub API; no tokens. Pure helpers are exported for tests.

export const RELEASES_LATEST_URL = 'https://api.github.com/repos/iamtejas23/Contri-app/releases/latest'
export const RELEASES_PAGE_URL = 'https://github.com/iamtejas23/Contri-app/releases'
// v2: the first key only ever held official releases, so its value can be out of date.
export const RELEASE_CACHE_KEY = 'contri-latest-release-v2'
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

/** The run number of a build from main ("1.5.2-ci.24" -> 24), Infinity for an official version, else null. */
const buildRank = (value) => {
  const suffix = parseVersion(value)?.suffix
  if (suffix === '') return Infinity
  const run = /^-ci\.(\d+)$/.exec(suffix ?? '')
  return run ? Number(run[1]) : null
}

const isTrustedReleaseUrl = (url) => typeof url === 'string' && url.startsWith(`${RELEASES_PAGE_URL}/`)

const OFFICIAL_TAG = /^v?(\d+\.\d+\.\d+)$/
const CI_TAG = /^ci-(\d+\.\d+\.\d+)-([1-9]\d*)$/

/**
 * Validates a GitHub release payload: an official vX.Y.Z, or a build from main
 * (tag ci-1.5.2-24, which installs as 1.5.2-ci.24). Anything else is rejected.
 */
export const toRelease = (payload) => {
  if (!payload || typeof payload !== 'object' || payload.draft || payload.prerelease) return null
  const tag = String(payload.tag_name || '')
  const ci = CI_TAG.exec(tag)
  const version = ci ? `${ci[1]}-ci.${ci[2]}` : OFFICIAL_TAG.exec(tag)?.[1]
  if (!version) return null
  return {
    tag,
    version,
    url: isTrustedReleaseUrl(payload.html_url) ? payload.html_url : `${RELEASES_PAGE_URL}/tag/${encodeURIComponent(tag)}`,
    publishedAt: payload.published_at || null,
  }
}

/**
 * 'up-to-date' | 'update-available' | 'ahead' | 'unknown'
 * Builds of the same X.Y.Z are ordered by run number, and the official X.Y.Z comes after them all,
 * as in scripts/newest-release.mjs.
 */
export const getUpdateStatus = (installedVersion, latestRelease) => {
  if (!installedVersion || !latestRelease) return 'unknown'
  let result = compareVersions(installedVersion, latestRelease.version)
  if (result === null) return 'unknown'
  const [installed, latest] = [installedVersion, latestRelease.version].map(buildRank)
  if (result === 0 && installed !== null && latest !== null && installed !== latest) result = installed > latest ? 1 : -1
  if (result < 0) return 'update-available'
  if (result > 0) return 'ahead'
  return 'up-to-date'
}

export const readCachedRelease = (storage = globalThis.localStorage) => {
  try {
    const raw = storage?.getItem(RELEASE_CACHE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    const release = toRelease({ tag_name: data?.tag, html_url: data?.url, published_at: data?.publishedAt })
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

/** Fetches the release GitHub marks "Latest" in one request. Throws ReleaseLookupError with a `kind`. */
export const fetchLatestRelease = async ({ fetchImpl = globalThis.fetch, timeoutMs = 8000, online = globalThis.navigator?.onLine ?? true } = {}) => {
  if (online === false) throw new ReleaseLookupError('offline', 'You are offline.')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let response
    try {
      response = await fetchImpl(RELEASES_LATEST_URL, {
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
    let payload
    try {
      payload = await response.json()
    } catch {
      throw new ReleaseLookupError('invalid', 'GitHub returned an unexpected response.')
    }
    const release = toRelease(payload)
    if (!release) throw new ReleaseLookupError('invalid', 'The latest release has an unexpected format.')
    return release
  } finally {
    clearTimeout(timer)
  }
}
