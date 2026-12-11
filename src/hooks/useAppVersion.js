import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useCallback, useEffect, useState } from 'react'

import {
  fetchLatestRelease,
  getUpdateStatus,
  isCacheFresh,
  readCachedRelease,
  writeCachedRelease,
} from '../lib/appVersion'

/**
 * Installed version comes from native app metadata (App.getInfo) on Android.
 * The latest stable release is cached; a fresh cache skips the network call.
 */
export const useAppVersion = () => {
  const [installed, setInstalled] = useState(null) // { version, build } | null on web
  const [release, setRelease] = useState(() => readCachedRelease())
  const [loading, setLoading] = useState(() => !isCacheFresh(readCachedRelease()))
  const [error, setError] = useState(null) // ReleaseLookupError kind

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined
    let cancelled = false
    CapacitorApp.getInfo()
      .then((info) => { if (!cancelled) setInstalled({ version: info.version, build: info.build }) })
      .catch(() => { if (!cancelled) setInstalled(null) })
    return () => { cancelled = true }
  }, [])

  const check = useCallback(async ({ force = false } = {}) => {
    const cached = readCachedRelease()
    if (!force && isCacheFresh(cached)) {
      setRelease(cached)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const latest = await fetchLatestRelease()
      const now = Date.now()
      writeCachedRelease(latest, now)
      setRelease({ ...latest, fetchedAt: now })
    } catch (lookupError) {
      setError(lookupError?.kind || 'network')
      if (cached) setRelease(cached)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => { if (active) await check() }
    run()
    return () => { active = false }
  }, [check])

  return {
    installed,
    isNative: Capacitor.isNativePlatform(),
    release,
    loading,
    error,
    status: getUpdateStatus(installed?.version, release),
    refresh: () => check({ force: true }),
  }
}
