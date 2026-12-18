import type { ProviderFetcher } from '../providers/fetcher.js'

export type Weather = {
  latlng: [number, number]
  timezone: string
  current: { time: string; temperatureC: number; weatherCode: number; windKmh: number; humidity: number } | null
  daily: Array<{ date: string; weatherCode: number; maxC: number; minC: number; precipitationProbability: number | null }>
  source: { provider: 'Open-Meteo'; url: string; licence: 'CC BY 4.0'; fetchedAt: string; stale: boolean }
}

type OpenMeteo = {
  timezone: string
  current?: { time: string; temperature_2m: number; weather_code: number; wind_speed_10m: number; relative_humidity_2m: number }
  daily?: {
    time: string[]
    weather_code: number[]
    temperature_2m_max: number[]
    temperature_2m_min: number[]
    precipitation_probability_max?: Array<number | null>
  }
}

/** 7-day forecast plus current conditions. Coordinates are rounded so nearby requests share a cache entry. */
export async function getWeather(fetcher: ProviderFetcher, lat: number, lng: number, days = 7): Promise<Weather> {
  const la = Math.round(lat * 100) / 100
  const lo = Math.round(lng * 100) / 100
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}` +
    '&current=temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
    `&timezone=auto&forecast_days=${Math.min(16, Math.max(1, Math.round(days)))}`
  // A forecast is normally back in well under a second: don't hang on a slow answer (a stale copy is used then).
  const res = await fetcher.fetchJson<OpenMeteo>('openmeteo', { url, timeoutMs: 8_000, retries: 1 })
  const d = res.data
  return {
    latlng: [la, lo],
    timezone: d.timezone,
    current: d.current
      ? {
          time: d.current.time,
          temperatureC: d.current.temperature_2m,
          weatherCode: d.current.weather_code,
          windKmh: d.current.wind_speed_10m,
          humidity: d.current.relative_humidity_2m,
        }
      : null,
    daily: (d.daily?.time ?? []).map((date, i) => ({
      date,
      weatherCode: d.daily!.weather_code[i],
      maxC: d.daily!.temperature_2m_max[i],
      minC: d.daily!.temperature_2m_min[i],
      precipitationProbability: d.daily!.precipitation_probability_max?.[i] ?? null,
    })),
    source: { provider: 'Open-Meteo', url: 'https://open-meteo.com/', licence: 'CC BY 4.0', fetchedAt: res.fetchedAt, stale: res.stale },
  }
}

/**
 * The IANA time zone at a place ("Asia/Tokyo"), for the local clock. Open-Meteo's forecast answers this
 * in well under a second; when it is slow, Geoapify's reverse geocoding. Kept for 90 days.
 */
export async function timeZoneAt(fetcher: ProviderFetcher, lat: number, lng: number): Promise<string | null> {
  const la = Math.round(lat * 10) / 10
  const lo = Math.round(lng * 10) / 10
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m&forecast_days=1&timezone=auto`
  try {
    const { data } = await fetcher.fetchJson<{ timezone?: string }>('openmeteo', { url, ttlSeconds: 90 * 86_400, timeoutMs: 6_000, retries: 0 })
    if (typeof data.timezone === 'string' && data.timezone.includes('/')) return data.timezone
  } catch {
    // Open-Meteo slow or down: ask Geoapify's reverse geocoding, which names the time zone too.
  }
  const geo = `https://api.geoapify.com/v1/geocode/reverse?lat=${la}&lon=${lo}&format=json`
  const { data } = await fetcher.fetchJson<{ results?: Array<{ timezone?: { name?: string } }> }>('geoapify', {
    url: geo,
    auth: { type: 'query', param: 'apiKey' },
    ttlSeconds: 90 * 86_400,
    timeoutMs: 8_000,
    retries: 1,
  })
  const name = data.results?.[0]?.timezone?.name
  return typeof name === 'string' && name.includes('/') ? name : null
}
