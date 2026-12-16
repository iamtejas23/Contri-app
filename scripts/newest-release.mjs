#!/usr/bin/env node
// Reads release tags from standard input, one per line, and prints the newest.
//
//   ... | node scripts/newest-release.mjs            CI builds and official releases
//   ... | node scripts/newest-release.mjs --stable   official releases only
//
// "Latest" on GitHub may be a CI build, so it does not answer "what is the official
// version", and publishing order does not answer "what is newest".
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { versionCodeFor } from './android-tools.mjs'

/** CI builds of a version come before that version's official release. Other tags have no rank. */
const rank = (tag) => {
  const [, stable, next, run] = /^(?:v(\d+\.\d+\.\d+)|ci-(\d+\.\d+\.\d+)-([1-9]\d*))$/.exec(tag) || []
  if (!stable && !next) return null
  try { return [versionCodeFor(stable || next), stable ? Infinity : Number(run)] } catch { return null }
}

export const newestRelease = (tags, { stable = false } = {}) => tags
  .map((tag) => ({ tag, rank: rank(tag) }))
  .filter((entry) => entry.rank && (!stable || entry.rank[1] === Infinity))
  .sort((a, b) => b.rank[0] - a.rank[0] || (a.rank[1] === b.rank[1] ? 0 : b.rank[1] - a.rank[1]))[0]?.tag

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const newest = newestRelease(readFileSync(0, 'utf8').split('\n').map((line) => line.trim()), { stable: process.argv[2] === '--stable' })
  if (!newest) {
    console.error('REFUSED: there is no published release to compare with.')
    process.exit(1)
  }
  console.log(newest)
}
