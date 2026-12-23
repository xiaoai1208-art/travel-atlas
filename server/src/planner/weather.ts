import type { ProviderFetcher } from '../providers/fetcher.js'
import type { Weather } from './types.js'

type OpenMeteoDaily = {
  utc_offset_seconds?: number
  daily?: {
    time: string[]
    weather_code: number[]
    temperature_2m_max: number[]
    temperature_2m_min: number[]
    precipitation_probability_max?: Array<number | null>
  }
}

/**
 * Forecast for the trip dates (Open-Meteo, up to 16 days ahead). Dates beyond the
 * forecast range get no weather — the planner never substitutes climate averages.
 */
export async function forecastFor(fetcher: ProviderFetcher, latlng: [number, number]): Promise<Weather> {
  const la = Math.round(latlng[0] * 100) / 100
  const lo = Math.round(latlng[1] * 100) / 100
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}` +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=16'
  const { data } = await fetcher.fetchJson<OpenMeteoDaily>('openmeteo', { url, timeoutMs: 10_000, retries: 1 })
  const d = data.daily
  const byDate: Weather['byDate'] = {}
  for (const [i, date] of (d?.time ?? []).entries()) {
    byDate[date] = {
      weatherCode: d!.weather_code[i],
      maxC: d!.temperature_2m_max[i],
      minC: d!.temperature_2m_min[i],
      precipitationProbability: d!.precipitation_probability_max?.[i] ?? null,
    }
  }
  const dates = Object.keys(byDate).sort()
  return { byDate, forecastUntil: dates.at(-1) ?? null, utcOffsetSec: typeof data.utc_offset_seconds === 'number' ? data.utc_offset_seconds : null }
}

/** WMO codes for rain, showers, snow and thunderstorms (drizzle alone does not count). */
export function isWet(code: number, precipProb: number | null): boolean {
  const wetCode = (code >= 61 && code <= 67) || (code >= 71 && code <= 77) || (code >= 80 && code <= 86) || code >= 95
  return wetCode || (precipProb !== null && precipProb >= 60)
}
