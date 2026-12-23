import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Landmark, MapPin, Plus } from 'lucide-react'
import { Card, CardTitle } from '../../components/ui/Card'
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States'
import { ButtonLink } from '../../components/ui/Button'
import { useI18n } from '../../i18n/I18nProvider'
import type { Lang } from '../../i18n/I18nProvider'
import { formatDate } from '../../lib/format'
import { useCountry } from '../explore/queries'
import { haversineKm } from '../../lib/geo'
import { NearbyPanel } from '../places/NearbyPanel'
import { AttractionCard, descOf, nameOf } from '../places/PlaceCards'
import { cuisineLabel, poiType, readableHours } from '../places/poiLabels'
import { areaPlacesQuery, areaTarget, poisQuery, useAreaPlaces } from '../places/queries'
import type { PlaceTarget } from '../places/queries'
import type { Poi } from '../places/types'
import type { Place } from '../planner/types'
import { useAddActivity } from './queries'
import { slotForNew } from './timing'
import { useLocalizedTripText } from './useLocalized'
import type { ActivityInput, TripDetail } from './types'
import { countryParam, tripCountries } from './countries'
import { cityMovedTo } from './tripCities'

type Area = { key: string; label: string; target: PlaceTarget; days: number[] }


/**
 * Where to look for places: the trip's city, else the country's capital; plus the area of any day
 * whose activities are far from it (multi-city trips).
 */
function useAreas(trip: TripDetail): { areas: Area[]; loading: boolean } {
  const { t, lang } = useI18n()
  const country = useCountry(trip.countryCode ?? '')
  const shown = useLocalizedTripText(trip.name, trip.destinationName, countryParam(trip))
  const capital = country.data?.media?.capital
  const centre = trip.latlng ?? capital?.latlng ?? null
  if (!centre) return { areas: [], loading: !!trip.countryCode && country.isPending }
  // Multi-city trips made by the planner are named "A · B · C": the stored point is the first city.
  const first = (trip.cityName ?? trip.destinationName).split(' · ')[0]
  const name = trip.latlng ? first : ((lang === 'zh' ? capital?.nameZh : capital?.nameEn) ?? first)
  // Shown in the reader's language; the lookup keeps the stored name.
  const label0 = trip.latlng ? (shown.destination.split(' · ')[0] ?? first) : name
  const groups: Array<{ centre: [number, number]; days: number[] }> = [{ centre, days: [] }]
  for (const day of trip.days) {
    const pts = day.activities.map((a) => a.latlng).filter((p): p is [number, number] => !!p)
    if (pts.length === 0) continue
    const c: [number, number] = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]
    const g = groups.find((x) => haversineKm(x.centre, c) < 25)
    if (g) g.days.push(day.dayIndex + 1)
    else groups.push({ centre: c, days: [day.dayIndex + 1] })
  }
  // Multi-city trips: name each area after its city (the trip's "A · B · C" in day order, else the
  // planner's "前往 B" entry), and only fall back to "around days 4–6".
  const cityNames = shown.destination.split(' · ').map((x) => x.trim()).filter(Boolean)
  const areas = groups.map((g, i): Area => {
    const span = g.days.length > 1 ? `${g.days[0]}–${g.days[g.days.length - 1]}` : String(g.days[0] ?? '')
    const named = cityNames.length === groups.length ? cityNames[i] : cityMovedTo(trip, g.days)
    const label = i === 0 ? label0 : named ? `${named} · ${t('trip.places.dayArea', { n: span })}` : t('trip.places.dayArea', { n: span })
    return { key: i === 0 ? 'main' : `area${i}`, label, days: g.days, target: areaTarget({
        latlng: g.centre,
        radiusKm: 5,
        name: i === 0 ? name : trip.destinationName,
        // Another day's area may be in another country of the trip: only the first area is surely in the main one.
        countryCode: i === 0 || tripCountries(trip).length <= 1 ? trip.countryCode : null,
      }) }
  })
  return { areas, loading: false }
}

/**
 * Start the slow first lookups for the trip's main area as soon as the trip is opened, so the
 * sights / food tabs (and the handbook cover) are usually ready by the time they are clicked.
 */
