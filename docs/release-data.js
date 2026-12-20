export const RELEASES_API_URL = 'https://api.github.com/repos/iamtejas23/Contri-app/releases'
export const LATEST_RELEASE_API_URL = `${RELEASES_API_URL}/latest`
export const RELEASES_PAGE_URL = 'https://github.com/iamtejas23/Contri-app/releases'
// Fetch a full page so the history list is not limited to the newest few.
export const RELEASE_HISTORY_API_URL = `${RELEASES_API_URL}?per_page=100`

export const isTrustedGitHubUrl = (value) => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:'
      && (url.hostname === 'github.com' || url.hostname === 'githubusercontent.com' || url.hostname.endsWith('.githubusercontent.com'))
  } catch {
    return false
  }
}

export const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
}

export const formatDate = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

// Stable releases use plain vX.Y.Z tags. CI builds (v1.3.4-ci.7) and testing tags
// (v1.3.0-debug) are excluded even if GitHub ever reports them as non-prerelease.
const STABLE_TAG = /^v?\d+\.\d+\.\d+$/

export const isStableTag = (tag) => typeof tag === 'string' && STABLE_TAG.test(tag.trim())

// Builds GitHub Actions publishes from main: tag ci-1.5.2-23, APK Contri-App-1.5.2-ci.23.apk.
const CI_TAG = /^ci-(\d+\.\d+\.\d+)-([1-9]\d*)$/

export const isCiTag = (tag) => typeof tag === 'string' && CI_TAG.test(tag.trim())

/** A normal (not draft, not pre-release) Contri release: an official vX.Y.Z or a CI build from main. */
export const isPublishedRelease = (release) => Boolean(
  release && typeof release === 'object' && !release.draft && !release.prerelease
  && (isStableTag(release.tag_name) || isCiTag(release.tag_name)),
)

/** The version people see: v1.5.1 for an official tag, v1.5.2 for a CI build of 1.5.2, as on GitHub. */
export const releaseVersion = (release) => {
  const tag = String(release?.tag_name ?? '').trim()
  const ci = CI_TAG.exec(tag)
  if (ci) return `v${ci[1]}`
  return tag.startsWith('v') ? tag : `v${tag}`
}

/** The label in the asset names: v1.5.1, or 1.5.2-ci.23 for tag ci-1.5.2-23. */
const assetLabel = (tag) => {
  const ci = CI_TAG.exec(tag)
  return ci ? `${ci[1]}-ci.${ci[2]}` : tag
}

export const isStableRelease = (release) => Boolean(
  release && typeof release === 'object' && !release.draft && !release.prerelease && isStableTag(release.tag_name),
)

export const latestStableRelease = (releases) => (
  Array.isArray(releases)
    ? releases.filter(isStableRelease).sort((a, b) => new Date(b.published_at || b.created_at || 0) - new Date(a.published_at || a.created_at || 0))[0] || null
    : null
)

export const validateLatestRelease = (release) => {
  if (!isPublishedRelease(release)
    || typeof release.tag_name !== 'string'
    || !release.tag_name.trim()
    || !Array.isArray(release.assets)
    || !Number.isFinite(new Date(release.published_at).getTime())) {
    throw new Error('GitHub returned invalid release metadata.')
  }
  return release
}

export const selectApkAsset = (release) => {
  if (!Array.isArray(release?.assets)) return null
  const candidates = release.assets.filter((asset) => (
    typeof asset?.name === 'string'
    && asset.name.toLowerCase().endsWith('.apk')
    && Number.isFinite(asset.size)
    && asset.size > 0
    && isTrustedGitHubUrl(asset.browser_download_url)
  ))
  if (!candidates.length) return null

  const tag = assetLabel(release.tag_name).toLowerCase()
  return candidates.find((asset) => asset.name.toLowerCase() === `contri-app-${tag}.apk`)
    || candidates.find((asset) => /(?:universal|release)/i.test(asset.name) && !/debug/i.test(asset.name))
    || candidates.find((asset) => asset.name.toLowerCase().includes(tag) && !/debug/i.test(asset.name))
    || candidates.find((asset) => !/debug/i.test(asset.name) && candidates.length === 1)
    || (candidates.length === 1 ? candidates[0] : null)
}

