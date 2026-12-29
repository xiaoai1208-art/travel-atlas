import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bike, Bus, Car, ExternalLink, Footprints, Info, LoaderCircle, Route } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Card, CardTitle } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { api } from '../../lib/api'
import { cn } from '../../lib/cn'
import { formatDate, formatNumber } from '../../lib/format'
import { haversineKm } from '../../lib/geo'
import { patchActivity } from './queries'
import { useActivityLocalizer } from './useLocalized'
import type { Activity, TransportMode, TripDetail } from './types'
import { countryParam } from './countries'
import { plannedTravel } from './plannedTravel'
import type { PlannedTravel } from './plannedTravel'

type RouteMode = 'walk' | 'transit' | 'drive' | 'bicycle'
type RouteResponse =
  | { configured: false }
  | { configured: true; route: { mode: RouteMode; distanceM: number | null; timeS: number; source: 'geoapify' | 'transitous'; via?: string; departure?: { date: string; time: string; asked: boolean } } | { mode: RouteMode; unavailable: true } }

const MODES: Array<{ mode: RouteMode; icon: LucideIcon; label: MessageKey; saveAs: TransportMode }> = [
  { mode: 'walk', icon: Footprints, label: 'transport.walk', saveAs: 'walk' },
  { mode: 'transit', icon: Bus, label: 'transport.transit', saveAs: 'transit' },
  { mode: 'drive', icon: Car, label: 'transport.drive', saveAs: 'drive' },
  { mode: 'bicycle', icon: Bike, label: 'transport.bike', saveAs: 'bike' },
]

const GMAPS_MODE: Record<RouteMode, string> = { walk: 'walking', transit: 'transit', drive: 'driving', bicycle: 'bicycling' }

const fromSaved: Partial<Record<TransportMode, RouteMode>> = { walk: 'walk', transit: 'transit', drive: 'drive', taxi: 'drive', bike: 'bicycle' }

