import { CheckCircle2, UserRound } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'

import { useAuth } from '../context/useAuth'
import { Button } from '../components/ui/Button'
import { BrandMark } from '../components/BrandMark'

const GoogleIcon = () => (
  <svg className="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="none">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
  </svg>
)

const features = [
  'Log diesel, toll, food, and hotel in a few taps',
  'See exactly who owes whom, then pay with UPI',
  'Share the hisab on WhatsApp before the group chat starts',
]

export const AuthPage = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const redirectTo = location.state?.from || '/'
  const { loginWithGoogle, loginWithNativeGoogle } = useAuth()
  const isNativeAndroid = Capacitor.getPlatform() === 'android'
  const [loading, setLoading] = useState(false)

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
    <div className="min-h-dvh">
      <div className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-0 lg:flex-row lg:items-stretch lg:gap-6 lg:p-6">

        {/* Brand panel */}
        <section className="mesh-brand-panel relative isolate flex flex-col justify-between overflow-hidden px-6 pb-8 pt-[max(1.75rem,calc(env(safe-area-inset-top)+1rem))] text-white sm:px-8 lg:w-[46%] lg:rounded-[2rem] lg:p-12">
          <div className="flex items-center gap-2.5">
            <BrandMark className="h-10 w-10 rounded-[12px]" />
            <div>
              <span className="font-display text-lg font-bold lowercase leading-none text-white">contri</span>
              <span className="mt-1 block text-[11px] text-slate-300/80">Travel together. Split together.</span>
            </div>
          </div>

          <div className="py-9 lg:py-0">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Group trip ledger
            </p>
            <h1 className="mt-5 font-display text-[2.35rem] font-bold leading-[1.08] tracking-tight text-white sm:text-5xl">
              Trip khatam.<br />
              <span className="text-slate-300">Hisab bhi khatam.</span>
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-300/90">
              The fastest way for Indian friends to split a trip. Rupees first,
              UPI to settle, WhatsApp when someone needs a nudge.
            </p>
            <ul className="mt-7 space-y-3">
              {features.map((f) => (
                <li key={f} className="flex items-start gap-3">
                  <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 flex-shrink-0 text-emerald-400" />
                  <span className="text-sm text-slate-200">{f}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="hidden text-xs text-slate-400 sm:block">
            Road trips, long weekends, and the group chat that should not do the math.
          </p>
        </section>

        {/* Sign-in */}
        <section className="relative -mt-5 flex flex-1 items-start justify-center rounded-t-[1.75rem] bg-sand px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-7 sm:px-8 lg:mt-0 lg:items-center lg:rounded-none lg:bg-transparent lg:p-12">
          <div className="w-full max-w-sm">
            <h2 className="font-display text-2xl font-bold tracking-tight text-ink">
              Welcome to Contri
            </h2>
            <p className="mt-1.5 text-sm text-dusk">
              Sign in with Google to continue or create your account.
            </p>

            <div className="mt-6 space-y-3">
              <Button
                className="w-full"
                loading={loading}
                onClick={handleGoogle}
                size="lg"
                type="button"
                variant="white"
              >
                {loading ? null : <GoogleIcon />}
                {loading ? 'Signing in…' : 'Continue with Google'}
              </Button>

              <div className="flex items-center gap-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-dusk/70">
                <span className="h-px flex-1 bg-slate-200" />
                or
                <span className="h-px flex-1 bg-slate-200" />
              </div>

              <Button
                className="w-full"
                disabled={loading}
                onClick={() => navigate(redirectTo.startsWith('/join') ? redirectTo : '/join')}
                size="lg"
                type="button"
                variant="secondary"
              >
                <UserRound aria-hidden="true" className="h-4 w-4" />
                Join as Guest
              </Button>
            </div>

            <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900">
              <p className="font-semibold">Guest accounts are anonymous.</p>
              <p className="mt-1 text-amber-800">
                Signing out or losing this device can make your trip data hard to recover. Link Google from your profile to keep the same account.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