export const selectChecksumAsset = (release, apk) => {
  if (!Array.isArray(release?.assets) || !apk) return null
  const candidates = release.assets.filter((asset) => (
    typeof asset?.name === 'string'
    && /(?:sha-?256|checksum)/i.test(asset.name)
    && isTrustedGitHubUrl(asset.browser_download_url)
  ))
  const tag = assetLabel(release.tag_name).toLowerCase()
  return candidates.find((asset) => asset.name.toLowerCase().includes(tag))
    || candidates.find((asset) => asset.name.toLowerCase().includes(apk.name.toLowerCase()))
    || candidates[0]
    || null
}

export const checksumFromDigest = (digest) => (
  typeof digest === 'string' && /^sha256:[a-f\d]{64}$/i.test(digest)
    ? digest.slice('sha256:'.length).toLowerCase()
    : ''
)

export const checksumFromSidecar = (content, apkName = '') => {
  if (typeof content !== 'string') return ''
  const lines = content.split(/\r?\n/).filter(Boolean)
  const apkLine = lines.find((line) => apkName && line.toLowerCase().includes(apkName.toLowerCase()))
  const hash = (apkLine || lines[0] || '').match(/\b[a-f\d]{64}\b/i)?.[0]
  return hash?.toLowerCase() || ''
}

export const fetchJson = async (url, fetchImpl = fetch) => {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/vnd.github+json' },
  })
  if (!response.ok) {
    const error = new Error(`GitHub release request failed (${response.status}).`)
    error.status = response.status
    throw error
  }
  return response.json()
}

/** The release GitHub marks "Latest", the same one the repository page shows. */
export const fetchLatestRelease = async (fetchImpl = fetch) => (
  validateLatestRelease(await fetchJson(LATEST_RELEASE_API_URL, fetchImpl))
)

/**
 * The newest official vX.Y.Z release. GitHub's "Latest" can be a CI build from main, so when it is,
 * look through the release list for the newest plain vX.Y.Z tag.
 */
export const fetchLatestStable = async (fetchImpl = fetch) => {
  const latest = await fetchJson(LATEST_RELEASE_API_URL, fetchImpl)
  if (isStableRelease(latest)) return latest
  for (let page = 1; page <= 10; page += 1) {
    const releases = await fetchJson(`${RELEASE_HISTORY_API_URL}&page=${page}`, fetchImpl)
    const stable = latestStableRelease(releases)
    if (stable) return stable
    if (!Array.isArray(releases) || releases.length < 100) break
  }
  throw new Error('GitHub lists no stable release.')
}

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|https:\/\/[^\s)]+)/g

/** Splits a line into plain, bold, code and link segments (no HTML is ever produced). */
export const inlineSegments = (text) => String(text ?? '')
  .split(INLINE)
  .filter(Boolean)
  .map((part) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return { type: 'bold', text: part.slice(2, -2) }
    if (/^`[^`]+`$/.test(part)) return { type: 'code', text: part.slice(1, -1) }
    if (/^https:\/\//.test(part)) return isTrustedGitHubUrl(part) ? { type: 'link', text: part, href: part } : { type: 'text', text: part }
    return { type: 'text', text: part }
  })

/**
 * Turns GitHub release-note Markdown into simple blocks for safe DOM rendering.
 * Headings, bullet lists, quotes and paragraphs are kept; tables are dropped because
 * version, size and checksum are already shown in the download panel.
 */
export const parseReleaseNotes = (markdown) => {
  const blocks = []
  let list = null
  for (const raw of String(markdown ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('|')) { list = null; continue }
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    const bullet = /^[-*]\s+(.*)$/.exec(line)
    if (heading) { list = null; blocks.push({ type: 'heading', text: heading[1] }); continue }
    if (bullet) {
      if (!list) { list = { type: 'list', items: [] }; blocks.push(list) }
      list.items.push(bullet[1])
      continue
    }
    list = null
    blocks.push({ type: 'paragraph', text: line.replace(/^>\s*/, '') })
  }
  return blocks
}
