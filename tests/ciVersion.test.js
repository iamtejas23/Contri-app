import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import test from 'node:test'

import {
  ANDROID_MAX_VERSION_CODE,
  CI_CODE_BASE,
  MAX_RUN_NUMBER,
  computeCiVersion,
  parseStableVersion,
} from '../scripts/ci-version.mjs'

const officialCode = (version) => {
  const { major, minor, patch } = parseStableVersion(version)
  return major * 1_000_000 + minor * 1_000 + patch + 1 // scripts/release-android.sh
}

test('derives the next patch from the latest stable tag with a -ci suffix', () => {
  const result = computeCiVersion({ latestTag: 'v1.3.1', runNumber: 42 })
  assert.equal(result.name, '1.3.2-ci.42')
  assert.equal(result.baseName, '1.3.2')
  assert.equal(result.code, CI_CODE_BASE + 421)
  assert.equal(result.codeSource, 'automatic')
})

test('accepts tags with or without the v prefix and starts at 0.0.1 with no release', () => {
  assert.equal(computeCiVersion({ latestTag: '2.0.9', runNumber: 1 }).name, '2.0.10-ci.1')
  assert.equal(computeCiVersion({ latestTag: '', runNumber: 3 }).name, '0.0.1-ci.3')
})

test('rejects pre-release or malformed stable tags', () => {
  for (const tag of ['v1.3.0-debug', 'v1.3', 'latest', 'v01.2.3', 'v1.2.3.4']) {
    assert.throws(() => computeCiVersion({ latestTag: tag, runNumber: 1 }), /not a vX\.Y\.Z/, tag)
  }
})

test('manual base_version override replaces the automatic patch bump', () => {
  const result = computeCiVersion({ latestTag: 'v1.3.1', runNumber: 7, baseVersion: '1.4.0' })
  assert.equal(result.name, '1.4.0-ci.7')
  assert.equal(result.baseSource, 'override')
  assert.equal(result.code, CI_CODE_BASE + 71)
})

test('manual version_code override is used as-is when below the CI range', () => {
  const result = computeCiVersion({ latestTag: 'v1.3.1', runNumber: 7, versionCode: '1004001' })
  assert.equal(result.code, 1004001)
  assert.equal(result.codeSource, 'override')
  assert.equal(result.name, '1.3.2-ci.7')
})

test('rejects invalid overrides', () => {
  const cases = [
    [{ baseVersion: '1.4' }, /base_version/],
    [{ baseVersion: 'v1.4.0-beta' }, /base_version/],
    [{ baseVersion: '1.1000.0' }, /base_version/],
    [{ versionCode: '0' }, /positive integer/],
    [{ versionCode: '-5' }, /positive integer/],
    [{ versionCode: '12abc' }, /positive integer/],
    [{ versionCode: '1.5' }, /positive integer/],
    [{ versionCode: String(CI_CODE_BASE) }, /automatic CI range/],
    [{ versionCode: String(CI_CODE_BASE + 421) }, /automatic CI range/],
  ]
  for (const [input, pattern] of cases) {
    assert.throws(() => computeCiVersion({ latestTag: 'v1.3.1', runNumber: 42, ...input }), pattern, JSON.stringify(input))
  }
})

test('rejects invalid run metadata', () => {
  assert.throws(() => computeCiVersion({ latestTag: 'v1.3.1' }), /Run number/)
  assert.throws(() => computeCiVersion({ latestTag: 'v1.3.1', runNumber: 'abc' }), /Run number/)
  assert.throws(() => computeCiVersion({ latestTag: 'v1.3.1', runNumber: 1, runAttempt: 10 }), /Run attempt/)
  assert.throws(() => computeCiVersion({ latestTag: 'v1.3.1', runNumber: MAX_RUN_NUMBER + 1 }), /exceeds/)
  assert.throws(() => computeCiVersion({ latestTag: 'v1.3.999', runNumber: 1 }), /past 999/)
})

test('concurrent runs and re-runs never share a versionCode', () => {
  const codes = new Set()
  for (let run = 1; run <= 300; run += 1) {
    for (let attempt = 1; attempt <= 9; attempt += 1) {
      const { code } = computeCiVersion({ latestTag: 'v1.3.1', runNumber: run, runAttempt: attempt })
      assert.ok(!codes.has(code), `duplicate code ${code} for run ${run} attempt ${attempt}`)
      codes.add(code)
    }
  }
})

test('versionCode increases monotonically with run number and attempt, even when the base version changes', () => {
  let previous = 0
  const sequence = [
    { latestTag: 'v1.3.1', runNumber: 10, runAttempt: 1 },
    { latestTag: 'v1.3.1', runNumber: 10, runAttempt: 2 },
    { latestTag: 'v1.3.1', runNumber: 11, runAttempt: 1 },
    { latestTag: 'v1.4.0', runNumber: 12, runAttempt: 1 },
    { latestTag: 'v1.3.1', runNumber: 13, runAttempt: 1, baseVersion: '1.3.5' },
  ]
  for (const input of sequence) {
    const { code } = computeCiVersion(input)
    assert.ok(code > previous, `${code} should be greater than ${previous}`)
    previous = code
  }
})

test('CI codes stay above every official release code and within the Android limit', () => {
  assert.ok(computeCiVersion({ latestTag: 'v1.3.1', runNumber: 1 }).code > officialCode('999.999.999'))
  const highest = computeCiVersion({ latestTag: 'v1.3.1', runNumber: MAX_RUN_NUMBER, runAttempt: 9 }).code
  assert.ok(highest <= ANDROID_MAX_VERSION_CODE)
})

test('CLI writes GitHub outputs and fails cleanly on invalid input', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-version-'))
  const output = join(dir, 'out.txt')
  const ok = spawnSync(process.execPath, ['scripts/ci-version.mjs'], {
    env: { ...process.env, LATEST_STABLE_TAG: 'v1.3.1', GITHUB_RUN_NUMBER: '5', GITHUB_RUN_ATTEMPT: '2', GITHUB_OUTPUT: output, INPUT_BASE_VERSION: '', INPUT_VERSION_CODE: '' },
    encoding: 'utf8',
  })
  assert.equal(ok.status, 0, ok.stderr)
  const written = readFileSync(output, 'utf8')
  assert.match(written, /^name=1\.3\.2-ci\.5$/m)
  assert.match(written, new RegExp(`^code=${CI_CODE_BASE + 52}$`, 'm'))

  const bad = spawnSync(process.execPath, ['scripts/ci-version.mjs'], {
    env: { ...process.env, LATEST_STABLE_TAG: 'v1.3.1', GITHUB_RUN_NUMBER: '5', INPUT_VERSION_CODE: 'nope', GITHUB_OUTPUT: '' },
    encoding: 'utf8',
  })
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /version_code must be a positive integer/)
})
