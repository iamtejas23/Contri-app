import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import 'regenerator-runtime/runtime.js'
import fontkit from '@pdf-lib/fontkit'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'

import { buildDashboardMetrics, buildMembersMap } from '../src/lib/balances.js'
import { buildTripReportPdf } from '../src/lib/pdf/tripReport.js'
import { reportFileName } from '../src/lib/pdf/reportFileName.js'
import { createTextEngine } from '../src/lib/pdf/text.js'

const FONT_DIR = new URL('../src/assets/fonts/pdf/', import.meta.url)
const fontBytes = {
  latinRegular: readFileSync(new URL('NotoSans-Regular-latin.ttf', FONT_DIR)),
  latinSemibold: readFileSync(new URL('NotoSans-SemiBold-latin.ttf', FONT_DIR)),
  devaRegular: readFileSync(new URL('NotoSansDevanagari-Regular.ttf', FONT_DIR)),
  devaSemibold: readFileSync(new URL('NotoSansDevanagari-SemiBold.ttf', FONT_DIR)),
}
const latin = fontkit.create(fontBytes.latinRegular)
const deva = fontkit.create(fontBytes.devaRegular)
const has = (kind, codePoint) => (kind === 'deva' ? deva : latin).hasGlyphForCodePoint(codePoint)
const runsOnly = createTextEngine({ fonts: {}, has }).runs

const members = [
  { uid: 'u1', name: 'Tejas Mane' },
  { uid: 'u2', name: 'सुजीत माने' },
  { uid: 'u3', name: 'Ranjit Bobade' },
  { uid: 'u4', name: 'श्रीकांत क्षीरसागर' },
]
const trip = { id: 'trip-1', name: 'शिवनेरी मोहीम 🚩', currency: 'INR', startDate: '2026-11-14', endDate: '2026-11-16', members }
const titles = ['पाणी बिल सरबत', 'Diesel ⛽', 'हॉटेल बिल वडा', 'Dinner 🍽️ khed shivapur', 'श्रीक्षेत्र दर्शन प्रसाद', 'Toll Anewadi']
const makeExpenses = (count) => Array.from({ length: count }, (_, index) => ({
  id: `expense-${index}`,
  title: titles[index % titles.length],
  category: ['Food', 'Diesel', 'Hotel', 'Toll'][index % 4],
  amount: 100 + index * 7.5,
  paidBy: members[index % members.length].uid,
  date: `2026-11-${14 + (index % 3)}`,
  splitMode: 'equal',
  splitAmong: members.map(({ uid }) => ({ uid, value: 1 })),
  note: index % 11 === 0 ? 'किल्ल्यावर जाताना वाटेत घेतलेले, with a long English note that has to wrap inside the ledger column' : '',
}))
const settlements = [{ id: 'settle-1', from: 'u2', to: 'u1', amount: 500, method: 'upi', settledAt: '2026-11-17', note: 'गुगल पे' }]

const buildInput = (expenses) => {
  const metrics = buildDashboardMetrics({ trip, expenses, settlements, advances: [], currentUserId: 'u1' })
  return {
    trip, expenses, settlements, metrics,
    balances: metrics.balances,
    suggestions: metrics.suggestions,
    membersMap: buildMembersMap(members),
    fontBytes,
    generatedAt: new Date('2026-12-12T10:00:00Z'),
  }
}

test('text runs route Devanagari and Latin to the right fonts and drop emoji', () => {
  assert.deepEqual(runsOnly('शिवनेरी मोहीम 🚩'), [{ kind: 'deva', text: 'शिवनेरी मोहीम' }])
  assert.deepEqual(runsOnly('Dinner 🍽️ khed'), [{ kind: 'latin', text: 'Dinner khed' }])
  assert.deepEqual(runsOnly('Disel कुलरगाडी ₹1,500.00'), [
    { kind: 'latin', text: 'Disel ' },
    { kind: 'deva', text: 'कुलरगाडी ₹1,500.00' },
  ])
  // The eyelash-ra joiner survives inside Devanagari; stray joiners elsewhere are dropped.
  assert.equal(runsOnly('र्\u200dय')[0].text, 'र्\u200dय')
  assert.equal(runsOnly('a‍b')[0].text, 'ab')
})

