#!/usr/bin/env node
// Decides how the CI workflow publishes a debug APK as a GitHub pre-release.
//
// Tag format: v<CI versionName>, e.g. v1.3.3-ci.3. The run number makes it unique
// per workflow run; re-runs of the same run reuse the same tag.
//
// Duplicate protection: a release is only ever created when no release with the tag
// exists, and only ever updated when the existing one is a CI pre-release for the
// same commit. Anything else (a stable release, a non-CI tag, a tag on another
// commit, several releases sharing the tag) stops the job without touching GitHub.
//
// This script only reads JSON from the environment and prints a decision; the
// workflow performs the gh calls.

import { appendFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const CI_VERSION_NAME = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})-ci\.[1-9]\d*$/
const FULL_SHA = /^[0-9a-f]{40}$/

export class ReleaseError extends Error {}

export const isCiReleaseTag = (tag) => typeof tag === 'string' && tag.startsWith('v') && CI_VERSION_NAME.test(tag.slice(1))

/** "1.3.3-ci.3" -> "v1.3.3-ci.3". Rejects anything that is not a CI version name. */
export const ciReleaseTag = (versionName) => {
  const name = String(versionName ?? '').trim()
  if (!CI_VERSION_NAME.test(name)) throw new ReleaseError(`"${name}" is not a CI version name (expected X.Y.Z-ci.N).`)
  return `v${name}`
}

/**
 * @param {object} input
 * @param {string} input.tag            CI release tag (vX.Y.Z-ci.N)
 * @param {string} input.sha            full commit SHA being released
 * @param {Array<object>} input.matches every release (drafts included) whose tag_name equals tag
 * @param {string|null} [input.tagCommit] commit the tag already points to, or null if the tag does not exist
 * @returns {{ action: 'create' | 'update', releaseId: number | null, wasDraft: boolean }}
 */
export const planCiRelease = ({ tag, sha, matches = [], tagCommit = null }) => {
  if (!isCiReleaseTag(tag)) throw new ReleaseError(`Refusing to publish: "${tag}" is not a CI release tag.`)
  if (!FULL_SHA.test(String(sha ?? ''))) throw new ReleaseError(`Refusing to publish: "${sha}" is not a full commit SHA.`)
  if (!Array.isArray(matches)) throw new ReleaseError('Release lookup returned invalid data.')
  if (tagCommit && tagCommit !== sha) {
    throw new ReleaseError(`Tag ${tag} already points to ${tagCommit.slice(0, 12)}, not ${sha.slice(0, 12)}. Leaving it untouched.`)
  }
  if (matches.length > 1) {
    throw new ReleaseError(`${matches.length} releases already use tag ${tag}. Clean them up manually; nothing was changed.`)
  }
  if (matches.length === 0) return { action: 'create', releaseId: null, wasDraft: false }

  const [existing] = matches
  if (existing.tag_name !== tag) throw new ReleaseError('Release lookup returned a release for a different tag.')
  if (existing.prerelease !== true) {
    throw new ReleaseError(`Release ${tag} exists and is not a pre-release. CI never modifies stable releases.`)
  }
  const target = String(existing.target_commitish ?? '')
  if (FULL_SHA.test(target) && target !== sha) {
    throw new ReleaseError(`Release ${tag} targets ${target.slice(0, 12)}, not ${sha.slice(0, 12)}. Leaving it untouched.`)
  }
  return { action: 'update', releaseId: Number(existing.id) || null, wasDraft: existing.draft === true }
}

export const renderReleaseNotes = ({ versionName, versionCode, sha, buildDate, apkFile, sha256, runUrl, stableTag }) => [
  `Automated **debug / testing** build from \`main\`. This is a pre-release; the latest stable release${stableTag ? ` (${stableTag})` : ''} is unchanged.`,
  '',
  '| | |',
  '|---|---|',
  `| Version | ${versionName} |`,
  `| versionCode | ${versionCode} |`,
  `| Commit | \`${sha}\` |`,
  `| Build date | ${buildDate} |`,
  `| APK | \`${apkFile}\` |`,
  `| SHA-256 | \`${sha256}\` |`,
  runUrl ? `| Workflow run | ${runUrl} |` : null,
  '',
  '### Install',
  `1. Download \`${apkFile}\` and \`${apkFile}.sha256\` below.`,
  `2. Optional: check the file with \`sha256sum -c ${apkFile}.sha256\`.`,
  '3. Open the APK on your Android phone and allow installs from this source when asked.',
  '',
  '> **Uninstall the official Contri app first.** CI builds are signed with GitHub\'s debug key, not the release key, so Android will not install one over the other. Guest data on this device is lost when you uninstall; Google accounts keep their trips.',
  '',
  'Debug builds are for testing only. Use the latest stable release for everyday use.',
].filter((line) => line !== null).join('\n')

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  try {
    const env = process.env
    const tag = ciReleaseTag(env.VERSION_NAME)
    const plan = planCiRelease({
      tag,
      sha: env.COMMIT_SHA,
      matches: JSON.parse(env.MATCHING_RELEASES || '[]'),
      tagCommit: (env.TAG_COMMIT || '').trim() || null,
    })
    if (env.NOTES_FILE) {
      writeFileSync(env.NOTES_FILE, `${renderReleaseNotes({
        versionName: env.VERSION_NAME,
        versionCode: env.VERSION_CODE,
        sha: env.COMMIT_SHA,
        buildDate: env.BUILD_DATE || new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
        apkFile: env.APK_FILE,
        sha256: env.APK_SHA256,
        runUrl: env.RUN_URL,
        stableTag: env.STABLE_TAG,
      })}\n`)
    }
    const lines = [`tag=${tag}`, `action=${plan.action}`, `was_draft=${plan.wasDraft}`]
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
    console.log(lines.join('\n'))
  } catch (error) {
    const message = error instanceof ReleaseError ? error.message : `Unexpected error: ${error.message}`
    console.error(process.env.GITHUB_ACTIONS ? `::error::${message}` : message)
    process.exit(1)
  }
}
