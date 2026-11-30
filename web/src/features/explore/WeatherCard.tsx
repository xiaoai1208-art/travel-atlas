import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Droplets, Sun, Thermometer, Wind } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Card, CardTitle } from '../../components/ui/Card'
import { ErrorState, LoadingState } from '../../components/ui/States'
import { useI18n } from '../../i18n/I18nProvider'
import { formatDate, formatTime } from '../../lib/format'
import { useWeather } from './queries'
import { weatherKey } from './labels'

export function iconFor(code: number): LucideIcon {
  if (code === 0 || code === 1) return Sun
  if (code === 2) return CloudSun
  if (code === 3) return Cloud
  if (code === 45 || code === 48) return CloudFog
  if (code >= 51 && code <= 57) return CloudDrizzle
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return CloudRain
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return CloudSnow
  if (code >= 95) return CloudLightning
  return Cloud
}

/** Current conditions + 7-day forecast from Open-Meteo for one location. */
export function WeatherCard({ latlng, placeName }: { latlng: [number, number] | null; placeName: string }) {
  const { t, lang } = useI18n()
  const q = useWeather(latlng)

  return (
    <Card className="p-5">
      <CardTitle icon={<Thermometer />}>{t('weather.title', { place: placeName })}</CardTitle>
      {!latlng ? (
        <p className="text-sm text-muted">{t('data.unavailable')}</p>
      ) : q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        <>
          {q.data.current && (
            <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2">
              <div className="flex items-center gap-3">
                {(() => {
                  const Icon = iconFor(q.data.current.weatherCode)
                  return <Icon className="size-9 text-sage-500" aria-hidden />
                })()}
                <div>
                  <div className="text-3xl font-medium text-ink">{Math.round(q.data.current.temperatureC)}°C</div>
                  <div className="text-xs text-ink-soft">{t(weatherKey(q.data.current.weatherCode))}</div>
                </div>
              </div>
              <div className="flex gap-4 text-xs text-ink-soft">
                <span className="inline-flex items-center gap-1">
                  <Droplets className="size-3.5" aria-hidden /> {q.data.current.humidity}%
                </span>
                <span className="inline-flex items-center gap-1">
                  <Wind className="size-3.5" aria-hidden /> {Math.round(q.data.current.windKmh)} km/h
                </span>
              </div>
            </div>
          )}
          <ol className="grid grid-cols-4 gap-2 sm:grid-cols-7">
            {q.data.daily.map((d) => {
              const Icon = iconFor(d.weatherCode)
              return (
                <li key={d.date} className="rounded-xl bg-sage-50 px-2 py-2.5 text-center" title={t(weatherKey(d.weatherCode))}>
                  <div className="text-[11px] font-bold text-ink-soft">{formatDate(d.date, lang, { weekday: 'short' })}</div>
                  <Icon className="mx-auto my-1.5 size-5 text-sage-500" aria-hidden />
                  <div className="text-xs font-bold text-ink">
                    {Math.round(d.maxC)}° <span className="font-normal text-muted">{Math.round(d.minC)}°</span>
                  </div>
                  {d.precipitationProbability !== null && <div className="mt-0.5 text-[10px] text-sky-700">{d.precipitationProbability}%</div>}
                </li>
              )
            })}
          </ol>
          <p className="mt-3 text-[11px] text-muted">
            {t('weather.source', { time: formatTime(q.data.source.fetchedAt, lang) })}{' '}
            <a href={q.data.source.url} target="_blank" rel="noreferrer" className="underline hover:text-ink-soft">
              Open-Meteo
            </a>{' '}
            · {q.data.source.licence}
            {q.data.source.stale && <span className="text-warning"> · {t('data.stale')}</span>}
          </p>
        </>
      )}
    </Card>
  )
}