test('every printable run shapes without missing glyphs', () => {
  const samples = ['शिवनेरी मोहीम', 'क्षत्रिय ज्ञान श्रीराम कार्यक्रम', 'हॉटेल बिल', 'स्त्री द्ध ट्ट र्य', 'Total ₹1,31,317.50 – 5 people', 'Café · “note” → ✓', '¥1,200 €10.50 £3.00 AED 1,500.00']
  samples.forEach((sample) => {
    runsOnly(sample).forEach((run) => {
      const font = run.kind === 'deva' ? deva : latin
      const glyphs = font.layout(run.text).glyphs
      assert.ok(glyphs.length, `no glyphs for "${run.text}"`)
      assert.ok(glyphs.every((glyph) => glyph.id !== 0), `missing glyph in "${run.text}"`)
    })
  })
})

test('Marathi text is shaped: conjuncts form and the i-matra moves before its consonant', () => {
  const ksha = deva.layout('क्ष')
  assert.equal(ksha.glyphs.length, 1, 'क्ष should form one conjunct glyph')
  const ki = deva.layout('कि')
  assert.ok(ki.glyphs[0].codePoints.includes(0x093f), 'ि must be drawn before क')
  const shri = deva.layout('श्री')
  assert.ok(shri.glyphs.length < [...'श्री'].length, 'श्री should use a ligature')
})

test('a long multi-page report keeps every row whole and inside the margins', async () => {
  const expenses = makeExpenses(160)
  const input = buildInput(expenses)
  const before = structuredClone({ expenses: input.expenses, metrics: input.metrics, settlements: input.settlements })
  const { bytes, layout } = await buildTripReportPdf(input)

  assert.deepEqual({ expenses: input.expenses, metrics: input.metrics, settlements: input.settlements }, before, 'inputs must not be mutated')
  assert.ok(layout.pages >= 4, `expected a multi-page report, got ${layout.pages}`)

  const doc = await PDFDocument.load(bytes)
  assert.equal(doc.getPageCount(), layout.pages)
  assert.equal(doc.getTitle(), 'शिवनेरी मोहीम · Expense report')

  layout.rows.forEach((row) => {
    assert.ok(row.top >= layout.contentTop - 0.01, `${row.table} row starts above the content area`)
    assert.ok(row.bottom <= layout.contentBottom + 0.01, `${row.table} row on page ${row.page} crosses the footer`)
    assert.ok(row.bottom > row.top)
  })

  const ledger = layout.rows.filter((row) => row.table === 'ledger')
  assert.equal(ledger.filter((row) => row.type === 'row').length, expenses.length, 'every expense is printed once')
  assert.equal(ledger.filter((row) => row.type === 'group').length, 3, 'one group per trip day')
  assert.equal(ledger.filter((row) => row.type === 'total').length, 1)
  const ledgerPages = new Set(ledger.map((row) => row.page))
  assert.ok(ledgerPages.size > 1, 'the ledger should span several pages')
  // Rows on the same page never overlap (nothing drawn on top of another row).
  ledgerPages.forEach((pageNumber) => {
    const rows = ledger.filter((row) => row.page === pageNumber).sort((a, b) => a.top - b.top)
    rows.slice(1).forEach((row, index) => assert.ok(row.top >= rows[index].bottom - 0.01))
  })
  // Each continuation page that starts mid-day repeats the day label.
  assert.ok(ledger.some((row) => row.type === 'group-continued'))

  const fontNames = []
  doc.context.enumerateIndirectObjects().forEach(([, object]) => {
    if (object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('FontDescriptor')) {
      assert.ok(object.get(PDFName.of('FontFile2')), 'fonts must be embedded')
      fontNames.push(object.get(PDFName.of('FontName')).asString())
    }
  })
  assert.ok(fontNames.some((name) => name.includes('NotoSansDevanagari')), 'Devanagari font embedded')
  assert.ok(fontNames.some((name) => /NotoSans-(Regular|SemiBold)/.test(name)), 'Latin font embedded')
})

test('an empty trip still produces a one-page report', async () => {
  const { bytes, layout } = await buildTripReportPdf({ ...buildInput([]), settlements: [] })
  assert.equal(layout.pages, 1)
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1)
})

test('report file names stay ASCII with a readable fallback', () => {
  assert.equal(reportFileName({ name: 'Goa Trip 2026!' }), 'goa-trip-2026-expense-report.pdf')
  assert.equal(reportFileName({ name: 'Café Crème' }), 'cafe-creme-expense-report.pdf')
  assert.equal(reportFileName({ name: 'शिवनेरी मोहीम' }), 'contri-trip-expense-report.pdf')
  assert.equal(reportFileName({}), 'contri-trip-expense-report.pdf')
})
