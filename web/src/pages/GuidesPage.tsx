import { useDeferredValue, useState } from 'react'
import { Link } from 'react-router'
import { BookOpen, CalendarDays, ChevronRight, Luggage, MapPin, Search } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Button } from '../components/ui/Button'
import { Card, CardTitle } from '../components/ui/Card'
import { Flag } from '../components/ui/Flag'
import { PageHeader } from '../components/ui/PageHeader'
import { SmartImage } from '../components/ui/SmartImage'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { useCountries, useCountryMedia } from '../features/explore/queries'
import type { Country } from '../features/explore/types'
import { foldText } from '../features/places/normalize'
import { usePlaceSearch } from '../features/places/queries'
import { tripMonths } from '../features/guides/tips'
import { tripPhase } from '../features/trips/phase'
import { useTrips } from '../features/trips/queries'
import type { TripSummary } from '../features/trips/types'
import { useLocalizedTripText } from '../features/trips/useLocalized'
import { useI18n } from '../i18n/I18nProvider'
import { formatDate } from '../lib/format'
import { guideUrl, monthsLabel } from './GuidePage'

function matches(c: Country, q: string, capitalZh: string | null | undefined) {
  const hay = foldText([c.name.en, c.name.zh, c.name.officialEn, c.name.officialZh, c.code, c.cca3, ...c.capital, capitalZh ?? ''].join(' '))
  return hay.includes(q)
}

/** One card per trip: the guide for that trip's city and months. */
function TripGuideCard({ trip }: { trip: TripSummary }) {
  const { t, lang } = useI18n()
  const media = useCountryMedia()
  const text = useLocalizedTripText(trip.name, trip.destinationName, trip.countryCode)
  const months = tripMonths(trip.startDate, trip.endDate)
  const city = text.destination.split(' · ')[0] ?? text.destination
  const landmark = trip.countryCode ? media.data?.landmarks[trip.countryCode] : null
  return (
    <li>
      <Link
        to={guideUrl(trip.countryCode!, trip.latlng ? { name: city, latlng: trip.latlng } : null, months)}
        className="group block overflow-hidden rounded-card border border-line bg-surface shadow-card hover:border-sage-200"
      >
        <SmartImage variant="card" image={landmark?.image ?? null} alt={city} fallback={<Flag code={trip.countryCode!} className="!h-10 !w-14" />} />
        <div className="p-4">
          <div className="flex items-center gap-2 text-lg font-medium text-ink">
            <Flag code={trip.countryCode!} className="!h-4 !w-6" />
            <span className="min-w-0 truncate">{city}</span>
          </div>
          <p className="mt-1 truncate text-xs text-ink-soft">{text.name}</p>
          <p className="mt-1 flex items-center gap-1 text-xs text-ink-soft">
            <CalendarDays className="size-3.5" aria-hidden /> {formatDate(trip.startDate, lang)} – {formatDate(trip.endDate, lang)} · {monthsLabel(months, lang)}
          </p>
          <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-forest-700">
            {t('guides.open')} <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        </div>
      </Link>
    </li>
  )
}

