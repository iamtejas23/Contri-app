#!/usr/bin/env node
// Decides the version a GitHub Actions build carries, and prints it as step outputs.
//
//   node scripts/ci-version.mjs --latest v1.5.1 --tag v1.5.2   the release: exactly 1.5.2
//   node scripts/ci-version.mjs --latest v1.5.1 --newest ci-1.5.2-41 --run 42
//                                                              a test build: 1.5.3-ci.42, tagged ci-1.5.3-42
import process from 'node:process'
import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readRepoFile, versionCodeFor } from './android-tools.mjs'

const fromTag = (tag) => {
  if (!/^v/.test(tag || '')) throw new Error(`"${tag}" is not a vX.Y.Z tag.`)
  versionCodeFor(tag.slice(1))
  return tag.slice(1)
}

/**
 * Every test build gets a new version: one patch above the newest published build or
 * release, or the version in package.json when that is higher. The next official release
 * needs at least the version of the newest build. Android accepts an equal versionCode,
 * so that release installs over the test build.
 */
export const planVersion = ({ repoVersion, latestTag, newestTag = latestTag, tag = '', run = '' }) => {
  const latest = fromTag(latestTag)
  const isNewer = versionCodeFor(repoVersion) > versionCodeFor(latest)
  if (tag) {
    if (fromTag(tag) !== repoVersion) throw new Error(`Tag ${tag} does not match version ${repoVersion} in package.json.`)
    if (!isNewer) throw new Error(`${tag} is not above the latest release ${latestTag}, so phones would refuse the update.`)
    return { tag, version: repoVersion, name: repoVersion, code: versionCodeFor(repoVersion), file: `Contri-App-${tag}.apk`, sums: `contri-${tag}-sha256.txt` }
  }
  if (!/^[1-9]\d*$/.test(run)) throw new Error('A test build needs a run number.')
  const [, newest, newestRun] = /^(?:v|ci-)(\d+\.\d+\.\d+)(?:-([1-9]\d*))?$/.exec(newestTag || '') || []
  if (!newest) throw new Error(`"${newestTag}" is not the tag of a published build.`)
  if (newestRun === run) throw new Error(`Run ${run} is already published as ${newestTag}. Push again for a new version.`)
  const [major, minor, patch] = newest.split('.').map(Number)
  const version = versionCodeFor(repoVersion) > versionCodeFor(newest) ? repoVersion : `${major}.${minor}.${patch + 1}`
  const name = `${version}-ci.${run}`
  // Never starts with "v", so it can neither trigger the release workflow nor take a stable tag.
  return { tag: `ci-${version}-${run}`, version, name, code: versionCodeFor(version), file: `Contri-App-${name}.apk`, sums: `contri-${name}-sha256.txt` }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { latest: { type: 'string' }, newest: { type: 'string' }, tag: { type: 'string' }, run: { type: 'string' } } })
  try {
    const plan = planVersion({ repoVersion: JSON.parse(readRepoFile('package.json')).version, latestTag: values.latest, newestTag: values.newest, tag: values.tag, run: values.run })
    for (const [key, value] of Object.entries(plan)) console.log(`${key}=${value}`)
  } catch (error) {
    console.error(`REFUSED: ${error.message}`)
    process.exit(1)
  }
}
