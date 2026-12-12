// Trip expense report: a print-ready A4 PDF built with pdf-lib.
//
// Presentation only. Every figure comes from the caller (buildDashboardMetrics,
// computeBalances, resolveSplitAmounts); this module formats and lays out.
// Layout guarantees: rows never split across pages, table headers repeat on
// each page, every page carries a running header (from page 2) and footer
// with "Page n of N", and nothing is drawn outside the margins.

import 'regenerator-runtime/runtime.js' // fontkit's Indic shaper expects it globally
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, rgb } from 'pdf-lib'

import { formatCurrency } from '../money.js'
import { formatDate, toDateValue } from '../date.js'
import { resolveSplitAmounts } from '../splits.js'
import { ticketRef } from '../ticket.js'
import { createTextEngine } from './text.js'

// ── Page geometry (points) ────────────────────────────────────────────
const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN = { left: 40, right: 40, top: 40, bottom: 54 }
const CONTENT_W = PAGE_W - MARGIN.left - MARGIN.right
const CONTENT_BOTTOM = PAGE_H - MARGIN.bottom

// ── Palette: the app's light theme, tuned for paper ──────────────────
const hex = (value) => rgb(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255)
const C = {
  ink: hex('#141A1A'),
  ink2: hex('#4C5654'),
  ink3: hex('#5E6A67'),
  line: hex('#DADDD8'),
  lineStrong: hex('#B9BFBB'),
  inset: hex('#F1F3F0'),
  brand: hex('#0B5563'),
  brandTint: hex('#E1EEF0'),
  credit: hex('#1B7342'),
  debit: hex('#B3261E'),
  white: hex('#FFFFFF'),
}

const SPLIT_LABELS = { equal: 'Equal', exact: 'Exact', percentage: 'Percent', shares: 'Shares' }
const MINUS = '−'

const dayCount = (start, end) => {
  const from = toDateValue(start)
  const to = toDateValue(end)
  if (!from || !to) return 0
  return Math.max(1, Math.round((to.setHours(0, 0, 0, 0) - from.setHours(0, 0, 0, 0)) / 86400000) + 1)
}

const expenseDateKey = (expense) => {
  if (expense.date) return String(expense.date).slice(0, 10)
  const value = toDateValue(expense.createdAt || expense.updatedAt)
  return value ? value.toISOString().slice(0, 10) : ''
}

/** Loads the four report fonts and checks they parse. */
const embedFonts = async (doc, fontBytes) => {
  doc.registerFontkit(fontkit)
  const embed = (bytes) => doc.embedFont(bytes, { subset: true })
  const [latinRegular, latinSemibold, devaRegular, devaSemibold] = await Promise.all([
    embed(fontBytes.latinRegular),
    embed(fontBytes.latinSemibold),
    embed(fontBytes.devaRegular),
    embed(fontBytes.devaSemibold),
  ])
  const coverage = {
    latin: fontkit.create(fontBytes.latinRegular),
    deva: fontkit.create(fontBytes.devaRegular),
  }
  return {
    fonts: { latin: { regular: latinRegular, semibold: latinSemibold }, deva: { regular: devaRegular, semibold: devaSemibold } },
    has: (kind, codePoint) => coverage[kind].hasGlyphForCodePoint(codePoint),
  }
}

/**
 * Builds the report. Returns { bytes, layout }; `layout` describes every
 * placed row (page, top, bottom) so tests can prove nothing is clipped or split.
 */
