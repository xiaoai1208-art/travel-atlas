import type { ReactNode } from 'react'
import { BookOpen, CalendarDays, Camera, ChevronRight, Earth, FileText, LogIn, MapPin, UserPlus, Users, Wallet, WandSparkles, Sparkles, Compass } from 'lucide-react'
import { HeroSlides } from '../features/home/HeroSlides'
import { BoardingPass } from '../features/home/BoardingPass'
import { CountryCard } from '../features/explore/CountryCard'
import { useCountries, useCountryMedia } from '../features/explore/queries'
import { Container } from '../components/layout/Container'
import { ButtonLink } from '../components/ui/Button'
import { Card, IconTile } from '../components/ui/Card'
import { Eyebrow, SectionHeading } from '../components/ui/PageHeader'
import { useI18n, useT } from '../i18n/I18nProvider'
import { Link } from 'react-router'
import { tripCountdown, tripPhase } from '../features/trips/phase'
import { useTrips } from '../features/trips/queries'
import { useLocalizedTripText } from '../features/trips/useLocalized'
import { formatDateRange } from '../lib/format'
import type { MessageKey } from '../i18n/zh'
import { useMe } from '../features/auth/queries'
import { countryParam } from '../features/trips/countries'


function Hero({ guest = false }: { guest?: boolean }) {
  const t = useT()
  return (
    <HeroSlides>
      <Container className="flex min-h-[460px] flex-col justify-center pt-16 pb-24 sm:min-h-[520px]">
        <div className="max-w-xl">
          <Eyebrow icon={<Sparkles />} tone="light">
            {t('home.hero.eyebrow')}
          </Eyebrow>
          <h1 className="mt-5 text-4xl leading-tight font-medium text-white drop-shadow-sm sm:text-[2.75rem]">{t('home.hero.title')}</h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/90 drop-shadow-sm">{t('home.hero.subtitle')}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            {guest ? (
              <>
                <ButtonLink to="/signup" icon={<UserPlus className="size-4" />}>
                  {t('home.hero.ctaSignup')}
                </ButtonLink>
                <ButtonLink to="/login" variant="glass" icon={<LogIn className="size-4" />}>
                  {t('auth.login.cta')}
                </ButtonLink>
              </>
            ) : (
              <>
                <ButtonLink to="/planner" icon={<WandSparkles className="size-4" />}>
                  {t('home.hero.ctaPlan')}
                </ButtonLink>
                <ButtonLink to="/explore" variant="glass" icon={<Earth className="size-4" />}>
                  {t('home.hero.ctaExplore')}
                </ButtonLink>
              </>
            )}
          </div>
        </div>
      </Container>
    </HeroSlides>
  )
}

const FEATURED = ['MY', 'JP', 'FR', 'IT', 'CN', 'GB']

function FeaturedDestinations() {
  const t = useT()
  const countriesQ = useCountries()
  const mediaQ = useCountryMedia()
  const list = FEATURED.map((code) => countriesQ.data?.countries.find((c) => c.code === code)).filter((c) => c !== undefined)
  if (countriesQ.isError || list.length === 0) return null
  return (
    <section className="bg-sage-100 py-16 sm:py-20">
      <Container>
        <SectionHeading eyebrow={t('home.featured.eyebrow')} eyebrowIcon={<MapPin />} title={t('home.featured.title')} description={t('home.featured.subtitle')} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((c) => (
            <CountryCard key={c.code} country={c} media={mediaQ.data?.media[c.code]} landmark={mediaQ.data?.landmarks[c.code]} />
          ))}
        </div>
        <div className="mt-8 flex justify-center">
          <ButtonLink to="/explore">{t('home.featured.cta')}</ButtonLink>
        </div>
      </Container>
    </section>
  )
}

const features: Array<{ icon: ReactNode; title: MessageKey; body: MessageKey }> = [
  { icon: <Earth />, title: 'home.feature.explore.title', body: 'home.feature.explore.body' },
  { icon: <WandSparkles />, title: 'home.feature.planner.title', body: 'home.feature.planner.body' },
  { icon: <Users />, title: 'home.feature.share.title', body: 'home.feature.share.body' },
  { icon: <BookOpen />, title: 'home.feature.guides.title', body: 'home.feature.guides.body' },
  { icon: <Wallet />, title: 'home.feature.budget.title', body: 'home.feature.budget.body' },
  { icon: <Camera />, title: 'home.feature.memories.title', body: 'home.feature.memories.body' },
]