function CityResults({ q }: { q: string }) {
  const { t, lang } = useI18n()
  const search = usePlaceSearch(q, lang)
  return (
    <div className="mt-4">
      <h3 className="mb-2 text-xs font-bold text-ink-soft">{t('guides.placesTitle', { q })}</h3>
      {search.isPending ? (
        <LoadingState label={t('explore.placesLoading')} />
      ) : search.isError ? (
        <ErrorState message={search.error.message} onRetry={() => search.refetch()} />
      ) : search.data.filter((p) => p.countryCode).length === 0 ? (
        <p className="text-sm text-muted">{t('explore.placesNone')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {search.data
            .filter((p) => p.countryCode)
            .map((p) => (
              <li key={`${p.osmType}${p.osmId}`}>
                <Link to={guideUrl(p.countryCode!, { name: p.name, latlng: p.latlng })} className="group flex items-center gap-3 py-2.5 hover:bg-sage-50">
                  <Flag code={p.countryCode!} className="!h-4 !w-6 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-ink">{p.name}</div>
                    <div className="truncate text-[11px] text-muted">{p.displayName}</div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted group-hover:text-ink" aria-hidden />
                </Link>
              </li>
            ))}
        </ul>
      )}
    </div>
  )
}

export function GuidesPage() {
  const { t, lang } = useI18n()
  const trips = useTrips()
  const countries = useCountries()
  const media = useCountryMedia()
  const [query, setQuery] = useState('')
  const [placeQ, setPlaceQ] = useState('')
  const q = useDeferredValue(foldText(query.trim()))

  const tripCards = (trips.data ?? [])
    .filter((x) => x.countryCode && tripPhase(x) !== 'completed')
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
  const past: TripSummary[] = []
  for (const x of trips.data ?? []) if (x.countryCode && tripPhase(x) === 'completed' && !past.some((p) => p.countryCode === x.countryCode)) past.push(x)
  const found = q.length >= 1 ? (countries.data?.countries ?? []).filter((c) => matches(c, q, media.data?.media[c.code]?.capital?.nameZh)).slice(0, 18) : []

  return (
    <Container>
      <PageHeader eyebrow={t('nav.guides')} eyebrowIcon={<BookOpen />} title={t('guides.title')} description={t('guides.description')} />

      <Card className="mb-6 p-5">
        <label htmlFor="guide-search" className="mb-1.5 block text-xs font-bold text-ink">
          {t('guides.searchLabel')}
        </label>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault()
            if (query.trim().length >= 2) setPlaceQ(query.trim())
          }}
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              id="guide-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('guides.searchPlaceholder')}
              className="field-control !rounded-full pl-9"
            />
          </div>
          <Button type="submit" variant="secondary" icon={<MapPin className="size-4" />} disabled={query.trim().length < 2}>
            {t('guides.searchCities')}
          </Button>
        </form>
        <p className="mt-1.5 text-[11px] text-muted">{t('guides.searchHint')}</p>
        {found.length > 0 && (
          <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {found.map((c) => (
              <li key={c.code}>
                <Link to={guideUrl(c.code)} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-medium text-ink hover:border-sage-200 hover:bg-sage-50">
                  <Flag code={c.code} className="!h-4 !w-6 shrink-0" />
                  <span className="min-w-0 truncate">{lang === 'zh' ? c.name.zh : c.name.en}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {placeQ && <CityResults q={placeQ} />}
      </Card>

      <section className="mb-6">
        <CardTitle icon={<Luggage />}>{t('guides.yourDestinations')}</CardTitle>
        {trips.isPending ? (
          <LoadingState />
        ) : tripCards.length === 0 ? (
          <Card>
            <EmptyState icon={<BookOpen />} title={t('guides.noTripsTitle')} description={t('guides.noTripsBody')} />
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tripCards.map((trip) => (
              <TripGuideCard key={trip.id} trip={trip} />
            ))}
          </ul>
        )}
      </section>

      {past.length > 0 && (
        <section className="mb-6">
          <CardTitle icon={<CalendarDays />}>{t('guides.visited')}</CardTitle>
          <ul className="flex flex-wrap gap-1.5">
            {past.map((x) => {
              const c = countries.data?.countries.find((k) => k.code === x.countryCode)
              return (
                <li key={x.countryCode}>
                  <Link to={guideUrl(x.countryCode!)} className="inline-flex items-center gap-1.5 rounded-full bg-sage-100 px-3 py-1 text-xs font-bold text-forest-700 hover:bg-sage-200">
                    <Flag code={x.countryCode!} className="!h-3 !w-4" /> {c ? (lang === 'zh' ? c.name.zh : c.name.en) : x.countryCode}
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <Card className="p-5">
        <CardTitle icon={<BookOpen />}>{t('guides.whatsInside')}</CardTitle>
        <ul className="grid gap-2 text-sm text-ink-soft sm:grid-cols-2">
          {(['guides.inside.essentials', 'guides.inside.climate', 'guides.inside.tips', 'guides.inside.places'] as const).map((k) => (
            <li key={k} className="rounded-xl bg-sage-50 px-3.5 py-2.5">
              {t(k)}
            </li>
          ))}
        </ul>
      </Card>
    </Container>
  )
}
