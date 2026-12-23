import type { ReactNode } from 'react'
import { CalendarDays, CloudRain, Plane, Thermometer, Users } from 'lucide-react'
import { useClimate } from '../guides/queries'
import { useI18n } from '../../i18n/I18nProvider'
import { formatDateRange } from '../../lib/format'

/**
 * The next trip as a boarding pass: the days to go in large type, where and when, and — on the stub
 * past a perforated line — what those months were like there in recent years (Open-Meteo, not a
 * forecast). Static: nothing on it moves.
 */
export function BoardingPass({
  name,
  destination,
  startDate,
  endDate,
  travellers,
  latlng,
  daysToGo,
  actions,
}: {
  name: string
  destination: string
  startDate: string
  endDate: string
  travellers: number
  latlng: [number, number] | null
  daysToGo: number
  actions?: ReactNode
}) {
  const { t, lang } = useI18n()
  const climate = useClimate(latlng)
  const months = [...new Set([Number(startDate.slice(5, 7)), Number(endDate.slice(5, 7))])]
  const rows = (climate.data?.months ?? []).filter((m) => months.includes(m.month))
  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card sm:flex-row">
      <div className="min-w-0 flex-1 p-5">
        <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-[0.18em] text-sage-500 uppercase">
          <Plane className="size-3.5" aria-hidden /> {t('pass.kicker')}
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-display text-4xl font-bold tabular-nums text-ink">{daysToGo}</span>
          <span className="text-sm text-ink-soft">{t('pass.daysTo', { n: daysToGo })}</span>
        </div>
        <div className="mt-1 truncate text-lg font-medium text-ink">{name}</div>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-[10px] tracking-wider text-muted uppercase">{t('pass.to')}</dt>
            <dd className="truncate font-bold text-ink">{destination}</dd>
          </div>
          <div>
            <dt className="text-[10px] tracking-wider text-muted uppercase">{t('pass.dates')}</dt>
            <dd className="inline-flex items-center gap-1 font-bold text-ink">
              <CalendarDays className="size-3" aria-hidden /> {formatDateRange(startDate, endDate, lang)}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] tracking-wider text-muted uppercase">{t('pass.travellers')}</dt>
            <dd className="inline-flex items-center gap-1 font-bold text-ink">
              <Users className="size-3" aria-hidden /> {travellers}
            </dd>
          </div>
        </dl>
        {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
      </div>
      {/* the stub, past the perforation */}
      <div className="relative border-t border-dashed border-line-strong bg-sage-50 p-5 sm:w-60 sm:border-t-0 sm:border-l">
        <span className="absolute -top-2 -left-2 hidden size-4 rounded-full bg-page sm:block" aria-hidden />
        <span className="absolute -bottom-2 -left-2 hidden size-4 rounded-full bg-page sm:block" aria-hidden />
        <div className="text-[10px] font-bold tracking-wider text-muted uppercase">{t('pass.climate')}</div>
        {rows.length > 0 ? (
          <ul className="mt-2 space-y-2 text-xs text-ink">
            {rows.map((m) => (
              <li key={m.month}>
                <div className="font-bold">{new Date(2000, m.month - 1, 1).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en', { month: 'long' })}</div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-ink-soft">
                  <span className="inline-flex items-center gap-1">
                    <Thermometer className="size-3" aria-hidden />
                    {Math.round(m.minC)}° ~ {Math.round(m.maxC)}°C
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CloudRain className="size-3" aria-hidden />
                    {t('pass.wet', { n: Math.round(m.wetDays) })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-muted">{latlng ? (climate.isPending ? t('pass.loading') : t('pass.noClimate')) : t('pass.noPlace')}</p>
        )}
        {rows.length > 0 && <p className="mt-3 text-[10px] text-muted">{t('pass.source', { years: yearSpan(climate.data?.years ?? []) })}</p>}
      </div>
    </div>
  )
}

function yearSpan(years: number[]): string {
  if (years.length === 0) return ''
  const a = Math.min(...years)
  const b = Math.max(...years)
  return a === b ? String(a) : `${a}–${b}`
}
