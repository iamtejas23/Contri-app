import clsx from 'clsx'

import { safeExternalUrl } from './safeUrl.js'

export const cn = (...inputs) => clsx(inputs)

export const roundCurrency = (value) => Number(Number(value || 0).toFixed(2))

export const toNumber = (value) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export const getInitials = (value, fallback = 'CG') => {
  if (!value) {
    return fallback
  }

  const words = value
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  if (!words.length) {
    return fallback
  }

  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() || '')
    .join('')
}

export const getDisplayName = (entity) => {
  if (!entity) {
    return 'Traveler'
  }

  return entity.name || entity.displayName || entity.email?.split('@')[0] || 'Traveler'
}

export const buildMemberFromIdentity = (identity, role = 'member') => ({
  uid: identity.uid,
  name: getDisplayName(identity),
  email: identity.email || '',
  ...(identity.photoURL ? { photoURL: identity.photoURL } : {}),
  role,
  upiId: identity.upiId || '',
  ...(identity.isAnonymous || identity.isGuest ? { isGuest: true } : {}),
})

export const buildActor = (user, profile) => ({
  uid: user?.uid,
  name: getDisplayName(profile || user),
  email: profile?.email || user?.email || '',
  photoURL: profile?.photoURL || user?.photoURL || '',
  upiId: profile?.upiId || '',
  ...(user?.isAnonymous || profile?.isGuest ? { isGuest: true } : {}),
})

export const sanitizeFileName = (name = 'receipt') =>
  name.replace(/[^\w.-]+/g, '-').toLowerCase()

// Empty is allowed (the field is optional); anything else must be a plain
// http(s) link that Firestore rules will also accept.
export const isValidUrl = (value) => {
  const trimmed = String(value ?? '').trim()
  return !trimmed || safeExternalUrl(trimmed) !== null
}

export const uniqueBy = (items, selector) => {
  const seen = new Set()

  return items.filter((item) => {
    const key = selector(item)

    if (seen.has(key)) {
      return false
    }

    seen.add(key)
    return true
  })
}

export const copyToClipboard = async (text) => {
  if (!navigator?.clipboard) {
    throw new Error('Clipboard access is not available in this browser.')
  }

  await navigator.clipboard.writeText(text)
}
