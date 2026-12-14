import { useEffect } from 'react'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'

import { useTheme } from '../../context/useTheme'
import { getLanguagePreference } from '../../lib/languagePreference'
import { resolveTheme } from '../../lib/theme'

const translations = {
  en: { loading: 'Restoring your Contri session', tagline: 'Travel together. Split together.' },
  mr: { loading: 'तुमचे कॉन्ट्री सत्र सुरू होत आहे', tagline: 'एकत्र फिरा. खर्च वाटून घ्या.' },
}

export const LoadingScreen = () => {
  const language = getLanguagePreference()
  const text = translations[language]
  const { preference } = useTheme()

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined
    StatusBar.setBackgroundColor({ color: '#031a23' }).catch(() => {})
    StatusBar.setStyle({ style: Style.Light }).catch(() => {})
    return () => {
      const isDark = resolveTheme(preference, window.matchMedia('(prefers-color-scheme: dark)').matches) === 'dark'
      StatusBar.setBackgroundColor({ color: isDark ? '#0F1312' : '#F3F4F2' }).catch(() => {})
      StatusBar.setStyle({ style: isDark ? Style.Light : Style.Dark }).catch(() => {})
    }
  }, [preference])

  return (
    <main aria-label={text.loading} aria-live="polite" aria-busy="true" className="contri-splash" lang={language}>
      <div className="contri-splash__art" aria-hidden="true" />
      <section className="contri-splash__content">
        <div aria-hidden="true" className="contri-splash__mark">
          <img alt="" className="contri-splash__logo" height="1024" src="/contri-symbol.png" width="1024" />
        </div>
        <h1 className="contri-splash__wordmark">Contri</h1>
        <p className="contri-splash__tagline">{text.tagline}</p>
        <div aria-label={text.loading} className="contri-splash__loader" role="status" />
      </section>
      <p className="contri-splash__credit">Build with ❤️ in India</p>
    </main>
  )
}
