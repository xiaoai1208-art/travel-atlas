import type { ProviderFetcher } from '../providers/fetcher.js'

/** Observed weather for the same calendar dates in recent years (ERA5 reanalysis via Open-Meteo). */
export type PastClimate = {
  years: number[]
  avgMaxC: number
  avgMinC: number
  /** Share of days with ≥1 mm of precipitation. */
  wetDayShare: number
  source: 'Open-Meteo historical weather (ERA5)'
}

type ArchiveDaily = { daily?: { time: string[]; temperature_2m_max: Array<number | null>; temperature_2m_min: Array<number | null>; precipitation_sum: Array<number | null> } }

const shiftYear = (iso: string, by: number) => `${Number(iso.slice(0, 4)) + by}${iso.slice(4)}`

/**
 * What the weather was like on the trip's dates over the last three years — real
 * observations, not a forecast and not a model projection. Used to compare
 * destinations ("somewhere cooler"). At most the first 14 days of the trip are used.
 */
export async function pastClimate(fetcher: ProviderFetcher, latlng: [number, number], startDate: string, endDate: string): Promise<PastClimate | null> {
  const start = new Date(`${startDate}T00:00:00Z`)
  const end = new Date(Math.min(new Date(`${endDate}T00:00:00Z`).getTime(), start.getTime() + 13 * 86_400_000))
  const endIso = end.toISOString().slice(0, 10)
  const thisYear = new Date().getUTCFullYear()
  // The three most recent years whose window is entirely in the past.
  const years: number[] = []
  for (let y = thisYear; years.length < 3 && y > thisYear - 6; y--) {
    const by = y - Number(startDate.slice(0, 4))
    if (new Date(`${shiftYear(endIso, by)}T00:00:00Z`).getTime() < Date.now() - 7 * 86_400_000) years.push(y)
  }
  if (years.length === 0) return null
  const from = shiftYear(startDate, Math.min(...years) - Number(startDate.slice(0, 4)))
  const to = shiftYear(endIso, Math.max(...years) - Number(startDate.slice(0, 4)))
  const la = Math.round(latlng[0] * 100) / 100
  const lo = Math.round(latlng[1] * 100) / 100
  const url =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${la}&longitude=${lo}&start_date=${from}&end_date=${to}` +
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto'
  const { data } = await fetcher.fetchJson<ArchiveDaily>('openmeteo', { url, ttlSeconds: 30 * 86_400 })
  const d = data.daily
  if (!d) return null
  // Keep only the trip's month-day window in each year.
  const md = (iso: string) => iso.slice(5)
  const lo2 = md(startDate)
  const hi2 = md(endIso)
  const inWindow = (iso: string) => (lo2 <= hi2 ? md(iso) >= lo2 && md(iso) <= hi2 : md(iso) >= lo2 || md(iso) <= hi2)
  let n = 0
  let maxSum = 0
  let minSum = 0
  let wet = 0
  d.time.forEach((t, i) => {
    const mx = d.temperature_2m_max[i]
    const mn = d.temperature_2m_min[i]
    if (!inWindow(t) || mx === null || mn === null) return
    n++
    maxSum += mx
    minSum += mn
    if ((d.precipitation_sum[i] ?? 0) >= 1) wet++
  })
  if (n === 0) return null
  const r1 = (x: number) => Math.round(x * 10) / 10
  return { years: years.sort(), avgMaxC: r1(maxSum / n), avgMinC: r1(minSum / n), wetDayShare: Math.round((wet / n) * 100) / 100, source: 'Open-Meteo historical weather (ERA5)' }
}
