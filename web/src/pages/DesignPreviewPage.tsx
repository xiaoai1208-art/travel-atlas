import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { PartyPopper, RotateCw } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button } from '../components/ui/Button'
import { Mascot } from '../components/ui/Mascot'
import { PlanningProgress, type Progress } from '../features/assistant/PlanningProgress'
import { BoardingPass } from '../features/home/BoardingPass'
import { RouteLine } from '../features/trips/RouteStrip'
import { celebrate } from '../lib/celebrate'
import { useI18n } from '../i18n/I18nProvider'

/** The order the planner reports its steps in, for the example: two cities, then the write-up. */
const DEMO: Progress[] = [
  { stage: 'understand' },
  { stage: 'bases' },
  { stage: 'places', city: 'Tokyo', i: 0, n: 2 },
  { stage: 'weather', city: 'Tokyo', i: 0, n: 2 },
  { stage: 'route', city: 'Tokyo', i: 0, n: 2 },
  { stage: 'places', city: 'Kyoto', i: 1, n: 2 },
  { stage: 'weather', city: 'Kyoto', i: 1, n: 2 },
  { stage: 'route', city: 'Kyoto', i: 1, n: 2 },
  { stage: 'food' },
  { stage: 'photos' },
  { stage: 'writing' },
]
const CITY_ZH: Record<string, string> = { Tokyo: '东京', Kyoto: '京都', Seoul: '首尔' }

/** /design-preview: the waiting steps, the countdown card, the route line, the confetti and the mascot. */
export function DesignPreviewPage() {
  const { t, lang } = useI18n()
  const name = (en: string) => (lang === 'zh' ? CITY_ZH[en]! : en)
  const [step, setStep] = useState(0)
  const [replay, setReplay] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setStep((s) => (s + 1) % DEMO.length), 2000)
    return () => clearInterval(id)
  }, [])
  const demo = DEMO[step]!
  const start = new Date()
  start.setDate(start.getDate() + 37)
  const end = new Date(start)
  end.setDate(end.getDate() + 6)
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return (
    <Container className="py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">{t('designPreview.title')}</h1>
        <span className="flex gap-4 text-sm font-bold text-ink-soft">
          <Link to="/decor-preview" className="hover:text-ink">{t('hats.toDecor')}</Link>
        </span>
      </div>
      <p className="mt-1 text-sm text-ink-soft">{t('designPreview.intro')}</p>

      <Section n={1} title={t('designPreview.s1')} body={t('designPreview.s1Body')}>
        <div className="pl-2">
          <PlanningProgress progress={{ ...demo, city: demo.city && name(demo.city) }} seconds={step * 2} />
        </div>
      </Section>

      <Section n={2} title={t('designPreview.s2')} body={t('designPreview.s2Body')}>
        <BoardingPass
          name={lang === 'zh' ? '京都之旅' : 'Kyoto trip'}
          destination={name('Kyoto')}
          startDate={iso(start)}
          endDate={iso(end)}
          travellers={2}
          latlng={[35.01, 135.77]}
          daysToGo={37}
        />
      </Section>

      <Section n={3} title={t('designPreview.s5')} body={t('designPreview.s5Body')}>
        <div key={replay}>
          <RouteLine
            cities={[
              { name: name('Tokyo'), latlng: [35.68, 139.76], days: [1, 2, 3] },
              { name: name('Kyoto'), latlng: [35.01, 135.77], days: [4, 5] },
              { name: name('Seoul'), latlng: [37.57, 126.98], days: [6, 7] },
            ]}
          />
        </div>
        <Button size="sm" variant="secondary" className="mt-3" icon={<RotateCw className="size-4" />} onClick={() => setReplay((x) => x + 1)}>
          {t('designPreview.s5Replay')}
        </Button>
      </Section>

      <Section n={4} title={t('designPreview.s6')} body={t('designPreview.s6Body')}>
        <Button size="sm" icon={<PartyPopper className="size-4" />} onClick={celebrate}>
          {t('designPreview.s6Try')}
        </Button>
      </Section>

      <Section n={5} title={t('designPreview.mascot')} body={t('designPreview.mascotBody')}>
        <div className="grid grid-cols-3 gap-4 text-center text-xs text-ink-soft">
          <figure className="flex flex-col items-center gap-2">
            <Mascot mood="walk" size={64} className="text-ink" />
            <figcaption>{t('state.loading')}</figcaption>
          </figure>
          <figure className="flex flex-col items-center gap-2">
            <Mascot mood="idle" size={64} className="text-ink" />
            <figcaption>{t('trip.emptyTitle')}</figcaption>
          </figure>
          <figure className="flex flex-col items-center gap-2">
            <Mascot mood="lost" size={64} className="text-ink" />
            <figcaption>{t('page.notFound')}</figcaption>
          </figure>
        </div>
      </Section>
    </Container>
  )
}

function Section({ n, title, body, children }: { n: number; title: string; body: string; children: ReactNode }) {
  const { t } = useI18n()
  return (
    <section className="mt-8 border-t border-line pt-6">
      <div className="flex items-baseline gap-2">
        <span className="font-display text-sm font-bold text-muted tabular-nums">{String(n).padStart(2, '0')}</span>
        <h2 className="text-base font-bold text-ink">{title}</h2>
        <span className="rounded-full bg-sage-100 px-2 py-0.5 text-[10px] text-ink-soft">{t('designPreview.example')}</span>
      </div>
      <p className="mt-1 mb-4 text-sm text-ink-soft">{body}</p>
      {children}
    </section>
  )
}
