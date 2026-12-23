import { useMemo } from 'react'
import { Plane, TrainFront } from 'lucide-react'
import { haversineKm } from '../../lib/geo'
import { useI18n } from '../../i18n/I18nProvider'
import { tripCities } from './tripCities'
import type { TripDetail } from './types'

/**
 * The trip's cities in order on one line. Each leg shows how far it is and a plane (over 500 km) or a
 * train; the icon crosses its leg once when the card appears, then stays put in the middle.
 * Drawn only for trips with two or more cities.
 */
export function RouteStrip({ trip }: { trip: TripDetail }) {
  const cities = useMemo(() => tripCities(trip), [trip])
  return <RouteLine cities={cities.map((c) => ({ name: c.name, latlng: c.latlng, days: c.days }))} />
}

export function RouteLine({ cities }: { cities: Array<{ name: string; latlng: [number, number]; days: number[] }> }) {
  const { t } = useI18n()
  if (cities.length < 2) return null
  return (
    <div className="mt-4">
      <div className="mb-2 text-[11px] font-bold text-ink-soft">{t('route.title')}</div>
      <ol className="flex items-start overflow-x-auto pb-1">
        {cities.map((c, i) => {
          const next = cities[i + 1]
          const km = next ? haversineKm(c.latlng, next.latlng) : 0
          const Icon = km > 500 ? Plane : TrainFront
          return (
            <li key={`${c.name}-${i}`} className="flex min-w-0 flex-1 items-start last:flex-none">
              <div className="flex shrink-0 flex-col items-center px-1 text-center">
                <span className="mt-1.5 size-2.5 rounded-full border-2 border-sage-500 bg-surface" aria-hidden />
                <span className="mt-1 max-w-[7rem] truncate text-xs font-bold text-ink">{c.name}</span>
                <span className="text-[10px] text-muted">{t('route.days', { n: c.days.length })}</span>
              </div>
              {next && (
                <div className="relative mt-[11px] h-0 min-w-16 flex-1 border-t border-dashed border-line-strong">
                  <span className="route-hop absolute -top-[9px] left-1/2 -translate-x-1/2 bg-surface px-0.5 text-sage-500" style={{ animationDelay: `${i * 0.5}s` }}>
                    <Icon className="size-3.5" aria-label={km > 500 ? t('route.plane') : t('route.train')} />
                  </span>
                  <span className="absolute top-2 left-1/2 -translate-x-1/2 text-[10px] whitespace-nowrap text-muted tabular-nums">≈ {Math.round(km)} km</span>
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