function useRoute(from: [number, number], to: [number, number], mode: RouteMode, at?: string) {
  const pt = (p: [number, number]) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`
  return useQuery({
    queryKey: ['route', pt(from), pt(to), mode, mode === 'transit' ? (at ?? '') : ''],
    queryFn: () => api<RouteResponse>(`/geo/route?from=${pt(from)}&to=${pt(to)}&mode=${mode}${mode === 'transit' && at ? `&at=${at}` : ''}`),
    staleTime: 24 * 3_600_000,
    retry: 1,
  })
}

function minutes(s: number, t: ReturnType<typeof useI18n>['t']) {
  const m = Math.max(1, Math.round(s / 60))
  return m < 60 ? t('transport.min', { n: m }) : t('transport.hm', { h: Math.floor(m / 60), m: m % 60 })
}

function RouteResult({ from, to, mode, planned, at }: { from: [number, number]; to: [number, number]; mode: RouteMode; planned: PlannedTravel | null; at?: string }) {
  const { t, lang } = useI18n()
  const q = useRoute(from, to, mode, at)
  if (q.isPending) return <LoaderCircle className="size-3.5 animate-spin text-muted" aria-label={t('transport.loading')} />
  if (q.isError) return <span className="text-xs text-danger">{q.error.message}</span>
  if (!q.data.configured) return <span className="text-xs text-muted">{t('transport.needsKey')}</span>
  const r = q.data.route
  // No timetable here, but the plan estimated metro / bus: say the same as the itinerary and the handbook.
  if ('unavailable' in r && mode === 'transit' && planned?.mode === 'transit')
    return (
      <span className="text-sm font-bold text-ink">
        {t('transport.min', { n: planned.min })}
        <span className="block text-xs font-normal text-muted">{t('transport.transitEstimated')}</span>
      </span>
    )
  if ('unavailable' in r) return <span className="text-xs text-muted">{t(mode === 'transit' ? 'transport.noTransit' : 'transport.noRoute')}</span>
  return (
    <span className="text-sm font-bold text-ink">
      {minutes(r.timeS, t)}
      {r.distanceM !== null && <span className="text-xs font-normal text-ink-soft"> · {formatNumber(r.distanceM / 1000, lang, 1)} km</span>}
      {r.via && <span className="block text-xs font-normal text-ink-soft">{t('transport.via', { lines: r.via })}</span>}
      {r.source === 'transitous' && (
        <span className="block text-xs font-normal text-muted">
          {r.departure
            ? t(r.departure.asked ? 'transport.transitousAt' : 'transport.transitousWeekday', {
                date: formatDate(r.departure.date, lang, { month: 'short', day: 'numeric', weekday: 'short' }),
                time: r.departure.time,
              })
            : t('transport.transitous')}{' '}
          <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">
            {t('transport.transitousSources')}
          </a>
        </span>
      )}
    </span>
  )
}

/** One leg between two consecutive stops: straight-line distance, a routed time for the chosen mode. */
/** Leaving the stop before: its start + its length, on the trip day ("2027-03-02T16:20"). */
function departAt(date: string, from: Activity): string | undefined {
  if (!from.startTime || !/^\d\d:\d\d/.test(from.startTime)) return undefined
  const m = Number(from.startTime.slice(0, 2)) * 60 + Number(from.startTime.slice(3, 5)) + (from.durationMin ?? 0)
  if (m >= 24 * 60) return undefined
  return `${date}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

function Leg({ trip, from, to, date }: { trip: TripDetail; from: Activity; to: Activity; date: string }) {
  const { t, lang } = useI18n()
  const qc = useQueryClient()
  const loc = useActivityLocalizer(trip.days, countryParam(trip))
  const straight = haversineKm(from.latlng!, to.latlng!)
  const suggested: RouteMode = straight <= 1.5 ? 'walk' : 'drive'
  const planned = plannedTravel(to.info)
  const [mode, setMode] = useState<RouteMode>((to.transportMode && fromSaved[to.transportMode]) || (planned ? fromSaved[planned.mode] : undefined) || suggested)
  const choose = (m: (typeof MODES)[number]) => {
    setMode(m.mode)
    // The choice is saved on the arriving activity, so the itinerary shows it too.
    void patchActivity(trip.id, to.id, { transportMode: m.saveAs }).then(() => qc.invalidateQueries({ queryKey: ['trip', trip.id] }))
  }
  return (
    <li className="rounded-xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-soft">
        <span className="min-w-0 truncate font-medium text-ink">{loc.placeName(from) ?? loc.title(from)}</span>
        <span aria-hidden>→</span>
        <span className="min-w-0 truncate font-medium text-ink">{loc.placeName(to) ?? loc.title(to)}</span>
        <span className="text-xs text-muted">{t('transport.straight', { km: formatNumber(straight, lang, 1) })}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {MODES.map((m) => (
          <button
            key={m.mode}
            type="button"
            onClick={() => choose(m)}
            aria-pressed={mode === m.mode}
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold',
              mode === m.mode ? 'bg-sage-500 text-white' : 'bg-sage-100 text-forest-700 hover:bg-sage-200',
            )}
          >
            <m.icon className="size-3.5" aria-hidden /> {t(m.label)}
          </button>
        ))}
        <span className="ml-1">
          <RouteResult from={from.latlng!} to={to.latlng!} mode={mode} planned={planned} at={departAt(date, from)} />
        </span>
      </div>
      <a
        href={`https://www.google.com/maps/dir/?api=1&origin=${from.latlng![0]},${from.latlng![1]}&destination=${to.latlng![0]},${to.latlng![1]}&travelmode=${GMAPS_MODE[mode]}`}
        target="_blank"
        rel="noreferrer"
        className="mt-1.5 inline-flex items-center gap-0.5 text-xs text-ink-soft underline hover:text-ink"
      >
        {t('transport.openMaps')} <ExternalLink className="size-3" />
      </a>
    </li>
  )
}

/** The trip's 交通 tab: every leg between consecutive stops that have a location, day by day. */
export function TransportTab({ trip }: { trip: TripDetail }) {
  const { t, lang } = useI18n()
  const days = trip.days.map((d) => {
    const stops = d.activities.filter((a) => a.latlng)
    const legs = stops.slice(1).map((to, i) => ({ from: stops[i], to }))
    return { day: d, legs, missing: d.activities.length - stops.length }
  })
  const total = days.reduce((s, d) => s + d.legs.length, 0)
  if (total === 0) {
    return (
      <Card>
        <EmptyState icon={<Route />} title={t('transport.emptyTitle')} description={t('transport.emptyBody')} />
      </Card>
    )
  }
  return (
    <div className="space-y-5">
      <p className="flex items-start gap-1.5 text-xs text-ink-soft">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {t('transport.intro')}
      </p>
      {days.map(({ day, legs, missing }) =>
        legs.length === 0 ? null : (
          <Card key={day.id} className="p-5">
            <CardTitle icon={<Route />}>
              {t('trip.dayN', { n: day.dayIndex + 1 })} · {formatDate(day.date, lang, { month: 'short', day: 'numeric', weekday: 'short' })}
            </CardTitle>
            <ol className="space-y-2">
              {legs.map((l) => (
                <Leg key={`${l.from.id}-${l.to.id}`} trip={trip} from={l.from} to={l.to} date={day.date} />
              ))}
            </ol>
            {missing > 0 && <p className="mt-2 text-xs text-muted">{t('transport.missing', { n: missing })}</p>}
          </Card>
        ),
      )}
      <p className="text-xs text-muted">{t('transport.source')}</p>
    </div>
  )
}
