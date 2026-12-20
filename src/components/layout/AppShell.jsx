import { Map, Settings, UserRound } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'

import { useAuth } from '../../context/useAuth'
import { getDisplayName } from '../../lib/utils'
import { Avatar } from '../ui/Avatar'
import { BrandMark } from '../BrandMark'
import { Badge } from '../ui/Badge'
import { SyncStatusBanner } from './SyncStatusBanner'
import { WaitingDeletions } from './WaitingDeletions'
import { NotificationCenter } from '../notifications/NotificationCenter'

const navItems = [
  { to: '/', label: 'Trips', icon: Map },
  { to: '/profile', label: 'Profile', icon: UserRound },
  { to: '/settings', label: 'Settings', icon: Settings },
]

const readMotionMs = (name, fallback) => {
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name))
  return Number.isFinite(value) ? value : fallback
}

export const AppShell = () => {
  const bottomNavRef = useRef(null)
  const mainRef = useRef(null)
  const { pathname } = useLocation()

  // Page entrance: a short fade when the path changes (not on ?tab= changes).
  // Opacity only: a transform here would re-anchor the fixed "Add kharcha"
  // button to the page for the length of the animation.
  useLayoutEffect(() => {
    const main = mainRef.current
    if (!main?.animate) return undefined
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const animation = main.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: reduce ? readMotionMs('--motion-quick', 120) : readMotionMs('--motion-slow', 280),
      easing: reduce ? 'linear' : 'cubic-bezier(0.05, 0.7, 0.1, 1)',
    })
    return () => animation.cancel()
  }, [pathname])
  const { profile, user } = useAuth()
  const displayName = getDisplayName(profile || user)

  useEffect(() => {
    const nav = bottomNavRef.current
    if (!nav) return undefined
    const root = document.documentElement
    const updateHeight = () => root.style.setProperty('--app-bottom-nav-height', `${Math.ceil(nav.getBoundingClientRect().height)}px`)
    updateHeight()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateHeight)
    observer?.observe(nav)
    window.addEventListener('resize', updateHeight)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', updateHeight)
      root.style.removeProperty('--app-bottom-nav-height')
    }
  }, [])

  return (
    <div className="min-h-dvh text-ink">
      {/* Top header */}
      <header className="sticky top-0 z-30 bg-canvas pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 py-2.5 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:gap-4 sm:px-6 lg:px-8">
          <NavLink aria-label="contri home" className="flex min-w-0 items-center gap-2.5 rounded-xl" to="/">
            <BrandMark className="h-10 w-10 rounded-lg" />
            <div className="min-w-0">
              <p className="text-xl font-bold leading-none tracking-[-0.03em] text-ink">
                {/* The dot on the last letter is the brand amber. */}
                contr<span className="relative">ı<span className="absolute left-1/2 top-[0.12em] h-[0.2em] w-[0.2em] -translate-x-1/2 rounded-full bg-brand" /></span>
              </p>
              <p className="mt-1 hidden whitespace-nowrap text-2xs font-medium leading-none text-ink-2 lg:block">
                Travel together. Split together.
              </p>
            </div>
          </NavLink>

          {/* Desktop nav */}
          <nav aria-label="Primary" className="hidden items-center gap-1 sm:flex">
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                className={({ isActive }) =>
                  `inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-brand-tint font-semibold text-brand'
                      : 'text-ink-2 hover:bg-inset hover:text-ink'
                  }`
                }
                end={to === '/'}
                to={to}
              >
                <Icon aria-hidden="true" className="h-4 w-4" />
                {label}
              </NavLink>
            ))}
          </nav>

          {/* User section */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="hidden min-w-0 max-w-[12rem] text-right md:block">
              <p className="truncate text-sm font-semibold leading-none text-ink">{displayName}</p>
              <p className="mt-1 truncate text-xs text-ink-2">{profile?.email || (user?.isAnonymous ? 'Guest account' : 'Traveler')}</p>
            </div>
            {user?.isAnonymous ? <Badge className="hidden sm:inline-flex" dot tone="amber">Guest</Badge> : null}
            <NotificationCenter currentUserPhotoURL={profile?.photoURL || user?.photoURL} uid={user?.uid} />
            <span aria-hidden="true" className="h-6 w-px flex-none bg-line" />
            <NavLink
              aria-label={`Open profile for ${displayName}`}
              className="flex h-11 w-11 flex-none items-center justify-center rounded-full transition-colors hover:bg-inset"
              title="Open your profile"
              to="/profile"
            >
              <Avatar name={displayName} size="md" src={profile?.photoURL || user?.photoURL} uid={user?.uid} />
            </NavLink>
          </div>
        </div>
      </header>

      {/* Page content */}
      <main ref={mainRef} className="app-main mx-auto min-w-0 max-w-7xl pb-[calc(6.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-5 sm:px-6 sm:pb-24 sm:pt-8 lg:px-8">
        {user ? <SyncStatusBanner /> : null}
        {user ? <WaitingDeletions /> : null}
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <nav aria-label="Primary" ref={bottomNavRef} className="app-bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[max(0.25rem,env(safe-area-inset-bottom))] sm:hidden">
        <div className="mx-auto flex max-w-md items-stretch justify-around pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-1.5">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              className="nav-pill flex min-h-[3.75rem] min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 pb-1.5 text-xs font-medium text-ink-2"
              end={to === '/'}
              to={to}
            >
              <span className="nav-pill__icon"><Icon aria-hidden="true" className="h-5 w-5" /></span>
              {label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
