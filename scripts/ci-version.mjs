#!/usr/bin/env node
// Decides the version a GitHub Actions build carries, and prints it as step outputs.
//
//   node scripts/ci-version.mjs --latest v1.5.1 --tag v1.5.2   the release: exactly 1.5.2
//   node scripts/ci-version.mjs --latest v1.5.1 --run 42       a test build: 1.5.2-ci.42, tagged ci-1.5.2-42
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
 * A test build uses the versionCode of the next official version: above what people
 * have installed, and never above the release that follows it. Android accepts an
 * equal versionCode, so that release installs over the test build.
 */
export const planVersion = ({ repoVersion, latestTag, tag = '', run = '' }) => {
  const latest = fromTag(latestTag)
  const isNewer = versionCodeFor(repoVersion) > versionCodeFor(latest)
  if (tag) {
    if (fromTag(tag) !== repoVersion) throw new Error(`Tag ${tag} does not match version ${repoVersion} in package.json.`)
    if (!isNewer) throw new Error(`${tag} is not above the latest release ${latestTag}, so phones would refuse the update.`)
    return { tag, version: repoVersion, name: repoVersion, code: versionCodeFor(repoVersion), file: `Contri-App-${tag}.apk`, sums: `contri-${tag}-sha256.txt` }
  }
  if (!/^[1-9]\d*$/.test(run)) throw new Error('A test build needs a run number.')
  const [major, minor, patch] = latest.split('.').map(Number)
  const version = isNewer ? repoVersion : `${major}.${minor}.${patch + 1}`
  const name = `${version}-ci.${run}`
  // Never starts with "v", so it can neither trigger the release workflow nor take a stable tag.
  return { tag: `ci-${version}-${run}`, version, name, code: versionCodeFor(version), file: `Contri-App-${name}.apk`, sums: `contri-${name}-sha256.txt` }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { latest: { type: 'string' }, tag: { type: 'string' }, run: { type: 'string' } } })
  try {
    const plan = planVersion({ repoVersion: JSON.parse(readRepoFile('package.json')).version, latestTag: values.latest, tag: values.tag, run: values.run })
    for (const [key, value] of Object.entries(plan)) console.log(`${key}=${value}`)
  } catch (error) {
    console.error(`REFUSED: ${error.message}`)
    process.exit(1)
  }
}
