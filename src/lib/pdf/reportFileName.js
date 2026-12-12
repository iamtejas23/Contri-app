/** ASCII file name for the trip report; non-Latin trip names fall back to a readable default. */
export const reportFileName = (trip) => {
  const slug = String(trip?.name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
  return `${slug || 'contri-trip'}-expense-report.pdf`
}
