import { useQuery } from '@tanstack/react-query'
import { api, untilReady } from '../../lib/api'
import type { FxResult } from '../budget/types'
import { useTrips } from '../trips/queries'

const DAY = 86_400_000

export type Named = { zh: string | null; en: string | null }

export type Essentials = {
  wikidataId: string
  /** `addedFrom`: uses Wikidata leaves out, added from the country's tourism office. */
  emergency: Array<{ number: string; uses: Named[]; addedFrom?: { name: string; url: string } }>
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
    // Three years of observations: the first look-up for a place can take a minute when Open-Meteo is busy.
    queryFn: () => untilReady(() => api<{ climate: MonthlyClimate | null; pending?: boolean }>(`/climate?lat=${la}&lng=${lo}`), 9).then((r) => r?.climate ?? null),
    enabled: la !== null,
    staleTime: DAY,
    retry: 1,
  })
}

/** The place's time zone ("Asia/Tokyo") for the local clock — quick, and separate from the climate. */
export function useTimeZone(latlng: [number, number] | null | undefined) {
  const la = latlng ? Math.round(latlng[0] * 10) / 10 : null
  const lo = latlng ? Math.round(latlng[1] * 10) / 10 : null
  return useQuery({
    queryKey: ['timezone', la, lo],
    queryFn: () => api<{ timeZone: string | null }>(`/timezone?lat=${la}&lng=${lo}`).then((r) => r.timeZone),
    enabled: la !== null,
    staleTime: 7 * DAY,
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

export { zoneOffsetMin } from '../../lib/timezone'

export type Forecast = { timezone: string; daily: Array<{ date: string; weatherCode: number; maxC: number; minC: number; precipitationProbability: number | null }> }

/** Open-Meteo's 16-day forecast, for trips starting soon. */
export function useForecast(latlng: [number, number] | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['forecast16', latlng?.[0], latlng?.[1]],
    queryFn: async () => {
      const r = await untilReady(() => api<Forecast & { pending?: boolean }>(`/weather?lat=${latlng![0]}&lng=${latlng![1]}&days=16`))
      if (!r) throw new Error('The forecast could not be loaded right now.')
      return r
    },
    enabled: !!latlng && enabled,
    staleTime: 60 * 60_000,
    retry: false,
  })
}

/**
 * "100 ISK ≈ 3.36 MYR" reads better than "1 ISK ≈ 0.03 MYR". Takes the exact rate (never the converted
 * amount, which the server rounds to cents: 1 KRW → 0.00 MYR made "1,000,000 KRW ≈ 0 MYR").
 * Null when there is no usable rate — shown as unavailable, never as 0.
 */
export function rateParts(rate: number | null | undefined): { amount: number; value: number } | null {
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return null
  let amount = 1
  while (rate * amount < 0.5 && amount < 1_000_000) amount *= 10
  return { amount, value: rate * amount }
}
export const providerName = (p: string) => (p ? p[0]!.toUpperCase() + p.slice(1) : p)
