// Checks that the live push endpoint starts and answers. It sends no sign-in,
// so the server refuses the request before reading data or sending anything.
//   node scripts/check-push-endpoint.mjs [base-url]
const base = (process.argv[2] || 'https://contri-app.vercel.app').replace(/\/$/, '')
const url = `${base}/api/push/dispatch`

const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
const text = await response.text()
let error = ''
try { error = JSON.parse(text).error || '' } catch { /* Not JSON: the function did not run. */ }

if (response.status === 401 && error === 'AUTH_REQUIRED') {
  console.log(`OK: ${url} is running (it refused an unsigned request, as it should).`)
} else {
  console.error(`FAILED: ${url} answered ${response.status} ${error || text.trim().split('\n')[0].slice(0, 120)}`)
  if (/FUNCTION_INVOCATION_FAILED/.test(text)) console.error('The server function crashed before running. Check its Vercel logs.')
  process.exit(1)
}
