import { Link } from 'react-router'
import { useT } from '../../i18n/I18nProvider'
import { Container } from './Container'
import { Logo } from './Logo'
import { footerExplore, footerManage } from './navigation'
import type { NavItem } from './navigation'

function Column({ title, items }: { title: string; items: NavItem[] }) {
  const t = useT()
  return (
    <div>
      <h3 className="mb-3 text-[13px] font-bold text-white/90">{title}</h3>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.to}>
            <Link to={item.to} className="text-[13px] font-medium text-white/85 transition-colors hover:text-white">
              {t(item.label)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Footer() {
  const t = useT()
  return (
    <footer className="mt-20 bg-forest-700 text-white">
      <Container className="grid gap-10 py-12 sm:grid-cols-3">
        <div>
          <Logo inverted />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/85">{t('app.tagline')}</p>
        </div>
        <Column title={t('footer.explore')} items={footerExplore} />
        <Column title={t('footer.manage')} items={footerManage} />
      </Container>
      <Container>
        <div className="flex flex-col gap-1 border-t border-white/15 py-5 text-xs text-white/70 sm:flex-row sm:justify-between">
          <span>{t('footer.rights', { year: new Date().getFullYear() })}</span>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="hover:text-white">
            {t('footer.attribution')}
          </a>
        </div>
      </Container>
    </footer>
  )
}