function Features() {
  const t = useT()
  return (
    <section className="py-16 sm:py-20">
      <Container>
        <SectionHeading
          eyebrow={t('home.features.eyebrow')}
          eyebrowIcon={<Compass />}
          title={t('home.features.title')}
          description={t('home.features.subtitle')}
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <Card key={f.title} className="p-5 transition-shadow hover:shadow-pop">
              <IconTile>{f.icon}</IconTile>
              <h3 className="mt-4 text-[15px] font-medium text-ink">{t(f.title)}</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">{t(f.body)}</p>
            </Card>
          ))}
        </div>
      </Container>
    </section>
  )
}

const steps: Array<{ title: MessageKey; body: MessageKey }> = [
  { title: 'home.step1.title', body: 'home.step1.body' },
  { title: 'home.step2.title', body: 'home.step2.body' },
  { title: 'home.step3.title', body: 'home.step3.body' },
]

function Steps() {
  const t = useT()
  return (
    <section className="py-16">
      <Container>
        <h2 className="mb-9 text-center text-2xl font-normal text-ink sm:text-[1.75rem]">{t('home.steps.title')}</h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title}>
              <Card className="flex h-full gap-4 p-5">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-sage-500 text-sm font-bold text-white">
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-[15px] font-medium text-ink">{t(s.title)}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">{t(s.body)}</p>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  )
}

/** For someone with trips: the next (or current) one, one tap away. */
function NextTrip() {
  const { t, lang } = useI18n()
  const trips = useTrips()
  const next = [...(trips.data ?? [])].filter((x) => tripPhase(x) !== 'completed').sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  const text = useLocalizedTripText(next?.name ?? '', next?.destinationName ?? '', countryParam(next))
  if (!next) return null
  const cd = tripCountdown(next)
  // Not started yet: the trip as a boarding pass with the days to go and the usual weather there.
  if (tripPhase(next) === 'planning')
    return (
      <Container className="-mt-10 relative z-10">
        <BoardingPass
          name={text.name}
          destination={text.destination}
          startDate={next.startDate}
          endDate={next.endDate}
          travellers={next.travellers}
          latlng={next.latlng}
          daysToGo={cd.n}
          actions={
            <>
              <ButtonLink to={`/trips/${next.id}`} size="sm" icon={<ChevronRight className="size-4" />}>
                {t('home.next.open')}
              </ButtonLink>
              <ButtonLink to={`/trips/${next.id}?tab=guide`} size="sm" variant="secondary" icon={<BookOpen className="size-4" />}>
                {t('nav.guides')}
              </ButtonLink>
              <ButtonLink to={`/trips/${next.id}/handbook`} size="sm" variant="secondary" icon={<FileText className="size-4" />}>
                {t('nav.handbook')}
              </ButtonLink>
            </>
          }
        />
      </Container>
    )
  return (
    <Container className="-mt-10 relative z-10">
      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="text-[11px] font-bold tracking-wide text-sage-500 uppercase">{t(tripPhase(next) === 'ongoing' ? 'home.next.ongoing' : 'home.next.title')}</div>
          <Link to={`/trips/${next.id}`} className="mt-1 block truncate text-xl font-medium text-ink hover:underline">
            {text.name}
          </Link>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3.5" aria-hidden /> {formatDateRange(next.startDate, next.endDate, lang)}
            </span>
            <span className="font-bold text-forest-700">{t(cd.key, { n: cd.n, total: cd.total ?? 0 })}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink to={`/trips/${next.id}`} size="sm" icon={<ChevronRight className="size-4" />}>
            {t('home.next.open')}
          </ButtonLink>
          <ButtonLink to={`/trips/${next.id}?tab=guide`} size="sm" variant="secondary" icon={<BookOpen className="size-4" />}>
            {t('nav.guides')}
          </ButtonLink>
          <ButtonLink to={`/trips/${next.id}/handbook`} size="sm" variant="secondary" icon={<FileText className="size-4" />}>
            {t('nav.handbook')}
          </ButtonLink>
        </div>
      </Card>
    </Container>
  )
}

export function HomePage() {
  const me = useMe()
  if (me.isPending) return null
  // Signed out: a welcome page (nothing here needs an account or calls the data providers).
  if (!me.data?.user) {
    return (
      <>
        <Hero guest />
        <Features />
        <Steps />
      </>
    )
  }
  return (
    <>
      <Hero />
      <NextTrip />
      <Features />
      <FeaturedDestinations />
      <Steps />
    </>
  )
}
