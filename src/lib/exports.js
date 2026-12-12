import Papa from 'papaparse'
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

import { formatDate } from './date'
import { reportFileName } from './pdf/reportFileName.js'

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1])
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

const downloadBlob = async (filename, content, type) => {
  const blob = content instanceof Blob ? content : new Blob([content], { type })
  if (Capacitor.isNativePlatform()) {
    const result = await Filesystem.writeFile({
      path: `exports/${filename}`,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
      recursive: true,
    })
    await Share.share({
      title: filename,
      files: [result.uri],
      dialogTitle: 'Save or share your Contri export',
    })
    return
  }

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export const exportExpensesCsv = async ({ trip, expenses = [], membersMap }) => {
  const rows = expenses.map((expense) => ({
    Title: expense.title,
    Amount: expense.amount,
    Currency: trip.currency,
    Category: expense.category,
    PaidBy: membersMap[expense.paidBy]?.name || expense.paidBy,
    Date: expense.date || formatDate(expense.createdAt || expense.updatedAt),
    SplitMode: expense.splitMode,
    Note: expense.note || '',
    ReceiptURL: expense.receiptURL || '',
  }))

  const csv = Papa.unparse(rows)
  await downloadBlob(
    `${trip.name.toLowerCase().replace(/[^\w]+/g, '-')}-expenses.csv`,
    csv,
    'text/csv;charset=utf-8;',
  )
}

// Report fonts ship with the app (SIL OFL, see src/assets/fonts/pdf) and are
// fetched only when someone exports, so they never touch startup.
const REPORT_FONT_URLS = {
  latinRegular: new URL('../assets/fonts/pdf/NotoSans-Regular-latin.ttf', import.meta.url).href,
  latinSemibold: new URL('../assets/fonts/pdf/NotoSans-SemiBold-latin.ttf', import.meta.url).href,
  devaRegular: new URL('../assets/fonts/pdf/NotoSansDevanagari-Regular.ttf', import.meta.url).href,
  devaSemibold: new URL('../assets/fonts/pdf/NotoSansDevanagari-SemiBold.ttf', import.meta.url).href,
}

const loadReportFonts = async () => {
  const entries = await Promise.all(Object.entries(REPORT_FONT_URLS).map(async ([key, url]) => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Could not load report font (${response.status}).`)
    return [key, new Uint8Array(await response.arrayBuffer())]
  }))
  return Object.fromEntries(entries)
}

export const exportTripSummaryPdf = async ({
  trip,
  expenses = [],
  settlements = [],
  balances,
  suggestions,
  metrics = {},
  membersMap = {},
}) => {
  const [{ buildTripReportPdf }, fontBytes] = await Promise.all([
    import('./pdf/tripReport.js'),
    loadReportFonts(),
  ])
  const { bytes } = await buildTripReportPdf({
    trip,
    expenses,
    settlements,
    balances: balances ?? metrics.balances ?? [],
    suggestions: suggestions ?? metrics.suggestions ?? [],
    metrics,
    membersMap,
    fontBytes,
  })

  await downloadBlob(reportFileName(trip), new Blob([bytes], { type: 'application/pdf' }), 'application/pdf')
}
