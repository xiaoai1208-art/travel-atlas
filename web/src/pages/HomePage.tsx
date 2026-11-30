import type { ReactNode } from 'react'
import { Camera, Earth, Map as MapIcon, MapPin, Users, Wallet, WandSparkles, Sparkles, Compass } from 'lucide-react'
import { CreditLine } from '../components/ui/CommonsImage'
import { heroImage } from '../content/media'
import { CountryCard } from '../features/explore/CountryCard'
import { useCountries, useCountryMedia } from '../features/explore/queries'
import { Container } from '../components/layout/Container'
import { ButtonLink } from '../components/ui/Button'
import { Card, IconTile } from '../components/ui/Card'
import { Eyebrow, SectionHeading } from '../components/ui/PageHeader'
import { useT } from '../i18n/I18nProvider'
import type { MessageKey } from '../i18n/zh'


function Hero() {
  const t = useT()
  return (
    <section
      className="relative isolate overflow-hidden bg-forest-700"
      style={{
        backgroundImage: `linear-gradient(90deg, rgb(20 32 25 / 0.62) 0%, rgb(20 32 25 / 0.28) 55%, rgb(20 32 25 / 0.05) 100%), url("${heroImage.url}"), linear-gradient(135deg, #7a9c84 0%, #395b46 100%)`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      <Container className="flex min-h-[420px] flex-col justify-center py-16 sm:min-h-[460px]">
        <div className="max-w-xl">
          <Eyebrow icon={<Sparkles />} tone="light">
            {t('home.hero.eyebrow')}
          </Eyebrow>
          <h1 className="mt-5 text-4xl leading-tight font-medium text-white sm:text-[2.75rem]">{t('home.hero.title')}</h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/90">{t('home.hero.subtitle')}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink to="/planner" icon={<WandSparkles className="size-4" />}>
              {t('home.hero.ctaPlan')}
            </ButtonLink>
            <ButtonLink to="/explore" variant="glass" icon={<Earth className="size-4" />}>
              {t('home.hero.ctaExplore')}
            </ButtonLink>
          </div>
        </div>
      </Container>
      <div className="absolute right-3 bottom-2 max-w-[70%]">
        <CreditLine credit={heroImage.credit} tone="light" />
      </div>
    </section>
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
  { icon: <MapIcon />, title: 'home.feature.map.title', body: 'home.feature.map.body' },
  { icon: <Users />, title: 'home.feature.collab.title', body: 'home.feature.collab.body' },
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

export function HomePage() {
  return (
    <>
      <Hero />
      <Features />
      <FeaturedDestinations />
      <Steps />
    </>
  )
}
