import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeft, BookOpen, Compass, Earth, Luggage, MapPin, Sparkles } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { ButtonLink } from '../components/ui/Button'
import { Card, CardTitle } from '../components/ui/Card'
import { Flag } from '../components/ui/Flag'
import { Eyebrow } from '../components/ui/PageHeader'
import { ErrorState, LoadingState } from '../components/ui/States'
import { CountryIntro } from '../features/explore/CountryIntro'
import { CountryPlaces } from '../features/explore/CountryPlaces'
import { WeatherCard } from '../features/explore/WeatherCard'
import { continentLabel } from '../features/explore/labels'
import { useCountry, usePopularCities } from '../features/explore/queries'
import { ClimateCard, monthShort } from '../features/guides/ClimateCard'
import { EssentialsCard } from '../features/guides/EssentialsCard'
import { TipsCard } from '../features/guides/TipsCard'
import { useClimate, useTimeZone, useEssentials } from '../features/guides/queries'
import { guideTips } from '../features/guides/tips'
import { useTrips } from '../features/trips/queries'
import { useLocalizedTripText } from '../features/trips/useLocalized'
import type { TripSummary } from '../features/trips/types'
import { useI18n } from '../i18n/I18nProvider'
import { api, ApiError } from '../lib/api'
import { formatDate } from '../lib/format'
import { NotFoundPage } from './NotFoundPage'
import { countryParam, tripCountries } from '../features/trips/countries'

/** Link to a destination guide, optionally for one city and highlighting some months. */
export function guideUrl(code: string, place?: { name: string; latlng: [number, number] } | null, months?: number[]) {
  const p = new URLSearchParams()
  if (place) {
    p.set('place', place.name)
    p.set('lat', place.latlng[0].toFixed(4))
    p.set('lng', place.latlng[1].toFixed(4))
  }
  if (months?.length) p.set('months', months.join(','))
  const qs = p.toString()
  return `/guides/${code}${qs ? `?${qs}` : ''}`
}

export const monthsLabel = (months: number[], lang: 'zh' | 'en') => months.map((m) => monthShort(m, lang)).join(lang === 'zh' ? '、' : ', ')

function TripLink({ trip }: { trip: TripSummary }) {
  const { lang } = useI18n()
  const text = useLocalizedTripText(trip.name, trip.destinationName, countryParam(trip))
  return (
    <li>
      <Link to={`/trips/${trip.id}?tab=guide`} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-2.5 hover:border-sage-200 hover:bg-sage-50">
        <span className="min-w-0 truncate text-sm font-bold text-ink">{text.name}</span>
        <span className="shrink-0 text-xs text-ink-soft">
          {formatDate(trip.startDate, lang)} – {formatDate(trip.endDate, lang)}
        </span>
      </Link>
    </li>
  )
}

