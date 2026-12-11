#!/usr/bin/env node
// Computes the Android versionName / versionCode for CI debug builds.
//
// versionName: <next patch of latest stable release>-ci.<run number>
//              e.g. latest release v1.3.1, run 42 -> 1.3.2-ci.42
// versionCode: CI_CODE_BASE + runNumber * 10 + runAttempt
//              GitHub assigns run numbers atomically per workflow, so concurrent
//              runs never share a code, and re-runs (attempt 2..9) get their own.
//              The range starts at 2,000,000,000, above every code the official
//              release script can produce (MAJOR*1e6 + MINOR*1e3 + PATCH + 1),
//              and stays under Android's 2,100,000,000 limit.
//
// Nothing here writes to the repository or to GitHub releases.

import { appendFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

export const ANDROID_MAX_VERSION_CODE = 2_100_000_000
export const CI_CODE_BASE = 2_000_000_000
export const MAX_RUN_ATTEMPT = 9
export const MAX_RUN_NUMBER = Math.floor((ANDROID_MAX_VERSION_CODE - CI_CODE_BASE - MAX_RUN_ATTEMPT) / 10)

const SEMVER = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/

export class VersionError extends Error {}

/** Parses "1.3.1" or "v1.3.1". Pre-release tags such as v1.3.0-debug are rejected. */
export const parseStableVersion = (value) => {
  const match = SEMVER.exec(String(value ?? '').trim().replace(/^v/, ''))
  if (!match) return null
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) }
}

export const nextPatch = ({ major, minor, patch }) => {
  if (patch >= 999) throw new VersionError(`Patch ${patch} cannot be incremented past 999; set base_version manually.`)
  return { major, minor, patch: patch + 1 }
}

const parsePositiveInt = (value, label) => {
  const text = String(value ?? '').trim()
  if (!/^[1-9]\d*$/.test(text)) throw new VersionError(`${label} must be a positive integer (got "${text}").`)
  return Number(text)
}

/**
 * @param {object} input
 * @param {string} [input.latestTag]       latest stable release tag (vX.Y.Z); blank = none yet
 * @param {string|number} input.runNumber  GITHUB_RUN_NUMBER
 * @param {string|number} [input.runAttempt] GITHUB_RUN_ATTEMPT (default 1)
 * @param {string} [input.baseVersion]     manual override for X.Y.Z (skips auto patch bump)
 * @param {string} [input.versionCode]     manual override for versionCode (must be below the CI range)
 */
export const computeCiVersion = ({ latestTag = '', runNumber, runAttempt = 1, baseVersion = '', versionCode = '' } = {}) => {
  const run = parsePositiveInt(runNumber, 'Run number')
  const attempt = parsePositiveInt(runAttempt, 'Run attempt')
  if (run > MAX_RUN_NUMBER) throw new VersionError(`Run number ${run} exceeds the CI versionCode range (max ${MAX_RUN_NUMBER}).`)
  if (attempt > MAX_RUN_ATTEMPT) throw new VersionError(`Run attempt ${attempt} exceeds ${MAX_RUN_ATTEMPT}; start a new run instead of re-running.`)

  let base
  let baseSource
  if (String(baseVersion ?? '').trim()) {
    base = parseStableVersion(baseVersion)
    if (!base) throw new VersionError(`base_version must look like 1.4.0 (got "${String(baseVersion).trim()}").`)
    baseSource = 'override'
  } else {
    const latest = String(latestTag ?? '').trim()
    const parsed = latest ? parseStableVersion(latest) : { major: 0, minor: 0, patch: 0 }
    if (!parsed) throw new VersionError(`Latest stable tag "${latest}" is not a vX.Y.Z version.`)
    base = nextPatch(parsed)
    baseSource = latest ? `next patch after ${latest}` : 'no stable release yet'
  }

  const baseName = `${base.major}.${base.minor}.${base.patch}`
  const name = `${baseName}-ci.${run}`

  let code
  let codeSource
  if (String(versionCode ?? '').trim()) {
    code = parsePositiveInt(versionCode, 'version_code')
    if (code >= CI_CODE_BASE) {
      throw new VersionError(`version_code ${code} is inside the automatic CI range (>= ${CI_CODE_BASE}); pick a lower value.`)
    }
    codeSource = 'override'
  } else {
    code = CI_CODE_BASE + run * 10 + attempt
    codeSource = 'automatic'
  }
  if (code > ANDROID_MAX_VERSION_CODE) throw new VersionError(`versionCode ${code} exceeds Android's limit.`)

  return { name, code, baseName, baseSource, codeSource }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  try {
    const result = computeCiVersion({
      latestTag: process.env.LATEST_STABLE_TAG,
      runNumber: process.env.GITHUB_RUN_NUMBER,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT || 1,
      baseVersion: process.env.INPUT_BASE_VERSION,
      versionCode: process.env.INPUT_VERSION_CODE,
    })
    const lines = [
      `name=${result.name}`,
      `code=${result.code}`,
      `base=${result.baseName}`,
      `base_source=${result.baseSource}`,
      `code_source=${result.codeSource}`,
    ]
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
    console.log(lines.join('\n'))
  } catch (error) {
    const message = error instanceof VersionError ? error.message : `Unexpected error: ${error.message}`
    console.error(process.env.GITHUB_ACTIONS ? `::error::${message}` : message)
    process.exit(1)
  }
}
