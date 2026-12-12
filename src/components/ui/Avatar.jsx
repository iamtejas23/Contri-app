import { useState } from 'react'

import { getInitials } from '../../lib/utils'

const sizes = {
  xs: 'h-6 w-6 text-2xs',
  sm: 'h-9 w-9 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-xl',
  '2xl': 'h-32 w-32 text-3xl',
}

// Identity hues for initials: muted inks that hold white text at ≥4.5:1 in both themes.
const fallbackColors = [
  'bg-[#0B5563]',
  'bg-[#56662B]',
  'bg-[#6B3E5E]',
  'bg-[#9A4A21]',
  'bg-[#3F5A7A]',
  'bg-[#2F6B4F]',
]

const getColorIndex = (value) => {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0
  }
  return Math.abs(hash) % fallbackColors.length
}

export const Avatar = ({ name, src, uid, size = 'md', className = '', label }) => {
  const [failedSrc, setFailedSrc] = useState('')
  const [loadedSrc, setLoadedSrc] = useState('')
  const s = sizes[size] ?? sizes.md
  const identity = uid || name || 'unknown-member'
  const accessibleName = label || (name ? `${name} profile photo` : 'Member without a profile photo')
  const fallback = getInitials(name, '?')
  // Fixed square box + aspect-square + overflow-hidden keeps every avatar a true circle,
  // even inside flex rows that would otherwise stretch or squeeze it.
  const base = `${s} relative inline-flex aspect-square flex-none select-none items-center justify-center overflow-hidden rounded-full align-middle leading-none ${fallbackColors[getColorIndex(identity)]}`
  const fallbackClass = `${base} font-semibold text-white ${className}`

  if (src && failedSrc !== src) {
    return (
      <span aria-label={accessibleName} className={`${base} ${className}`} role="img">
        {loadedSrc !== src ? <span aria-hidden="true" className="font-semibold text-white">{fallback}</span> : null}
        <img
          alt=""
          className={`absolute inset-0 block h-full w-full max-w-none rounded-full object-cover object-center transition-opacity ${loadedSrc === src ? 'opacity-100' : 'opacity-0'}`}
          decoding="async"
          loading="lazy"
          onError={() => setFailedSrc(src)}
          onLoad={() => setLoadedSrc(src)}
          referrerPolicy="no-referrer"
          src={src}
        />
      </span>
    )
  }

  return (
    <span
      aria-label={label || `${name || 'Unknown member'} avatar`}
      className={fallbackClass}
      role="img"
    >
      {fallback}
    </span>
  )
}
