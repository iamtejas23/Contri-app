import assert from 'node:assert/strict'
import { test } from 'node:test'

import { validateExpenseForWrite } from '../src/lib/financialValidation.js'
import { safeExternalUrl } from '../src/lib/safeUrl.js'
import { MAX_EXACT_SPLIT_ENTRIES, MAX_SPLIT_ENTRIES } from '../src/lib/splitLimits.js'
import { validateSplitConfig } from '../src/lib/splits.js'
import { isValidUrl } from '../src/lib/utils.js'

test('safeExternalUrl only returns plain http(s) links', () => {
  assert.equal(safeExternalUrl('https://drive.example.test/r/1?x=1#y'), 'https://drive.example.test/r/1?x=1#y')
  assert.equal(safeExternalUrl('HTTP://Example.test/a'), 'http://example.test/a')
  for (const value of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//evil.example.test',
    'https://',
    'https://ok.example.test/a b',
    `https://example.test/${'a'.repeat(2048)}`,
    '',
    null,
    undefined,
    { href: 'https://example.test' },
  ]) {
    assert.equal(safeExternalUrl(value), null, String(value))
  }
})

test('isValidUrl allows an empty receipt link and rejects script links', () => {
  assert.equal(isValidUrl(''), true)
  assert.equal(isValidUrl('   '), true)
  assert.equal(isValidUrl(' https://receipts.example.test/1 '), true)
  assert.equal(isValidUrl('javascript:alert(1)'), false)
  assert.equal(isValidUrl('https://bad example.test'), false)
})

const ids = (count) => Array.from({ length: count }, (_, index) => `m${index}`)

test('split validation enforces the same entry caps as Firestore rules', () => {
  assert.equal(validateSplitConfig({ amount: '100', splitMode: 'equal', selectedMemberIds: ids(MAX_SPLIT_ENTRIES) }).valid, true)
  assert.equal(validateSplitConfig({ amount: '100', splitMode: 'equal', selectedMemberIds: ids(MAX_SPLIT_ENTRIES + 1) }).valid, false)

  const exact = (count) => validateSplitConfig({
    amount: String(count),
    splitMode: 'exact',
    selectedMemberIds: ids(count),
    splitValues: Object.fromEntries(ids(count).map((uid) => [uid, '1'])),
  })
  assert.equal(exact(MAX_EXACT_SPLIT_ENTRIES).valid, true)
  assert.match(exact(MAX_EXACT_SPLIT_ENTRIES + 1).message, /at most/)
})

test('expense write validation rejects oversized text and unsafe receipt links', () => {
  const values = {
    title: 'Dinner', amount: '10', paidBy: 'm0', splitMode: 'equal', note: '', receiptURL: '',
    splitAmong: [{ uid: 'm0', value: 1 }],
  }
  assert.equal(validateExpenseForWrite({ values }).valid, true)
  assert.equal(validateExpenseForWrite({ values: { ...values, title: 'x'.repeat(501) } }).valid, false)
  assert.equal(validateExpenseForWrite({ values: { ...values, note: 'x'.repeat(5001) } }).valid, false)
  assert.equal(validateExpenseForWrite({ values: { ...values, receiptURL: 'javascript:alert(1)' } }).valid, false)
  assert.equal(validateExpenseForWrite({ values: { ...values, receiptURL: 'https://ok.example.test' } }).valid, true)
})
