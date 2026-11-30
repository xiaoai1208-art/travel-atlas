import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Country, CountryMedia, DataSource, LandmarkJobStatus, LandmarkProfile, PopularCity, Weather, WikiSummary } from './types'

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

export function useCountry(code: string) {
  return useQuery({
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
    queryFn: () => api<Weather>(`/weather?lat=${latlng![0]}&lng=${latlng![1]}`),
    enabled: !!latlng,
    staleTime: 30 * 60_000,
  })
}
