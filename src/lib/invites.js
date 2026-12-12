export const getTripIdFromInvite = (value) => {
  const invite = value?.trim()
  if (!invite) return ''

  if (invite.startsWith('/') || invite.startsWith('?') || /^[a-z][a-z\d+.-]*:\/\//i.test(invite)) {
    try {
      const url = new URL(invite, typeof window === 'undefined' ? 'https://contri.invalid' : window.location.origin)
      const pathMatch = url.pathname.match(/\/join\/([^/]+)\/?$/i)
      // The branded join host uses the invite code as its sole path segment.
      // Keep accepting the existing /join/:code and ?tripId=:code formats.
      const brandedCodeMatch = url.hostname.toLowerCase() === 'join.contri.cloudgrains.com'
        ? url.pathname.match(/^\/([^/]+)\/?$/)
        : null
      const tripId = (url.searchParams.get('tripId') || (pathMatch ? decodeURIComponent(pathMatch[1]) : '') || (brandedCodeMatch ? decodeURIComponent(brandedCodeMatch[1]) : '')).trim()
      return tripId && !tripId.includes('/') ? tripId : ''
    } catch {
      return ''
    }
  }

  // Contri's current invite code is the existing Firestore trip document ID.
  return invite.includes('/') ? '' : invite
}

export const buildTripInviteLink = (tripId, origin = typeof window === 'undefined' ? 'https://contri-app.vercel.app' : window.location.origin) => {
  if (!tripId || typeof tripId !== 'string' || tripId.includes('/')) return ''
  const normalizedOrigin = origin.replace(/\/$/, '')
  const url = new URL(normalizedOrigin)
  const path = url.hostname.toLowerCase() === 'join.contri.cloudgrains.com'
    ? `/${encodeURIComponent(tripId)}`
    : `/join/${encodeURIComponent(tripId)}`
  return `${normalizedOrigin}${path}`
}