function CityChips({ code, current, months }: { code: string; current: string | null; months: number[] }) {
  const { t, lang } = useI18n()
  const q = usePopularCities(code)
  const cities = (q.data?.cities ?? []).slice(0, 10)
  const missing = lang === 'zh' ? cities.filter((c) => !c.name.zh).map((c) => c.wikidataId) : []
  const extra = useQuery({
    queryKey: ['item-names', 'zh', missing.join(',')],
    queryFn: () => api<{ names: Record<string, string | null> }>(`/geo/names?ids=${missing.join(',')}&lang=zh`).then((r) => r.names),
    enabled: missing.length > 0,
    staleTime: 86_400_000,
    retry: false,
  })
  if (!cities.length) return null
  return (
    <Card className="p-5">
      <CardTitle icon={<MapPin />}>{t('guide.cityGuides')}</CardTitle>
      <ul className="flex flex-wrap gap-1.5">
        {cities.map((c) => {
          const name = (lang === 'zh' ? (c.name.zh ?? extra.data?.[c.wikidataId] ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? ''
          const on = current === name
          return (
            <li key={c.wikidataId}>
              <Link
                to={guideUrl(code, { name, latlng: c.latlng }, months)}
                className={
                  on
                    ? 'inline-flex items-center gap-1 rounded-full bg-sage-500 px-3 py-1 text-xs font-bold text-white'
                    : 'inline-flex items-center gap-1 rounded-full bg-sage-100 px-3 py-1 text-xs font-bold text-forest-700 hover:bg-sage-200'
                }
              >
                {name}
              </Link>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-[11px] text-muted">{t('guide.cityGuidesHint')}</p>
    </Card>
  )
}

export function GuidePage() {
  const { code = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const { t, lang } = useI18n()
  const cc = code.toUpperCase()
  const q = useCountry(cc)
  const trips = useTrips()
  const essentials = useEssentials(cc)

  const capital = q.data?.media?.capital
  const lat = Number(params.get('lat'))
  const lng = Number(params.get('lng'))
  const cityLatLng: [number, number] | null = params.get('lat') && Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null
  const latlng = cityLatLng ?? capital?.latlng ?? q.data?.country.latlng ?? null
  const countryName = q.data ? (lang === 'zh' ? q.data.country.name.zh : q.data.country.name.en) : ''
  const capitalName = (lang === 'zh' ? capital?.nameZh : capital?.nameEn) ?? q.data?.country.capital[0] ?? countryName
  const place = cityLatLng ? (params.get('place') ?? countryName) : capitalName
  const climate = useClimate(latlng)
  const zone = useTimeZone(latlng)

  const fromUrl = (params.get('months') ?? '')
    .split(',')
    .map(Number)
    .filter((m) => m >= 1 && m <= 12)
  const [chosen, setChosen] = useState<number[]>(fromUrl.length ? fromUrl : [new Date().getMonth() + 1])
  const toggle = (m: number) => {
    const next = chosen.includes(m) ? chosen.filter((x) => x !== m) : [...chosen, m].sort((a, b) => a - b)
    const keep = next.length ? next : [m]
    setChosen(keep)
    const p = new URLSearchParams(params)
    p.set('months', keep.join(','))
    setParams(p, { replace: true })
  }

  if (q.isError && q.error instanceof ApiError && q.error.status === 404) return <NotFoundPage />

  const selectedClimate = (climate.data?.months ?? []).filter((m) => chosen.includes(m.month))
  const tips = guideTips(selectedClimate, essentials.data)
  const myTrips = (trips.data ?? []).filter((x) => tripCountries(x).includes(cc)).sort((a, b) => a.startDate.localeCompare(b.startDate))

  return (
    <Container className="pt-8">
      <Link to="/guides" className="mb-4 inline-flex items-center gap-1 text-[13px] font-bold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> {t('nav.guides')}
      </Link>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        <div className="space-y-5">
          <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <Eyebrow icon={<BookOpen />}>{t('guide.eyebrow')}</Eyebrow>
              <h1 className="mt-3 flex items-center gap-3 text-3xl font-normal text-ink">
                <Flag code={cc} className="!h-6 !w-8" />
                {cityLatLng ? `${place} · ${countryName}` : countryName}
              </h1>
              <p className="mt-1 flex items-center gap-1 text-sm text-ink-soft">
                <Earth className="size-3.5" aria-hidden /> {t(continentLabel[q.data.country.continent])}
                {lang === 'en' && q.data.country.subregion ? ` · ${q.data.country.subregion}` : ''}
              </p>
              <p className="mt-2 max-w-2xl text-xs text-ink-soft">{t('guide.intro')}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <ButtonLink to="/planner" icon={<Sparkles className="size-4" />}>
                {t('guide.planHere')}
              </ButtonLink>
              <ButtonLink to={`/explore/country/${cc}`} variant="secondary" icon={<Compass className="size-4" />}>
                {t('guide.countryPage')}
              </ButtonLink>
            </div>
          </Card>

          <EssentialsCard country={q.data.country} timeZone={zone.isPending ? undefined : (zone.data ?? climate.data?.timezone ?? null)} />

          <div className="grid gap-5 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <ClimateCard latlng={latlng} placeName={place} selected={chosen} onToggle={toggle} />
            </div>
            <div className="lg:col-span-2">
              <TipsCard tips={tips} monthsLabel={monthsLabel(chosen, lang)} />
            </div>
          </div>

          <CityChips code={cc} current={cityLatLng ? place : null} months={chosen} />

          <div className="grid gap-5 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <CountryIntro code={cc} />
            </div>
            <div className="lg:col-span-2">
              <WeatherCard latlng={latlng} placeName={place} />
            </div>
          </div>

          <CountryPlaces code={cc} />

          <Card className="p-5">
            <CardTitle icon={<Luggage />}>{t('guide.yourTrips')}</CardTitle>
            {myTrips.length ? (
              <ul className="space-y-2">
                {myTrips.map((trip) => (
                  <TripLink key={trip.id} trip={trip} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-soft">
                {t('guide.noTrips')}{' '}
                <Link to="/trips/new" className="font-bold underline">
                  {t('guide.newTrip')}
                </Link>
              </p>
            )}
          </Card>
        </div>
      )}
    </Container>
  )
}

