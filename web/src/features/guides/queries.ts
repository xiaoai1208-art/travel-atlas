import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { FxResult } from '../budget/types'
import { useTrips } from '../trips/queries'

const DAY = 86_400_000

export type Named = { zh: string | null; en: string | null }

export type Essentials = {
  wikidataId: string
  emergency: Array<{ number: string; uses: Named[] }>
  plugs: Array<{ type: string | null } & Named>
  voltage: Array<{ volts: number; hertz: number | null }>
  drivingSide: 'left' | 'right' | null
  callingCode: string | null
  source: { name: string; url: string; licence: string }
}

export type MonthClimate = { month: number; maxC: number; minC: number; wetDays: number; precipMm: number; daylightH: number | null }

export type MonthlyClimate = {
  latlng: [number, number]
  timezone: string
  years: number[]
  months: MonthClimate[]
  source: { name: string; url: string; licence: string }
}

export function useEssentials(code: string | null | undefined) {
  return useQuery({
    queryKey: ['essentials', code],
    queryFn: () => api<Essentials>(`/countries/${code}/essentials`),
    enabled: !!code,
    staleTime: DAY,
    retry: 1,
  })
}

export function useClimate(latlng: [number, number] | null | undefined) {
  const la = latlng ? Math.round(latlng[0] * 10) / 10 : null
  const lo = latlng ? Math.round(latlng[1] * 10) / 10 : null
  return useQuery({
    queryKey: ['climate', la, lo],
    queryFn: () => api<{ climate: MonthlyClimate | null }>(`/climate?lat=${la}&lng=${lo}`).then((r) => r.climate),
    enabled: la !== null,
    staleTime: DAY,
    retry: 1,
  })
}

/** The currency the traveller budgets in: the one most of their trips use, else MYR. */
export function useHomeCurrency(): string {
  const trips = useTrips()
  const count = new Map<string, number>()
  for (const t of trips.data ?? []) count.set(t.currency, (count.get(t.currency) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'MYR'
}

export function useRate(from: string | null | undefined, to: string) {
  return useQuery({
    queryKey: ['fx-rate', from, to],
    queryFn: () => api<FxResult>(`/fx/convert?amount=1&from=${from}&to=${to}`),
    enabled: !!from && from !== to,
    staleTime: 6 * 3_600_000,
    retry: false,
  })
}

/** Minutes the zone is ahead of UTC at `at` (handles daylight saving). */
export function zoneOffsetMin(timeZone: string, at = new Date()): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at)
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
    return Math.round((asUtc - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000)
  } catch {
    return null
  }
}

export type Forecast = { timezone: string; daily: Array<{ date: string; weatherCode: number; maxC: number; minC: number; precipitationProbability: number | null }> }

/** Open-Meteo's 16-day forecast, for trips starting soon. */
export function useForecast(latlng: [number, number] | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['forecast16', latlng?.[0], latlng?.[1]],
    queryFn: () => api<Forecast>(`/weather?lat=${latlng![0]}&lng=${latlng![1]}&days=16`),
    enabled: !!latlng && enabled,
    staleTime: 60 * 60_000,
    retry: false,
  })
}

/** "100 ISK ≈ 3.36 MYR" reads better than "1 ISK ≈ 0.03 MYR". */
export function rateParts(rate: number): { amount: number; value: number } {
  let amount = 1
  while (rate * amount < 0.5 && amount < 1_000_000) amount *= 10
  return { amount, value: rate * amount }
}
export const providerName = (p: string) => (p ? p[0]!.toUpperCase() + p.slice(1) : p)
