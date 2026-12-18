import { useQuery } from '@tanstack/react-query'
import { api, untilReady } from '../../lib/api'
import type { Country, CountryMedia, DataSource, LandmarkJobStatus, LandmarkProfile, PopularCity, Weather, WikiSummary } from './types'
import type { Place } from '../planner/types'

const DAY = 86_400_000

export function useCountries() {
  return useQuery({
    queryKey: ['countries'],
    queryFn: () => api<{ source: DataSource; countries: Country[] }>('/countries'),
    staleTime: Infinity,
  })
}

export function useCountryMedia() {
  return useQuery({
    queryKey: ['countries', 'media'],
    queryFn: () => api<{ media: Record<string, CountryMedia>; landmarks: Record<string, LandmarkProfile>; job: LandmarkJobStatus }>('/countries/media'),
    staleTime: DAY,
    // While landmark photos are still being matched in the background, pick up new ones.
    refetchInterval: (q) => (q.state.data?.job.running ? 15_000 : false),
  })
}

export function useCountry(code: string, enabled = true) {
  return useQuery({
    enabled: enabled && !!code,
    queryKey: ['country', code],
    queryFn: () =>
      api<{ source: DataSource; country: Country; media: CountryMedia | null; mediaError: string | null; landmark: LandmarkProfile | null }>(`/countries/${code}`),
    staleTime: DAY,
    refetchInterval: (q) => (q.state.data && !q.state.data.landmark && !q.state.data.mediaError ? 4_000 : false),
  })
}

export function useCountrySummary(code: string, lang: 'zh' | 'en') {
  return useQuery({
    queryKey: ['country', code, 'summary', lang],
    queryFn: () => api<{ requestedLang: 'zh' | 'en'; summary: WikiSummary | null }>(`/countries/${code}/summary?lang=${lang}`),
    staleTime: DAY,
  })
}

export function usePopularCities(code: string) {
  return useQuery({
    queryKey: ['country', code, 'cities'],
    queryFn: () => api<{ cities: PopularCity[]; fetchedAt: string; source: DataSource; landmarksPending: number }>(`/countries/${code}/cities`),
    staleTime: DAY,
    refetchInterval: (q) => (q.state.data?.landmarksPending ? 20_000 : false),
  })
}

export function useWeather(latlng: [number, number] | null | undefined) {
  return useQuery({
    queryKey: ['weather', latlng?.[0], latlng?.[1]],
    queryFn: async () => {
      const r = await untilReady(() => api<Weather & { pending?: boolean }>(`/weather?lat=${latlng![0]}&lng=${latlng![1]}`))
      if (!r) throw new Error('The weather could not be loaded right now — try again in a moment.')
      return r
    },
    enabled: !!latlng,
    staleTime: 30 * 60_000,
  })
}

export type Dish = {
  id: string
  name: { zh: string | null; en: string | null }
  description: { zh: string | null; en: string | null }
  sitelinks: number
  wikipedia: { zh: string | null; en: string | null }
  sourceUrl: string
  image: { file: string; url: string; author: string | null; licence: string | null; licenceUrl: string | null; sourceUrl: string } | null
}

export function useCountryPlaces(code: string) {
  return useQuery({
    queryKey: ['country', code, 'places'],
    queryFn: () => api<{ attractions: Place[]; dishes: Dish[]; dishesError: boolean; source: DataSource }>(`/countries/${code}/places`),
    staleTime: DAY,
    retry: 1,
  })
}
