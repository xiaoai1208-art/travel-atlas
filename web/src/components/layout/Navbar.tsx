import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { ChevronDown, Menu, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useT } from '../../i18n/I18nProvider'
import { Container } from './Container'
import { Logo } from './Logo'
import { LanguageToggle } from './LanguageToggle'
import { moreNav, primaryNav } from './navigation'

const linkBase = 'rounded-lg px-3 py-1.5 text-[13px] font-bold transition-colors'

function MoreMenu() {
  const t = useT()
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
          {moreNav.map((item) => (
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

function MobileMenu({ onClose }: { onClose: () => void }) {
  const t = useT()
  return (
    <div className="border-t border-line bg-nav lg:hidden">
      <Container className="flex flex-col gap-1 py-3">
        {[...primaryNav, ...moreNav].map((item) => (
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
        <div className="pt-2">
          <LanguageToggle />
        </div>
      </Container>
    </div>
  )
}

export function Navbar() {
  const t = useT()
  const [mobileOpen, setMobileOpen] = useState(false)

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

        <div className="hidden lg:block">
          <LanguageToggle />
        </div>

        <button
          type="button"
          className="inline-flex size-9 items-center justify-center rounded-lg text-ink hover:bg-sage-100 lg:hidden"
          aria-label={mobileOpen ? t('nav.closeMenu') : t('nav.openMenu')}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((v) => !v)}
        >
          {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </Container>
      {mobileOpen && <MobileMenu onClose={() => setMobileOpen(false)} />}
    </header>
  )
}