export const buildTripReportPdf = async ({
  trip,
  expenses = [],
  settlements = [],
  balances = [],
  suggestions = [],
  metrics = {},
  membersMap = {},
  fontBytes,
  generatedAt = new Date(),
}) => {
  const currency = trip?.currency || 'INR'
  const money = (value) => formatCurrency(value, currency)
  const nameOf = (uid, fallback) => membersMap[uid]?.name || fallback || 'Unknown member'
  const tripName = trip?.name || 'Trip'

  const doc = await PDFDocument.create()
  const { fonts, has } = await embedFonts(doc, fontBytes)
  const text = createTextEngine({ fonts, has })
  const printableTripName = text.clean(tripName) || 'Trip'

  doc.setTitle(`${printableTripName} · Expense report`)
  doc.setSubject('Trip expense report')
  doc.setAuthor('Contri')
  doc.setCreator('Contri')
  doc.setProducer('Contri')
  doc.setCreationDate(generatedAt)
  doc.setModificationDate(generatedAt)

  const layout = { rows: [], pages: 0, contentTop: MARGIN.top, contentBottom: CONTENT_BOTTOM }
  let page = null
  let y = 0 // distance from the top edge of the current page

  // ── Primitives (top-based coordinates) ─────────────────────────────
  const write = (value, { x, top, size, weight = 'regular', color = C.ink, align = 'left', width = 0 }) => {
    // Baseline sits ~0.78em below the top of the line box for Noto Sans.
    const baseline = PAGE_H - top - size * 0.98
    const w = align === 'left' ? 0 : text.width(value, size, weight)
    const startX = align === 'right' ? x + width - w : align === 'center' ? x + (width - w) / 2 : x
    text.draw(page, value, { x: startX, y: baseline, size, weight, color })
  }
  const rect = (x, top, width, height, color) => page.drawRectangle({ x, y: PAGE_H - top - height, width, height, color })
  const hline = (x1, x2, top, color = C.line, thickness = 0.6) =>
    page.drawLine({ start: { x: x1, y: PAGE_H - top }, end: { x: x2, y: PAGE_H - top }, thickness, color })

  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H])
    layout.pages += 1
    if (layout.pages === 1) {
      // A thin petrol band marks the first page.
      rect(0, 0, PAGE_W, 5, C.brand)
      y = MARGIN.top
      return
    }
    // Running header on continuation pages.
    const nameWidth = CONTENT_W - 130
    write(text.truncate(tripName, nameWidth, 9, 'semibold'), { x: MARGIN.left, top: MARGIN.top - 14, size: 9, weight: 'semibold' })
    write('Expense report', { x: MARGIN.left, top: MARGIN.top - 14, size: 8.5, color: C.ink3, align: 'right', width: CONTENT_W })
    hline(MARGIN.left, PAGE_W - MARGIN.right, MARGIN.top + 2)
    y = MARGIN.top + 16
  }

  /** Starts a new page when `height` would cross the bottom margin. */
  const ensure = (height) => {
    if (y + height > CONTENT_BOTTOM) {
      newPage()
      return true
    }
    return false
  }

  const sectionTitle = (title, caption = '', keepWith = 60) => {
    ensure(30 + keepWith)
    if (y > MARGIN.top + 20) y += 14
    write(title, { x: MARGIN.left, top: y, size: 12.5, weight: 'semibold' })
    if (caption) write(caption, { x: MARGIN.left, top: y + 2.5, size: 8.5, color: C.ink3, align: 'right', width: CONTENT_W })
    y += 24
  }

  // ── Table ─────────────────────────────────────────────────────────
  // columns: [{ label, width (fraction), align }]
  // rows: [{ type: 'row' | 'group' | 'total', cells: [{ text, sub, color, weight }] }]
  const PAD_X = 6
  const ROW_PAD_Y = 6
  const BODY = 9
  const SUB = 7.75
  const LINE = 1.32

  const columnBoxes = (columns) => {
    let x = MARGIN.left
    return columns.map((column) => {
      const width = column.width * CONTENT_W
      const box = { ...column, x, width, inner: width - PAD_X * 2 }
      x += width
      return box
    })
  }

  const measureRow = (boxes, row) => {
    if (row.type === 'group') return { height: 22, cells: [] } // matches GROUP_H
    const weight = row.type === 'total' ? 'semibold' : 'regular'
    const cells = boxes.map((box, index) => {
      const cell = row.cells[index] || {}
      const lines = text.wrap(cell.text ?? '', box.inner, BODY, { weight: cell.weight || weight, maxLines: 6 })
      const subLines = cell.sub ? text.wrap(cell.sub, box.inner, SUB, { maxLines: 4 }) : []
      const height = lines.length * BODY * LINE + (subLines.length ? 2 + subLines.length * SUB * LINE : 0)
      return { lines, subLines, height, weight: cell.weight || weight, color: cell.color, subColor: cell.subColor }
    })
    return { height: Math.max(...cells.map((cell) => cell.height)) + ROW_PAD_Y * 2, cells }
  }

  const drawHeader = (boxes) => {
    rect(MARGIN.left, y, CONTENT_W, 20, C.inset)
    boxes.forEach((box) => write(box.label, { x: box.x + PAD_X, top: y + 5.5, size: 7.75, weight: 'semibold', color: C.ink2, align: box.align || 'left', width: box.inner }))
    hline(MARGIN.left, PAGE_W - MARGIN.right, y + 20, C.lineStrong, 0.75)
    y += 20
  }

  const table = ({ id, columns, rows }) => {
    const boxes = columnBoxes(columns)
    const measured = rows.map((row) => ({ row, ...measureRow(boxes, row) }))
    const headerHeight = 20
    // Keep the header with at least its first row (and a group with its first entry).
    ensure(headerHeight + (measured[0]?.height || 0) + (measured[0]?.row.type === 'group' ? measured[1]?.height || 0 : 0))
    drawHeader(boxes)

    const GROUP_H = 22
    const drawGroup = (row, continued = false) => {
      const top = y
      layout.rows.push({ table: id, type: continued ? 'group-continued' : 'group', page: layout.pages, top, bottom: top + GROUP_H })
      rect(MARGIN.left, top, CONTENT_W, GROUP_H, C.brandTint)
      write(`${row.cells[0]?.text || ''}${continued ? '  (continued)' : ''}`, { x: MARGIN.left + PAD_X, top: top + 6, size: 8.75, weight: 'semibold', color: C.brand })
      if (!continued && row.cells[1]?.text) write(row.cells[1].text, { x: MARGIN.left + PAD_X, top: top + 6, size: 8.5, color: C.brand, align: 'right', width: CONTENT_W - PAD_X * 2 })
      y += GROUP_H
    }

    let currentGroup = null
    measured.forEach((entry, index) => {
      const { row, height, cells } = entry
      const keepWith = row.type === 'group' ? measured[index + 1]?.height || 0 : 0
      if (ensure(height + keepWith)) {
        drawHeader(boxes)
        // A day that runs onto a new page is labelled again.
        if (row.type === 'row' && currentGroup) drawGroup(currentGroup, true)
      }

      if (row.type === 'group') {
        currentGroup = row
        drawGroup(row)
        return
      }
      const top = y
      layout.rows.push({ table: id, type: row.type, page: layout.pages, top, bottom: top + height })

      if (row.type === 'total') hline(MARGIN.left, PAGE_W - MARGIN.right, top, C.ink, 0.9)
      boxes.forEach((box, column) => {
        const cell = cells[column]
        let lineTop = top + ROW_PAD_Y
        cell.lines.forEach((line) => {
          write(line, { x: box.x + PAD_X, top: lineTop, size: BODY, weight: cell.weight, color: cell.color || C.ink, align: box.align || 'left', width: box.inner })
          lineTop += BODY * LINE
        })
        if (cell.subLines.length) {
          lineTop += 2
          cell.subLines.forEach((line) => {
            write(line, { x: box.x + PAD_X, top: lineTop, size: SUB, color: cell.subColor || C.ink3, align: box.align || 'left', width: box.inner })
            lineTop += SUB * LINE
          })
        }
      })
      y += height
      const next = measured[index + 1]
      if (row.type !== 'total' && next && next.row.type !== 'group' && next.row.type !== 'total') hline(MARGIN.left, PAGE_W - MARGIN.right, y)
    })
    if (measured.at(-1)?.row.type !== 'total') hline(MARGIN.left, PAGE_W - MARGIN.right, y, C.lineStrong, 0.75)
  }

  // ── Bar list (categories, days) ──────────────────────────────────
  const BAR_ROW = 19
  const bars = ({ id, items }) => {
    // Short lists stay on one page; long ones flow row by row.
    if (items.length <= 12) ensure(items.length * BAR_ROW)
    const max = Math.max(...items.map((item) => item.value), 0) || 1
    const total = items.reduce((sum, item) => sum + item.value, 0) || 1
    const labelW = CONTENT_W * 0.27
    const amountW = CONTENT_W * 0.19
    const pctW = CONTENT_W * 0.09
    const barX = MARGIN.left + labelW + 8
    const barW = CONTENT_W - labelW - amountW - pctW - 16
    items.forEach((item) => {
      const rowH = BAR_ROW
      ensure(rowH)
      layout.rows.push({ table: id, type: 'bar', page: layout.pages, top: y, bottom: y + rowH })
      write(text.truncate(item.label, labelW - 4, BODY), { x: MARGIN.left, top: y + 4.5, size: BODY })
      rect(barX, y + 7, barW, 5, C.inset)
      rect(barX, y + 7, Math.max(1.5, (item.value / max) * barW), 5, C.brand)
      write(money(item.value), { x: barX + barW + 8, top: y + 4.5, size: BODY, weight: 'semibold', align: 'right', width: amountW - 8 })
      write(`${Math.round((item.value / total) * 100)}%`, { x: barX + barW + amountW, top: y + 4.5, size: 8.5, color: C.ink3, align: 'right', width: pctW })
      y += rowH
    })
  }

  // ── Page 1: title block ───────────────────────────────────────────
  newPage()
  write('Contri', { x: MARGIN.left, top: y, size: 11, weight: 'semibold', color: C.brand })
  write('Trip expense report', { x: MARGIN.left, top: y + 0.5, size: 8.5, color: C.ink3, align: 'right', width: CONTENT_W })
  y += 26
  text.wrap(tripName, CONTENT_W, 22, { weight: 'semibold', maxLines: 2 }).forEach((line) => {
    write(line, { x: MARGIN.left, top: y, size: 22, weight: 'semibold' })
    y += 22 * 1.28
  })
  y += 2

  const members = trip?.members || []
  const days = dayCount(trip?.startDate, trip?.endDate)
  const meta = [
    trip?.startDate ? `${formatDate(trip.startDate, 'd MMM yyyy')} – ${formatDate(trip.endDate || trip.startDate, 'd MMM yyyy')}` : '',
    days ? `${days} ${days === 1 ? 'day' : 'days'}` : '',
    `${members.length} ${members.length === 1 ? 'member' : 'members'}`,
    `Amounts in ${currency}`,
  ].filter(Boolean).join('  ·  ')
  write(meta, { x: MARGIN.left, top: y, size: 9.5, color: C.ink2 })
  y += 16
  if (metrics.budget) {
    const left = Number(metrics.budgetLeft || 0)
    write(`Budget ${money(metrics.budget)}  ·  ${left < 0 ? `${money(-left)} over budget` : `${money(left)} left`}`, { x: MARGIN.left, top: y, size: 9.5, color: left < 0 ? C.debit : C.ink2 })
    y += 16
  }
  y += 8

  // ── Summary strip ─────────────────────────────────────────────────
  const outstanding = Number(metrics.outstandingAmount || 0)
  const stats = [
    { label: 'Total spent', value: money(metrics.totalSpent ?? 0), sub: `${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}`, color: C.brand },
    { label: 'Per person', value: money(metrics.averagePerPerson ?? 0), sub: `across ${members.length} ${members.length === 1 ? 'member' : 'members'}` },
    { label: 'Settled so far', value: money(metrics.settledAmount ?? 0), sub: `${settlements.length} ${settlements.length === 1 ? 'payment' : 'payments'} recorded` },
    { label: 'Still to settle', value: money(outstanding), sub: outstanding > 0 ? `${suggestions.length} ${suggestions.length === 1 ? 'payment' : 'payments'} pending` : 'Everyone is square', color: outstanding > 0 ? C.debit : C.credit },
  ]
  const statH = 60
  const statW = CONTENT_W / stats.length
  page.drawRectangle({ x: MARGIN.left, y: PAGE_H - y - statH, width: CONTENT_W, height: statH, borderColor: C.line, borderWidth: 0.75, color: C.white })
  stats.forEach((stat, index) => {
    const x = MARGIN.left + index * statW
    if (index) page.drawLine({ start: { x, y: PAGE_H - y - 10 }, end: { x, y: PAGE_H - y - statH + 10 }, thickness: 0.6, color: C.line })
    write(stat.label, { x: x + 12, top: y + 10, size: 8, color: C.ink2 })
    write(text.truncate(stat.value, statW - 24, 14.5, 'semibold'), { x: x + 12, top: y + 22, size: 14.5, weight: 'semibold', color: stat.color || C.ink })
    write(text.truncate(stat.sub, statW - 24, 7.75), { x: x + 12, top: y + 42, size: 7.75, color: C.ink3 })
  })
  layout.rows.push({ table: 'summary', type: 'summary', page: layout.pages, top: y, bottom: y + statH })
  y += statH + 6

  // ── Member balances ───────────────────────────────────────────────
  const hasAdvances = balances.some((entry) => Number(entry.advance) > 0)
  sectionTitle('Member balances', hasAdvances ? 'Net = paid − share + advance + sent − received' : 'Net = paid − share + sent − received')
  const netCell = (net) => {
    const value = Number(net || 0)
    if (value > 0) return { text: `+${money(value)}`, sub: 'gets back', color: C.credit, subColor: C.credit, weight: 'semibold' }
    if (value < 0) return { text: `${MINUS}${money(-value)}`, sub: 'owes', color: C.debit, subColor: C.debit, weight: 'semibold' }
    return { text: money(0), sub: 'settled', color: C.ink2 }
  }
  const balanceColumns = hasAdvances
    ? [
        { label: 'Member', width: 0.24 }, { label: 'Paid', width: 0.13, align: 'right' }, { label: 'Share', width: 0.13, align: 'right' },
        { label: 'Advance', width: 0.12, align: 'right' }, { label: 'Sent', width: 0.12, align: 'right' }, { label: 'Received', width: 0.12, align: 'right' },
        { label: 'Net', width: 0.14, align: 'right' },
      ]
    : [
        { label: 'Member', width: 0.28 }, { label: 'Paid', width: 0.15, align: 'right' }, { label: 'Share', width: 0.15, align: 'right' },
        { label: 'Sent', width: 0.13, align: 'right' }, { label: 'Received', width: 0.13, align: 'right' }, { label: 'Net', width: 0.16, align: 'right' },
      ]
  const balanceRows = balances.map((entry) => ({
    type: 'row',
    cells: [
      { text: nameOf(entry.uid, entry.name), weight: 'semibold' },
      { text: money(entry.paid) },
      { text: money(entry.share) },
      ...(hasAdvances ? [{ text: money(entry.advance || 0) }] : []),
      { text: money(entry.settledOut || 0) },
      { text: money(entry.settledIn || 0) },
      netCell(entry.net),
    ],
  }))
  if (balanceRows.length) {
    table({ id: 'balances', columns: balanceColumns, rows: balanceRows })
  } else {
    write('No members on this trip yet.', { x: MARGIN.left, top: y, size: BODY, color: C.ink3 }); y += 16
  }

  // ── Settle up ────────────────────────────────────────────────────
  sectionTitle('Settle up', suggestions.length ? 'Fewest payments to clear every balance' : '', 40)
  if (suggestions.length) {
    table({
      id: 'suggestions',
      columns: [{ label: 'Who pays', width: 0.38 }, { label: 'Pays to', width: 0.38 }, { label: 'Amount', width: 0.24, align: 'right' }],
      rows: suggestions.map((item) => ({
        type: 'row',
        cells: [
          { text: nameOf(item.from), weight: 'semibold' },
          { text: `→  ${nameOf(item.to)}` },
          { text: money(item.amount), weight: 'semibold', color: C.debit },
        ],
      })),
    })
  } else {
    ensure(34)
    rect(MARGIN.left, y, CONTENT_W, 30, hex('#E3F1E8'))
    write('✓', { x: MARGIN.left + 12, top: y + 8.5, size: 10.5, weight: 'semibold', color: C.credit })
    write('Everyone is settled up. No payments are pending.', { x: MARGIN.left + 30, top: y + 9, size: 9.5, weight: 'semibold', color: C.credit })
    layout.rows.push({ table: 'suggestions', type: 'note', page: layout.pages, top: y, bottom: y + 30 })
    y += 30
  }

  // ── Payments recorded ────────────────────────────────────────────
  if (settlements.length) {
    const ordered = [...settlements].sort((a, b) => String(a.settledAt || '').localeCompare(String(b.settledAt || '')))
    sectionTitle('Payments recorded', `${ordered.length} ${ordered.length === 1 ? 'payment' : 'payments'}  ·  ${money(metrics.settledAmount ?? 0)}`)
    table({
      id: 'settlements',
      columns: [{ label: 'Date', width: 0.15 }, { label: 'From', width: 0.25 }, { label: 'To', width: 0.25 }, { label: 'Method', width: 0.15 }, { label: 'Amount', width: 0.2, align: 'right' }],
      rows: ordered.map((settlement) => ({
        type: 'row',
        cells: [
          { text: formatDate(settlement.settledAt || settlement.createdAt || settlement.updatedAt, 'd MMM yyyy') },
          { text: nameOf(settlement.from), sub: settlement.note ? `“${settlement.note}”` : '' },
          { text: nameOf(settlement.to) },
          { text: settlement.method ? String(settlement.method).toUpperCase() : 'Payment', color: C.ink2 },
          { text: money(settlement.amount), weight: 'semibold', color: C.credit },
        ],
      })),
    })
  }

  // ── Where the money went ─────────────────────────────────────────
  const categories = [...(metrics.categoryData || [])].sort((a, b) => b.value - a.value)
  if (categories.length) {
    sectionTitle('Spending by category', `${categories.length} ${categories.length === 1 ? 'category' : 'categories'}`, Math.min(categories.length, 12) * BAR_ROW)
    bars({ id: 'categories', items: categories.map((item) => ({ label: item.name, value: item.value })) })
  }
  const daily = metrics.dailyData || []
  if (daily.length > 1) {
    sectionTitle('Spending by day', `${daily.length} days`, Math.min(daily.length, 12) * BAR_ROW)
    bars({ id: 'days', items: daily.map((item) => ({ label: formatDate(item.date, 'EEE, d MMM'), value: item.value })) })
  }

  // ── Expense ledger ───────────────────────────────────────────────
  if (expenses.length) {
    const byDate = new Map()
    ;[...expenses]
      .map((expense, index) => ({ expense, index, key: expenseDateKey(expense) }))
      .sort((a, b) => (a.key || '9999').localeCompare(b.key || '9999') || a.index - b.index)
      .forEach(({ expense, key }) => {
        if (!byDate.has(key)) byDate.set(key, [])
        byDate.get(key).push(expense)
      })

    const rows = []
    byDate.forEach((items, key) => {
      const subtotal = items.reduce((sum, expense) => sum + Number(expense.amount || 0), 0)
      rows.push({
        type: 'group',
        cells: [
          { text: key ? formatDate(key, 'EEEE, d MMMM yyyy') : 'No date' },
          { text: `${items.length} ${items.length === 1 ? 'expense' : 'expenses'}  ·  ${money(subtotal)}` },
        ],
      })
      items.forEach((expense) => {
        const splitAmong = expense.splitAmong?.length ? expense.splitAmong : members.map(({ uid }) => ({ uid, value: 1 }))
        const shares = resolveSplitAmounts({ amount: expense.amount, currency, splitMode: expense.splitMode || 'equal', splitAmong })
        const equal = shares.length > 1 && shares.every((share) => share.amount === shares[0].amount)
        rows.push({
          type: 'row',
          cells: [
            { text: expense.title || 'Untitled expense', weight: 'semibold', sub: [expense.note ? `“${expense.note}”` : '', `#${ticketRef(expense.id)}`].filter(Boolean).join('  ·  ') },
            { text: expense.category || 'Other', color: C.ink2 },
            { text: nameOf(expense.paidBy, 'Unknown payer') },
            { text: shares.length ? `${shares.length} ${shares.length === 1 ? 'person' : 'people'}` : '—', sub: !shares.length ? '' : equal ? `${money(shares[0].amount)} each` : `${SPLIT_LABELS[expense.splitMode || 'equal'] || 'Custom'} split` },
            { text: money(expense.amount), weight: 'semibold' },
          ],
        })
      })
    })
    rows.push({
      type: 'total',
      cells: [{ text: `Total  ·  ${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}` }, { text: '' }, { text: '' }, { text: '' }, { text: money(metrics.totalSpent ?? 0) }],
    })

    sectionTitle('Expense ledger', `${expenses.length} ${expenses.length === 1 ? 'expense' : 'expenses'}  ·  oldest first`, 80)
    table({
      id: 'ledger',
      columns: [
        { label: 'Expense', width: 0.36 }, { label: 'Category', width: 0.13 }, { label: 'Paid by', width: 0.19 },
        { label: 'Split', width: 0.15 }, { label: 'Amount', width: 0.17, align: 'right' },
      ],
      rows,
    })
  } else {
    sectionTitle('Expense ledger', '', 30)
    write('No expenses recorded on this trip yet.', { x: MARGIN.left, top: y, size: BODY, color: C.ink3 })
    y += 16
  }

  // ── Footers (now that the page count is known) ───────────────────
  const pages = doc.getPages()
  const stamp = `Generated by Contri on ${formatDate(generatedAt, 'd MMM yyyy, h:mm a')}`
  pages.forEach((current, index) => {
    page = current
    const top = PAGE_H - MARGIN.bottom + 18
    hline(MARGIN.left, PAGE_W - MARGIN.right, top - 6)
    write(stamp, { x: MARGIN.left, top, size: 7.5, color: C.ink3 })
    write(`Page ${index + 1} of ${pages.length}`, { x: MARGIN.left, top, size: 7.5, color: C.ink3, align: 'right', width: CONTENT_W })
  })

  const bytes = await doc.save({ useObjectStreams: true })
  return { bytes, layout }
}
