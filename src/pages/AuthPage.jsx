import { Info, Languages, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'

import { useAuth } from '../context/useAuth'
import { useTheme } from '../context/useTheme'
import { resolveTheme } from '../lib/theme'
import { getLanguagePreference, saveLanguagePreference } from '../lib/languagePreference'
import { Button } from '../components/ui/Button'
import { BrandMark } from '../components/BrandMark'

const GoogleIcon = () => (
  <svg aria-hidden="true" className="h-5 w-5 flex-shrink-0" viewBox="0 0 24 24" fill="none">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
  </svg>
)

const copy = {
  en: {
    tagline: 'Travel together. Split together.',
    welcome: 'Welcome',
    google: 'Continue with Google',
    signing: 'Signing in…',
    or: 'or',
    guest: 'Join as Guest',
    noticeTitle: 'Guest accounts are anonymous.',
    notice: 'Link Google in your profile to keep access to your trips.',
    language: 'मराठी',
  },
  mr: {
    tagline: 'एकत्र फिरा. खर्च वाटून घ्या.',
    welcome: 'स्वागत आहे',
    google: 'Google ने पुढे जा',
    signing: 'साइन इन होत आहे…',
    or: 'किंवा',
    guest: 'पाहुणे म्हणून सहभागी व्हा',
    noticeTitle: 'पाहुण्यांची खाती अनामिक असतात.',
    notice: 'प्रवासाचा प्रवेश कायम ठेवण्यासाठी प्रोफाइलमध्ये Google जोडा.',
    language: 'English',
  },
}

export const AuthPage = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const redirectTo = location.state?.from || '/'
  const { loginWithGoogle, loginWithNativeGoogle } = useAuth()
  const { preference } = useTheme()
  const isNativeAndroid = Capacitor.getPlatform() === 'android'
  const [loading, setLoading] = useState(false)
  const [language, setLanguage] = useState(getLanguagePreference)
  const t = copy[language]

  useEffect(() => {
    if (!isNativeAndroid) return undefined
    StatusBar.setBackgroundColor({ color: '#031a23' }).catch(() => {})
    StatusBar.setStyle({ style: Style.Light }).catch(() => {})
    return () => {
      const isDark = resolveTheme(preference, window.matchMedia('(prefers-color-scheme: dark)').matches) === 'dark'
      StatusBar.setBackgroundColor({ color: isDark ? '#0F1312' : '#F3F4F2' }).catch(() => {})
      StatusBar.setStyle({ style: isDark ? Style.Light : Style.Dark }).catch(() => {})
    }
  }, [isNativeAndroid, preference])

  const handleGoogle = async () => {
    setLoading(true)
    try {
      if (isNativeAndroid) {
        await loginWithNativeGoogle()
        navigate(redirectTo, { replace: true })
      } else {
        await loginWithGoogle()
        navigate(redirectTo, { replace: true })
      }
    } catch {
      /* service layer shows toast */
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="auth-experience" lang={language === 'mr' ? 'mr' : 'en'}>
      <div className="auth-shell">
        <header className="auth-brand-row">
          <a href="/" className="auth-brand" aria-label="Contri home">
            <BrandMark className="h-12 w-12 rounded-2xl shadow-lg shadow-black/30" />
            <span className="min-w-0">
              <strong className="auth-brand-name">Contri</strong>
              <span className="auth-tagline">{t.tagline}</span>
            </span>
          </a>
          <button className="auth-language" type="button" onClick={() => {
            const nextLanguage = language === 'en' ? 'mr' : 'en'
            saveLanguagePreference(nextLanguage)
            setLanguage(nextLanguage)
          }} aria-label={`Switch language to ${t.language}`}>
            <Languages aria-hidden="true" size={16} /> {t.language}
          </button>
        </header>

        <section className="auth-hero" aria-label={language === 'mr' ? 'सह्याद्रीतील सूर्यास्ताकडे जाणारे मित्र' : 'Friends trekking toward a Sahyadri sunset'}>
          <div className="auth-hero-art" role="img" aria-label={language === 'mr' ? 'सूर्यास्ताकडे पाहणारे तीन मित्र, डोंगर आणि किल्ला' : 'Three friends watching the sunset across mountains and a hill fort'} />
        </section>

        <section className="auth-card" aria-labelledby="auth-welcome">
          <div className="auth-card-heading">
            <h2 id="auth-welcome">{t.welcome}</h2>
          </div>

          <div className="auth-actions">
            <Button loading={loading} onClick={handleGoogle} size="lg" type="button" variant="secondary" className="auth-google-button">
              {loading ? null : <GoogleIcon />}
              {loading ? t.signing : t.google}
            </Button>
            <div className="auth-divider" aria-hidden="true"><span />{t.or}<span /></div>
            <Button className="auth-guest-button" disabled={loading} onClick={() => navigate(redirectTo.startsWith('/join') ? redirectTo : '/join')} size="lg" type="button" variant="secondary">
              <UserRound aria-hidden="true" className="h-5 w-5" />
              {t.guest}
            </Button>
          </div>

          <aside className="auth-notice" aria-label={t.noticeTitle}>
            <Info aria-hidden="true" className="mt-0.5 h-6 w-6 flex-shrink-0" />
            <div><p className="font-semibold">{t.noticeTitle}</p><p className="mt-1">{t.notice}</p></div>
          </aside>
        </section>

        <div className="auth-camp-art" aria-hidden="true" />
      </div>
    </main>
  )
}
