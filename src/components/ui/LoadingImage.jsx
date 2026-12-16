import { useState } from 'react'

import { cn } from '../../lib/utils'
import { Skeleton } from './Skeleton'

/**
 * Image that keeps a placeholder until its pixels arrive, inside a box the caller sizes.
 * A failed image shows `fallback`; a new `src` (a refreshed signed link) starts over.
 * The parent must be positioned.
 */
export const LoadingImage = ({ src, alt, className, skeletonClassName = 'absolute inset-0 rounded-none', fallback = null, onError, ...props }) => {
  const [settled, setSettled] = useState({ src: '', ok: false })
  const loaded = settled.src === src && settled.ok
  const failed = settled.src === src && !settled.ok

  if (failed) return fallback
  return (
    <>
      {loaded ? null : <Skeleton className={skeletonClassName} />}
      <img
        alt={alt}
        className={cn('transition-opacity duration-base', loaded ? 'opacity-100' : 'opacity-0', className)}
        onError={(event) => { setSettled({ src, ok: false }); onError?.(event) }}
        onLoad={() => setSettled({ src, ok: true })}
        src={src}
        {...props}
      />
    </>
  )
}
