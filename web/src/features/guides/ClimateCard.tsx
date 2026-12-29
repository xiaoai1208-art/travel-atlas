import { useState } from 'react'
import { CalendarRange } from 'lucide-react'
import { Card, CardTitle } from '../../components/ui/Card'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import type { MonthClimate } from './queries'
import { useClimate } from './queries'

export const monthShort = (m: number, lang: 'zh' | 'en') =>
  lang === 'zh' ? `${m}月` : new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2001, m - 1, 1)))

/**
 * Typical temperature range per month (bar from average low to average high), with rainy days and
 * daylight underneath. Selected months are drawn darker and labelled; hover shows every figure.
 */
export function ClimateChart({ months, selected, onToggle, height = 170, detail = true }: { months: MonthClimate[]; selected: number[]; onToggle?: (m: number) => void; height?: number; detail?: boolean }) {
  const { t, lang } = useI18n()
  const [hover, setHover] = useState<number | null>(null)
  const lo = Math.floor(Math.min(...months.map((m) => m.minC)) / 5) * 5 - 2
  const hi = Math.ceil(Math.max(...months.map((m) => m.maxC)) / 5) * 5 + 2
  const W = 600
  const H = height
  const top = 18
  const bottom = 18
  // A gutter on the left for the degree labels, so they never sit on January's bar (the table below keeps it too).
  const G = 30
  const col = (W - G) / 12
  const y = (c: number) => top + ((hi - c) / (hi - lo)) * (H - top - bottom)
  const ticks: number[] = []
  for (let c = Math.ceil(lo / 10) * 10; c <= hi; c += 10) ticks.push(c)
  const active = hover ?? (selected.length === 1 ? selected[0]! : null)
  const info = active ? months.find((m) => m.month === active) : null

  return (
    <div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={t('guide.climateAria')}>
          {ticks.map((c) => (
            <g key={c}>
              <line x1={G} x2={W} y1={y(c)} y2={y(c)} stroke="var(--color-line)" strokeWidth={1} strokeDasharray={c === 0 ? '4 3' : undefined} />
              <text x={2} y={y(c) - 3} fontSize={10} fill="var(--color-muted)">
                {c}°
              </text>
            </g>
          ))}
          {months.map((m) => {
            const x = G + (m.month - 1) * col
            const on = selected.includes(m.month)
            const isHover = hover === m.month
            return (
              <g
                key={m.month}
                onMouseEnter={() => setHover(m.month)}
                onMouseLeave={() => setHover(null)}
                onClick={onToggle ? () => onToggle(m.month) : undefined}
                className={onToggle ? 'cursor-pointer' : undefined}
              >
                <rect x={x} y={0} width={col} height={H} fill={isHover ? 'var(--color-sage-50)' : 'transparent'} />
                <rect
                  x={x + col / 2 - 7}
                  y={y(m.maxC)}
                  width={14}
                  height={Math.max(4, y(m.minC) - y(m.maxC))}
                  rx={4}
                  fill={on ? 'var(--color-sage-500)' : 'var(--color-sage-200)'}
                />
                {(on || isHover) && (
                  <>
                    <text x={x + col / 2} y={y(m.maxC) - 5} textAnchor="middle" fontSize={11} fontWeight={700} fill="var(--color-ink)">
                      {Math.round(m.maxC)}°
                    </text>
                    <text x={x + col / 2} y={y(m.minC) + 13} textAnchor="middle" fontSize={11} fill="var(--color-ink-soft)">
                      {Math.round(m.minC)}°
                    </text>
                  </>
                )}
              </g>
            )
          })}
        </svg>
      </div>
      <table className="ml-[5%] w-[95%] table-fixed text-center text-xs text-ink-soft sm:text-xs">
        <caption className="sr-only">
          {t('guide.climateTable')}: {months.map((m) => `${monthShort(m.month, lang)} ${Math.round(m.maxC)}° / ${Math.round(m.minC)}°`).join(', ')}. {t('guide.legendRain')}. {t('guide.legendDaylight')}.
        </caption>
        <thead>
          <tr>
            {months.map((m) => (
              <th
                key={m.month}
                scope="col"
                className={cn('pt-1 font-bold', selected.includes(m.month) ? 'text-forest-700' : 'text-ink-soft', onToggle && 'cursor-pointer')}
                onClick={onToggle ? () => onToggle(m.month) : undefined}
              >
                {monthShort(m.month, lang)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {months.map((m) => (
              <td key={m.month} className="pt-1" title={t('guide.rainDaysTitle', { n: m.wetDays })}>
                {m.wetDays}
              </td>
            ))}
          </tr>
          {months.some((m) => m.daylightH !== null) && (
            <tr>
              {months.map((m) => (
                <td key={m.month} className="pt-0.5" title={m.daylightH !== null ? t('guide.daylightTitle', { h: m.daylightH }) : undefined}>
                  {m.daylightH !== null ? Math.round(m.daylightH) : '—'}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span>{t('guide.legendBar')}</span>
        <span>{t('guide.legendRain')}</span>
        {months.some((m) => m.daylightH !== null) && <span>{t('guide.legendDaylight')}</span>}
      </div>
      {detail && (
      <p className="mt-2 min-h-[1.25rem] text-xs text-ink" aria-live="polite">
        {info
          ? t('guide.monthDetail', {
              month: monthShort(info.month, lang),
              hi: info.maxC,
              lo: info.minC,
              rain: info.wetDays,
              mm: info.precipMm,
              light: info.daylightH ?? '—',
            })
          : ''}
      </p>
      )}
    </div>
  )
}

/** "什么时候去": the measured climate of one place, months selectable. */
export function ClimateCard({
  latlng,
  placeName,
  selected,
  onToggle,
}: {
  latlng: [number, number] | null
  placeName: string
  selected: number[]
  onToggle?: (m: number) => void
}) {
  const { t } = useI18n()
  const q = useClimate(latlng)
  return (
    <Card className="p-5">
      <CardTitle icon={<CalendarRange />}>{t('guide.whenTitle', { place: placeName })}</CardTitle>
      {!latlng ? (
        <p className="text-sm text-muted">{t('data.unavailable')}</p>
      ) : q.isPending ? (
        <LoadingState label={t('guide.climateLoading')} />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <p className="text-sm text-muted">{t('data.unavailable')}</p>
      ) : (
        <>
          {onToggle && <p className="mb-2 text-xs text-ink-soft">{t('guide.pickMonths')}</p>}
          <ClimateChart months={q.data.months} selected={selected} onToggle={onToggle} />
          <p className="mt-2 text-xs text-muted">
            {t('guide.climateSource', { from: q.data.years[0]!, to: q.data.years.at(-1)! })}{' '}
            <a href={q.data.source.url} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">
              Open-Meteo (ERA5)
            </a>{' '}
            · {q.data.source.licence}
          </p>
        </>
      )}
    </Card>
  )
}
