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
 * The latest release is cached; a fresh cache skips the network call unless the
 * app was updated past it since.
 */
export const useAppVersion = () => {
  const [installed, setInstalled] = useState(null) // { version, build } | null on web
  const [release, setRelease] = useState(() => readCachedRelease())
  const [loading, setLoading] = useState(() => !isCacheFresh(readCachedRelease()))
  const [error, setError] = useState(null) // ReleaseLookupError kind

  const check = useCallback(async ({ force = false, installedVersion } = {}) => {
    const cached = readCachedRelease()
    if (!force && isCacheFresh(cached) && getUpdateStatus(installedVersion, cached) !== 'ahead') {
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
    const run = async () => {
      let info = null
      if (Capacitor.isNativePlatform()) info = await CapacitorApp.getInfo().catch(() => null)
      if (!active) return
      if (info) setInstalled({ version: info.version, build: info.build })
      await check({ installedVersion: info?.version })
    }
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
