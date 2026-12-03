import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { AiPicksResult, GeoPlace, PlaceDetail, PlacePlaces, PoiKind, PoiList } from './types'

const HOUR = 3_600_000

/** Cities, towns, regions and islands — run on submit only (Nominatim forbids search-as-you-type). */
export function usePlaceSearch(q: string, lang: 'zh' | 'en') {
  return useQuery({
    queryKey: ['place-search', q, lang],
    queryFn: () => api<{ results: GeoPlace[] }>(`/geo/cities?q=${encodeURIComponent(q)}&lang=${lang}&scope=all`).then((r) => r.results),
    enabled: q.length >= 2,
    staleTime: 24 * HOUR,
    retry: false,
  })
}

export function usePlaceDetail(osmType: string, osmId: string, lang: 'zh' | 'en') {
  return useQuery({
    queryKey: ['place', osmType, osmId, lang],
    queryFn: () => api<PlaceDetail>(`/geo/place/${osmType}/${osmId}?lang=${lang}`),
    staleTime: 6 * HOUR,
  })
}

export function usePlacePlaces(osmType: string, osmId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['place-places', osmType, osmId],
    queryFn: () => api<PlacePlaces>(`/geo/place/${osmType}/${osmId}/places`),
    enabled,
    staleTime: 6 * HOUR,
    retry: 1,
  })
}

export const placeUrl = (p: Pick<GeoPlace, 'osmType' | 'osmId'>) => `/explore/place/${p.osmType}/${p.osmId}`

/** Where nearby places are looked up: a known OpenStreetMap place, or any point (e.g. a trip's destination). */
export type PlaceTarget = { key: string; path: string; query: string }

export const placeTarget = (p: Pick<GeoPlace, 'osmType' | 'osmId'>): PlaceTarget => ({ key: `${p.osmType}/${p.osmId}`, path: `/geo/place/${p.osmType}/${p.osmId}`, query: '' })

export function areaTarget(a: { latlng: [number, number]; radiusKm: number; name: string; countryCode: string | null }): PlaceTarget {
  const q = new URLSearchParams({ lat: a.latlng[0].toFixed(5), lng: a.latlng[1].toFixed(5), r: String(a.radiusKm), name: a.name })
  if (a.countryCode) q.set('cc', a.countryCode)
  return { key: `area/${q.toString()}`, path: '/geo/area', query: q.toString() }
}

const targetUrl = (t: PlaceTarget, sub: string, extra = '') => `${t.path}/${sub}?${[t.query, extra].filter(Boolean).join('&')}`

export const poisQuery = (target: PlaceTarget, kind: PoiKind, lang: 'zh' | 'en') => ({
  queryKey: ['pois', target.key, kind, lang],
  queryFn: () => api<PoiList>(targetUrl(target, 'pois', `kind=${kind}&lang=${lang}`)),
  staleTime: 6 * HOUR,
})

export function usePois(target: PlaceTarget, kind: PoiKind, lang: 'zh' | 'en') {
  return useQuery({ ...poisQuery(target, kind, lang), retry: 1 })
}

export function useAiPicks(target: PlaceTarget) {
  return useMutation({
    mutationFn: ({ kind, lang }: { kind: PoiKind; lang: 'zh' | 'en' }) => api<AiPicksResult>(targetUrl(target, 'ai'), { method: 'POST', body: { kind, lang } }),
  })
}

export const areaPlacesQuery = (target: PlaceTarget) => ({
  queryKey: ['area-places', target.key],
  queryFn: () => api<PlacePlaces>(targetUrl(target, 'places')),
  staleTime: 6 * HOUR,
})

/** Best-known places (Wikidata) around any point. */
export function useAreaPlaces(target: PlaceTarget, enabled = true) {
  return useQuery({ ...areaPlacesQuery(target), enabled, retry: 1 })
}