export function usePrefetchTripArea(trip: TripDetail | undefined) {
  const qc = useQueryClient()
  const { lang } = useI18n()
  useEffect(() => {
    if (!trip?.latlng) return
    const name = (trip.cityName ?? trip.destinationName).split(' · ')[0]
    const target = areaTarget({ latlng: trip.latlng, radiusKm: 5, name, countryCode: trip.countryCode })
    void qc.prefetchQuery(areaPlacesQuery(target))
    void qc.prefetchQuery(poisQuery(target, 'food', lang))
  }, [qc, lang, trip?.id, trip?.latlng, trip?.cityName, trip?.destinationName, trip?.countryCode])
}

function addedOn(trip: TripDetail, externalId: string): number | null {
  for (const d of trip.days) if (d.activities.some((a) => a.externalId === externalId)) return d.dayIndex + 1
  return null
}

/** Day picker + add button; shows where the place already is when it is in the itinerary. */
function AddToDay({ trip, externalId, build, days }: { trip: TripDetail; externalId: string; build: () => ActivityInput; days?: number[] }) {
  const { t, lang } = useI18n()
  const add = useAddActivity(trip.id)
  // Start on the first day spent in the area being browsed (a Da Nang hotel goes on a Da Nang day).
  const [dayId, setDayId] = useState((days?.length ? trip.days[days[0]! - 1]?.id : undefined) ?? trip.days[0]?.id ?? '')
  const already = addedOn(trip, externalId)
  if (already !== null) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sage-100 px-2 py-1 text-[11px] font-bold text-forest-700">
        <Check className="size-3" aria-hidden /> {t('trip.places.added', { n: already })}
      </span>
    )
  }
  return (
    <div className="flex items-center gap-1">
      <select
        value={dayId}
        onChange={(e) => setDayId(e.target.value)}
        aria-label={t('trip.places.chooseDay')}
        className="h-8 max-w-28 rounded-full border border-line bg-surface px-2 text-[11px] text-ink"
      >
        {trip.days.map((d) => (
          <option key={d.id} value={d.id}>
            {t('trip.dayN', { n: d.dayIndex + 1 })} · {formatDate(d.date, lang)}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={add.isPending || !dayId}
        onClick={() => {
          // Slot it in before dinner when it fits (else at the end), with a start time, so the day stays in order.
          const day = trip.days.find((d) => d.id === dayId)
          const input = build()
          // A stay (no duration) is not a timed stop.
          const slot = day && input.durationMin != null ? slotForNew(day.activities, input.durationMin) : null
          // The server puts a timed activity where its time belongs in the day.
          add.mutate({ dayId, input: slot ? { ...input, startTime: slot.startTime } : input })
        }}
        className="inline-flex h-8 items-center gap-1 rounded-full bg-sage-500 px-3 text-[11px] font-bold text-white hover:bg-sage-600 disabled:opacity-55"
      >
        <Plus className="size-3.5" aria-hidden /> {t('trip.places.add')}
      </button>
    </div>
  )
}

function fromWikidata(p: Place, lang: Lang, hoursNote: string): ActivityInput {
  return {
    title: nameOf(p, lang),
    placeName: nameOf(p, lang),
    address: p.address,
    latlng: p.latlng,
    description: descOf(p, lang) ?? '',
    imageUrl: p.image?.url || null,
    imageAttribution: p.image ? [p.image.author, p.image.licence, 'Wikimedia Commons'].filter(Boolean).join(' · ') : null,
    durationMin: p.visitMin,
    durationProvenance: 'estimated',
    costProvenance: 'unavailable',
    info: hoursNote,
    notes: '',
    sourceProvider: 'wikidata',
    sourceUrl: p.sourceUrl,
    externalId: p.id,
  }
}

function fromPoi(p: Poi, lang: Lang, t: ReturnType<typeof useI18n>['t']): ActivityInput {
  const type = poiType(p, lang)
  const bits = [type, ...p.cuisine.slice(0, 3).map((c) => cuisineLabel(c, lang))].filter(Boolean)
  return {
    title: p.kind === 'stay' ? t('trip.places.stayTitle', { name: p.name }) : p.name,
    placeName: p.name,
    address: p.address,
    latlng: p.latlng,
    description: bits.join(' · '),
    durationMin: p.kind === 'stay' ? null : p.kind === 'sights' ? 60 : p.kind === 'cafe' ? 45 : 75,
    durationProvenance: p.kind === 'stay' ? 'unavailable' : 'estimated',
    costProvenance: 'unavailable',
    // Hours, phone and website are the app's facts (read-only); the notes field stays empty for the traveller.
    info: [
      p.openingHours ? t('planner.plan.mealHoursOsm', { hours: readableHours(p.openingHours, lang) }) : p.kind === 'stay' ? '' : t('nearby.hoursUnavailable'),
      p.phone ? `☎ ${p.phone}` : '',
      p.website ?? '',
    ]
      .filter(Boolean)
      .join('\n'),
    notes: '',
    // Sights are stops (numbered, on the day's map); food and cafés are meals.
    sourceProvider: p.kind === 'sights' ? 'geoapify:sight' : 'geoapify',
    sourceUrl: p.osmUrl,
    externalId: `geo:${p.id}`,
  }
}

function AreaChips({ areas, value, onChange }: { areas: Area[]; value: string; onChange: (k: string) => void }) {
  const { t } = useI18n()
  if (areas.length < 2) return null
  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5" role="group" aria-label={t('trip.places.area')}>
      <span className="text-[11px] font-bold text-ink-soft">{t('trip.places.area')}</span>
      {areas.map((a) => (
        <button
          key={a.key}
          type="button"
          onClick={() => onChange(a.key)}
          aria-pressed={a.key === value}
          className={a.key === value ? 'rounded-full bg-sage-500 px-3 py-1 text-xs font-bold text-white' : 'rounded-full bg-sage-100 px-3 py-1 text-xs font-bold text-forest-700 hover:bg-sage-200'}
        >
          <MapPin className="mr-0.5 inline size-3" aria-hidden />
          {a.label}
        </button>
      ))}
    </div>
  )
}

function NoArea({ trip }: { trip: TripDetail }) {
  const { t } = useI18n()
  return (
    <Card>
      <EmptyState
        icon={<MapPin />}
        title={t('trip.places.noArea')}
        description={t('trip.places.noAreaBody')}
        action={<ButtonLink to={`/trips/${trip.id}/edit`}>{t('trip.edit')}</ButtonLink>}
      />
    </Card>
  )
}

function WikidataSights({ trip, target, days }: { trip: TripDetail; target: PlaceTarget; days: number[] }) {
  const { t, lang } = useI18n()
  const q = useAreaPlaces(target)
  return (
    <Card className="p-5">
      <CardTitle icon={<Landmark />}>{t('place.attractions')}</CardTitle>
      {q.isPending ? (
        <LoadingState slow label={t('place.attractionsLoading')} />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : q.data.attractions.length === 0 ? (
        <p className="text-sm text-muted">{t('place.noAttractions')}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.attractions.map((p) => (
            <AttractionCard key={p.id} p={p} action={<AddToDay trip={trip} externalId={p.id} days={days} build={() => fromWikidata(p, lang, t('trip.places.hoursUnverified'))} />} />
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-muted">{t('place.attractionsSource')}</p>
    </Card>
  )
}

/** The trip's 景点 / 美食 / 住宿 tabs: real places around the destination, one click to add to a day. */
export function TripPlaces({ trip, mode }: { trip: TripDetail; mode: 'places' | 'food' | 'stay' }) {
  const { t, lang } = useI18n()
  const { areas, loading } = useAreas(trip)
  const [areaKey, setAreaKey] = useState('main')
  if (loading) return <LoadingState />
  if (areas.length === 0) return <NoArea trip={trip} />
  const area = areas.find((a) => a.key === areaKey) ?? areas[0]
  const action = (p: Poi) => <AddToDay key={`${area.key}-${p.id}`} trip={trip} externalId={`geo:${p.id}`} days={area.days} build={() => fromPoi(p, lang, t)} />
  return (
    <div className="space-y-5">
      <AreaChips areas={areas} value={area.key} onChange={setAreaKey} />
      <p className="text-xs text-ink-soft">{t('trip.places.intro', { name: area.label })}</p>
      {mode === 'places' && (
        <>
          <WikidataSights key={`w-${area.key}`} trip={trip} target={area.target} days={area.days} />
          <NearbyPanel key={`s-${area.key}`} target={area.target} wikidataFood={undefined} kinds={['sights']} title={t('trip.places.moreSights')} renderAction={action} />
        </>
      )}
      {mode === 'food' && <NearbyPanel key={`f-${area.key}`} target={area.target} wikidataFood={undefined} kinds={['food', 'cafe']} title={t('trip.tab.food')} renderAction={action} />}
      {mode === 'stay' && <NearbyPanel key={`h-${area.key}`} target={area.target} wikidataFood={undefined} kinds={['stay']} title={t('trip.tab.stay')} renderAction={action} />}
    </div>
  )
}
