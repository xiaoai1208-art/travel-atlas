import { useState } from 'react'
import { BedDouble, Map as MapIcon, MapPin, Utensils } from 'lucide-react'
import { Card, CardTitle } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { formatDate } from '../../lib/format'
import { DayChips, TravelMap } from '../map/TravelMap'
import type { MapStop } from '../map/TravelMap'
import { activityKind } from './activityKind'
import type { Activity, TripDetail } from './types'
import { useActivityLocalizer } from './useLocalized'
import { countryParam } from './countries'

/** All stops of a trip that have a location, numbered per day in visiting order. */
export function tripStops(trip: TripDetail, loc?: { title: (a: Activity) => string; placeName: (a: Activity) => string | null }): MapStop[] {
  return trip.days.flatMap((d) => {
    let n = 0
    return d.activities
      .filter((a) => a.latlng && activityKind(a) !== 'transfer')
      .map((a): MapStop => {
        const kind = activityKind(a) as MapStop['kind']
        if (kind === 'visit') n++
        return {
          id: a.id,
          latlng: a.latlng!,
          label: String(n || ''),
          title: loc ? loc.title(a) : a.title,
          subtitle: subtitle(a, loc),
          kind,
          day: d.dayIndex + 1,
          image: a.imageUrl,
        }
      })
  })
}

function subtitle(a: Activity, loc?: { title: (a: Activity) => string; placeName: (a: Activity) => string | null }) {
  const title = loc ? loc.title(a) : a.title
  const place = loc ? loc.placeName(a) : a.placeName
  return [a.startTime, place && place !== title ? place : null].filter(Boolean).join(' · ') || null
}

/** The trip's 地图 tab: every located stop on one map, by day, with the day's list beside it. */
export function TripMapTab({ trip }: { trip: TripDetail }) {
  const { t, lang } = useI18n()
  const loc = useActivityLocalizer(trip.days, countryParam(trip))
  const stops = tripStops(trip, loc)
  const days = [...new Set(stops.map((s) => s.day))]
  const [day, setDay] = useState<number | null>(days[0] ?? null)
  const [focus, setFocus] = useState<string | null>(null)
  if (stops.length === 0) {
    return (
      <Card>
        <EmptyState icon={<MapIcon />} title={t('map.emptyTitle')} description={t('map.emptyBody')} />
      </Card>
    )
  }
  // In the all-days view, pins show the day number instead of the stop number.
  const shown = day === null ? stops.map((s) => ({ ...s, label: String(s.day) })) : stops
  const list = day === null ? [] : stops.filter((s) => s.day === day)
  const dayInfo = day !== null ? trip.days[day - 1] : null
  const missing = dayInfo ? dayInfo.activities.filter((a) => !a.latlng).length : 0
  return (
    <Card className="p-5">
      <CardTitle icon={<MapIcon />}>{t('map.title')}</CardTitle>
      <DayChips days={days} value={day} onChange={(d) => { setDay(d); setFocus(null) }} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <TravelMap stops={shown} activeDay={day} focusId={focus} height={460} />
        {day !== null && (
          <div className="min-w-0">
            <div className="mb-2 text-sm font-bold text-ink">
              {t('trip.dayN', { n: day })}
              {dayInfo && <span className="ml-1.5 font-normal text-ink-soft">{formatDate(dayInfo.date, lang, { month: 'short', day: 'numeric', weekday: 'short' })}</span>}
            </div>
            <ol className="space-y-1">
              {list.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setFocus(s.id)}
                    className={cn('flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-sage-50', focus === s.id && 'bg-sage-50')}
                  >
                    <span
                      className={cn(
                        'mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold',
                        s.kind === 'visit' ? 'bg-sage-500 text-white' : 'border border-sage-300 text-sage-500',
                      )}
                    >
                      {s.kind === 'meal' ? <Utensils className="size-3" /> : s.kind === 'stay' ? <BedDouble className="size-3" /> : s.label}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium text-ink">{s.title}</span>
                      {s.subtitle && <span className="block truncate text-[11px] text-ink-soft">{s.subtitle}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            {missing > 0 && (
              <p className="mt-2 flex items-start gap-1 text-[11px] text-muted">
                <MapPin className="mt-0.5 size-3 shrink-0" /> {t('map.missing', { n: missing })}
              </p>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}
