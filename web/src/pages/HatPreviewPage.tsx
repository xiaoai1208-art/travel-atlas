import { Link } from 'react-router'
import { Container } from '../components/layout/Container'
import { Logo } from '../components/layout/Logo'
import { HAT_KINDS } from '../components/layout/LogoDecor'
import { WINTER_KINDS, festivalDay, isWinter } from '../features/assistant/festive'
import { useI18n } from '../i18n/I18nProvider'

/** Every hat the logo can wear, large and at its real size, with when it shows (winter ones frosted). */
export function HatPreviewPage() {
  const { t } = useI18n()
  const today = festivalDay(new Date())
  return (
    <Container className="py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">{t('hats.title')}</h1>
        <Link to="/decor-preview" className="text-sm font-bold text-ink-soft hover:text-ink">
          {t('hats.toDecor')}
        </Link>
      </div>
      <p className="mt-1 text-sm text-ink-soft">{t('hats.hint')}</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* winter days without a festival: frost only, no hat */}
        <section className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold text-ink">
              {t('hats.winterPlain')}
              {!today && isWinter(new Date()) && <span className="ml-2 rounded-full bg-sage-100 px-2 py-0.5 text-[10px] text-ink-soft">{t('festive.today')}</span>}
            </h2>
            <span className="text-[10px] text-muted">{t('hats.frost')}</span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">{t('hats.winterPlainWhen')}</p>
          <div className="mt-6 flex h-36 items-center justify-center">
            <div style={{ zoom: 3 }}>
              <Logo preview={{ kind: null, winter: true }} markOnly />
            </div>
          </div>
          <div className="mt-2 flex justify-center rounded-xl bg-nav py-3">
            <Logo preview={{ kind: null, winter: true }} />
          </div>
        </section>
        {HAT_KINDS.map((k) => {
          const winter = WINTER_KINDS.includes(k)
          return (
            <section key={k} className="rounded-2xl border border-line bg-surface p-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-bold text-ink">
                  {t(`festive.${k}`)}
                  {k === today && <span className="ml-2 rounded-full bg-sage-100 px-2 py-0.5 text-[10px] text-ink-soft">{t('festive.today')}</span>}
                </h2>
                {winter && <span className="text-[10px] text-muted">{t('hats.frost')}</span>}
              </div>
              <p className="mt-0.5 text-[11px] text-muted">{t(`hatDay.${k}`)}</p>
              {/* large, to see the detail */}
              <div className="mt-6 flex h-36 items-center justify-center">
                <div style={{ zoom: 3 }}>
                  <Logo preview={{ kind: k, winter }} markOnly />
                </div>
              </div>
              {/* real size, as in the top bar */}
              <div className="mt-2 flex justify-center rounded-xl bg-nav py-3">
                <Logo preview={{ kind: k, winter }} />
              </div>
            </section>
          )
        })}
      </div>
    </Container>
  )
}
