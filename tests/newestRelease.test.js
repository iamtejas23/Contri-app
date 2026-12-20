// scripts/newest-release.mjs run as the workflows run it: a process with tags piped in.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import process from 'node:process'
import { test } from 'node:test'

import { ROOT } from '../scripts/android-tools.mjs'

const SCRIPT = 'scripts/newest-release.mjs'
const result = ({ status, stdout, stderr }) => ({ status, out: stdout, err: stderr })
const run = (input, ...args) => result(spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, input, encoding: 'utf8' }))

const TAGS = 'ci-1.5.2-9\nv1.5.1\nci-1.5.2-20\nv1.5.0\n'

test('piped tags: the newest build, or the newest official release with --stable', () => {
  assert.deepEqual(run(TAGS), { status: 0, out: 'ci-1.5.2-20\n', err: '' })
  assert.deepEqual(run(TAGS, '--stable'), { status: 0, out: 'v1.5.1\n', err: '' })
  // An official release is newer than the CI builds that led up to it.
  assert.equal(run(`${TAGS}v1.5.2\n`).out, 'v1.5.2\n')
  assert.equal(run(`${TAGS}v1.5.2\nci-1.5.3-21\n`).out, 'ci-1.5.3-21\n')
})

test('spaces, blank lines, Windows line ends and a missing last newline do not matter', () => {
  const messy = '\n  v1.5.1  \r\n\r\n\tci-1.5.2-20\r\n   \nv1.5.0'
  assert.equal(run(messy).out, 'ci-1.5.2-20\n')
  assert.equal(run(messy, '--stable').out, 'v1.5.1\n')
})

test('unknown tags are ignored', () => {
  const unknown = 'latest\nv1.4.4-ci.13\nv1.9\nci-9.9.9-0\nv1.1000.0\n९.९.९\n'
  assert.equal(run(unknown + TAGS).out, 'ci-1.5.2-20\n')
  assert.equal(run(unknown + TAGS, '--stable').out, 'v1.5.1\n')
})

test('it fails and prints no tag when there is nothing to choose', () => {
  for (const [input, ...args] of [[''], ['', '--stable'], ['\n \n'], ['latest\nv1.4.4-ci.13\n'], ['ci-1.5.2-20\n', '--stable']]) {
    const { status, out, err } = run(input, ...args)
    assert.deepEqual([status, out], [1, ''], JSON.stringify([input, ...args]))
    assert.match(err, /^REFUSED: there is no published release/)
  }
})

test('a list larger than the pipe buffer is read to the end', () => {
  const many = Array.from({ length: 20000 }, (_, index) => `ci-1.5.2-${index + 1}`).join('\n')
  assert.equal(run(`v1.5.1\n${many}\n`).out, 'ci-1.5.2-20000\n')
})

test('a non-blocking pipe with data that arrives late is read, as on GitHub Actions', () => {
  // The first process makes the shared pipe non-blocking. It is killed, because Node
  // would restore the pipe on a normal exit. The tags arrive only after the script waits.
  const pipeline = `{ sleep 1; printf 'v1.5.1\\n'; sleep 0.2; printf 'ci-1.5.2-20\\n'; } | {
    "$NODE" -e "process.stdin; process.kill(process.pid, 'SIGKILL')"
    "$NODE" ${SCRIPT} "$@"
  }`
  for (const [args, expected] of [[[], 'ci-1.5.2-20\n'], [['--stable'], 'v1.5.1\n']]) {
    const { status, out, err } = result(spawnSync('bash', ['-c', pipeline, 'bash', ...args], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, NODE: process.execPath },
    }))
    assert.deepEqual([status, out], [0, expected], err)
  }
})
