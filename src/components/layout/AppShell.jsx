import { Map, Settings2, UserCircle2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { NavLink, Outlet } from 'react-router-dom'

import { useAuth } from '../../context/useAuth'
import { getDisplayName } from '../../lib/utils'
import { Avatar } from '../ui/Avatar'
import { BrandMark } from '../BrandMark'
import { Badge } from '../ui/Badge'
import { NotificationCenter } from '../notifications/NotificationCenter'

const navItems = [
  { to: '/', label: 'Trips', icon: Map },
  { to: '/profile', label: 'Profile', icon: UserCircle2 },
  { to: '/settings', label: 'Settings', icon: Settings2 },
]

export const AppShell = () => {
  const bottomNavRef = useRef(null)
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
      <header className="app-topbar sticky top-0 z-30 border-b border-slate-200/80 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 py-2.5 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:gap-4 sm:px-6 lg:px-8">
          <NavLink aria-label="contri home" className="flex min-w-0 items-center gap-2.5 rounded-xl" to="/">
            <BrandMark className="h-9 w-9 rounded-[11px]" />
            <div className="min-w-0">
              <p className="font-display text-lg font-bold lowercase leading-none tracking-tight text-ink">contri</p>
              <p className="mt-1 hidden whitespace-nowrap text-[10px] font-medium leading-none tracking-wide text-dusk lg:block">
                Travel together. Split together.
              </p>
            </div>
          </NavLink>

          {/* Desktop nav */}
          <nav aria-label="Primary" className="hidden items-center gap-1 rounded-2xl border border-slate-200/80 bg-white/60 p-1 sm:flex">
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                className={({ isActive }) =>
                  `inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                    isActive
                      ? 'bg-teal/10 text-teal'
                      : 'text-dusk hover:bg-slate-100 hover:text-ink'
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
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
            <div className="hidden min-w-0 max-w-[12rem] text-right md:block">
              <p className="truncate text-sm font-semibold leading-none text-ink">{displayName}</p>
              <p className="mt-1 truncate text-xs text-dusk">{profile?.email || (user?.isAnonymous ? 'Guest account' : 'Traveler')}</p>
            </div>
            {user?.isAnonymous ? <Badge className="hidden sm:inline-flex" dot tone="amber">Guest</Badge> : null}
            <NotificationCenter currentUserPhotoURL={profile?.photoURL || user?.photoURL} uid={user?.uid} />
            <NavLink
              aria-label={`Open profile for ${displayName}`}
              className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl transition hover:bg-slate-100 active:scale-95"
              title="Open your profile"
              to="/profile"
            >
              <Avatar name={displayName} size="sm" src={profile?.photoURL || user?.photoURL} uid={user?.uid} />
            </NavLink>
          </div>
        </div>
      </header>

      {/* Page content */}
      <main className="app-main mx-auto min-w-0 max-w-7xl pb-[calc(6.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-5 sm:px-6 sm:pb-24 sm:pt-8 lg:px-8">
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <nav aria-label="Primary" ref={bottomNavRef} className="app-bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 pb-[max(0.35rem,env(safe-area-inset-bottom))] sm:hidden">
        <div className="mx-auto flex max-w-md items-stretch justify-around pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-1.5">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              className="nav-pill flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 pb-1 text-[11px] font-semibold text-dusk transition-colors active:opacity-80"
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
