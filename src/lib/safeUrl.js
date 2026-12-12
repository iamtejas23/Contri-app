// Receipt links are user-supplied and rendered as anchors. React does not block
// `javascript:` hrefs, and the Android WebView ignores target="_blank", so a
// script URL would run inside the app. Only plain http(s) URLs are ever linked;
// Firestore rules enforce the same shape (see isSafeReceiptUrl).
export const MAX_RECEIPT_URL_LENGTH = 2048

const HTTP_URL_PATTERN = /^https?:\/\/\S+$/i

// Returns the normalised URL when it is a safe http(s) link, otherwise null.
export const safeExternalUrl = (value) => {
  if (typeof value !== 'string') return null
  if (!value || value.length > MAX_RECEIPT_URL_LENGTH || !HTTP_URL_PATTERN.test(value)) return null
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}
