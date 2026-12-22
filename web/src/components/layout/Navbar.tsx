import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { ChevronDown, LogOut, Menu, UserRound, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useT } from '../../i18n/I18nProvider'
import { Container } from './Container'
import { Logo } from './Logo'
import { LanguageToggle } from './LanguageToggle'
import { ThemeToggle } from './ThemeToggle'
import { moreNav, primaryNav } from './navigation'
import { buttonClasses } from '../ui/Button'
import { useLogout, useMe } from '../../features/auth/queries'
import type { User } from '../../features/auth/queries'

const linkBase = 'rounded-lg px-3 py-1.5 text-[13px] font-bold transition-colors'

function MoreMenu() {
  const t = useT()
  const isAdmin = useMe().data?.user?.isAdmin ?? false
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  const active = moreNav.some((n) => pathname.startsWith(n.to))

  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(linkBase, 'inline-flex items-center gap-1', open || active ? 'bg-sage-100 text-ink' : 'text-ink hover:bg-sage-100')}
      >
        {t('nav.more')}
        <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-full z-50 mt-2 w-44 rounded-card border border-line bg-surface p-1.5 shadow-pop">
          {moreNav.filter((n) => !n.adminOnly || isAdmin).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              role="menuitem"
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cn('block rounded-lg px-3 py-2 text-[13px] font-bold', isActive ? 'bg-sage-100 text-ink' : 'text-ink hover:bg-sage-50')
              }
            >
              {t(item.label)}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  )
}

function initials(name: string) {
  const s = name.trim()
  if (!s) return '?'
  return /[\u3400-\u9fff]/.test(s[0]) ? s[0] : s[0].toUpperCase()
}

/** Signed-in person: avatar with their initial, opening account settings and sign-out. */
function UserMenu({ user }: { user: User }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const logout = useLogout()
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('auth.menu', { name: user.name })}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex size-9 items-center justify-center rounded-full bg-sage-500 text-sm font-bold text-white shadow-button hover:bg-sage-600"
      >
        {initials(user.name)}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-card border border-line bg-surface p-1.5 shadow-pop">
          <div className="px-3 py-2">
            <div className="truncate text-[13px] font-bold text-ink">{user.name}</div>
            <div className="truncate text-xs text-ink-soft">{user.email}</div>
          </div>
          <div className="my-1 border-t border-line" />
          <Link to="/account" role="menuitem" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-bold text-ink hover:bg-sage-50">
            <UserRound className="size-4" aria-hidden /> {t('account.title')}
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/', { replace: true }) })}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-bold text-ink hover:bg-sage-50"
          >
            <LogOut className="size-4" aria-hidden /> {t('auth.logout')}
          </button>
        </div>
      )}
    </div>
  )
}

function GuestActions({ className }: { className?: string }) {
  const t = useT()
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Link to="/login" className={buttonClasses('ghost', 'sm')}>
        {t('auth.login.cta')}
      </Link>
      <span className="hidden sm:inline-flex">
        <Link to="/signup" className={buttonClasses('primary', 'sm')}>
          {t('auth.signup.cta')}
        </Link>
      </span>
    </div>
  )
}

function MobileMenu({ onClose }: { onClose: () => void }) {
  const t = useT()
  const isAdmin = useMe().data?.user?.isAdmin ?? false
  return (
    <div className="border-t border-line bg-nav lg:hidden">
      <Container className="flex flex-col gap-1 py-3">
        {[...primaryNav, ...moreNav.filter((n) => !n.adminOnly || isAdmin), { to: '/account', label: 'account.title' as const }].map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onClose}
            className={({ isActive }) => cn(linkBase, 'py-2.5', isActive ? 'bg-sage-100 text-ink' : 'text-ink hover:bg-sage-50')}
          >
            {t(item.label)}
          </NavLink>
        ))}
        <div className="flex items-center gap-2 pt-2">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </Container>
    </div>
  )
}

export function Navbar() {
  const t = useT()
  const [mobileOpen, setMobileOpen] = useState(false)
  const me = useMe()
  const user = me.data?.user ?? null

  // Signed out: just the logo, language and sign-in / sign-up.
  if (!user) {
    return (
      <header className="sticky top-0 z-40 border-b border-line bg-nav/90 backdrop-blur-md">
        <Container className="flex h-14 items-center justify-between gap-3">
          <Link to="/" aria-label="Travel Atlas" className="shrink-0">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle />
            {!me.isPending && <GuestActions />}
          </div>
        </Container>
      </header>
    )
  }

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-nav/90 backdrop-blur-md">
      <Container className="flex h-14 items-center justify-between gap-4">
        <Link to="/" aria-label="Travel Atlas" className="shrink-0">
          <Logo />
        </Link>

        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {primaryNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => cn(linkBase, isActive && item.to !== '/' ? 'bg-sage-100 text-ink' : 'text-ink hover:bg-sage-100')}
            >
              {t(item.label)}
            </NavLink>
          ))}
          <MoreMenu />
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-2 lg:flex">
            <LanguageToggle />
            <ThemeToggle />
          </div>
          <UserMenu user={user} />
          <button
            type="button"
            className="inline-flex size-9 items-center justify-center rounded-lg text-ink hover:bg-sage-100 lg:hidden"
            aria-label={mobileOpen ? t('nav.closeMenu') : t('nav.openMenu')}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </Container>
      {mobileOpen && <MobileMenu onClose={() => setMobileOpen(false)} />}
    </header>
  )
}
