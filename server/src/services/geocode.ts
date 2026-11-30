import type { ProviderFetcher } from '../providers/fetcher.js'
import { haversineKm } from '../planner/geo.js'

/** A city / town found through Nominatim (OpenStreetMap). */
export type CityResult = {
  name: string
  displayName: string
  countryCode: string | null
  latlng: [number, number]
  /** Half the diagonal of the place's bounding box, clamped — used as the search radius for attractions. */
  radiusKm: number
  osmType: string
  osmId: number
  osmUrl: string
  wikidataId: string | null
  placeType: string
}

type NominatimPlace = {
  osm_type: string
  osm_id: number
  lat: string
  lon: string
  category?: string
  class?: string
  type: string
  addresstype?: string
  name?: string
  display_name: string
  boundingbox?: [string, string, string, string]
  address?: { country_code?: string }
  extratags?: { wikidata?: string } | null
  importance?: number
}

/**
 * City search. Nominatim's usage policy forbids search-as-you-type, so this is
 * only called when the user submits a query; results are cached for 30 days.
 * Restricted to settlements (cities, towns, villages) so stations and streets with
 * the same name do not crowd out the city. Short Chinese / Japanese names
 * ("京都") are also tried with 市 ("京都市"), which is how OpenStreetMap names cities.
 */
export async function searchCities(fetcher: ProviderFetcher, q: string, lang: 'zh' | 'en'): Promise<CityResult[]> {
  const query = q.trim()
  const queries = [query]
  if (/[\u3400-\u9fff]/.test(query) && !/[市州省県县区]$/.test(query)) queries.push(`${query}市`)
  const found = new Map<string, CityResult & { importance: number }>()
  for (const text of queries) {
    const url =
      'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&extratags=1&limit=8&featureType=settlement' +
      `&accept-language=${lang === 'zh' ? 'zh-CN,zh,en' : 'en'}&q=${encodeURIComponent(text)}`
    const { data } = await fetcher.fetchJson<NominatimPlace[]>('nominatim', { url })
    for (const p of data) {
      const cls = p.category ?? p.class
      if (cls !== 'place' && cls !== 'boundary') continue
      const latlng: [number, number] = [Number(p.lat), Number(p.lon)]
      let radiusKm = 8
      if (p.boundingbox) {
        const [s, n, w, e] = p.boundingbox.map(Number)
        radiusKm = haversineKm([s, w], [n, e]) / 2
      }
      const wikidataId = p.extratags?.wikidata ?? null
      const key = wikidataId ?? `${p.osm_type}/${p.osm_id}`
      if (found.has(key)) continue
      found.set(key, {
        name: p.name || p.display_name.split(',')[0],
        displayName: p.display_name,
        countryCode: p.address?.country_code?.toUpperCase() ?? null,
        latlng,
        radiusKm: Math.round(Math.min(15, Math.max(3, radiusKm)) * 10) / 10,
        osmType: p.osm_type,
        osmId: p.osm_id,
        osmUrl: `https://www.openstreetmap.org/${p.osm_type}/${p.osm_id}`,
        wikidataId,
        placeType: p.addresstype ?? p.type,
        importance: p.importance ?? 0,
      })
    }
  }
  // Places whose own name matches what was typed come first, then by Nominatim's importance.
  const norm = (x: string) => x.toLowerCase().replace(/[市州省県县区]$/, '')
  const exact = (r: CityResult) => r.name.split('/').some((n) => norm(n) === norm(query))
  return [...found.values()]
    .sort((a, b) => Number(exact(b)) - Number(exact(a)) || b.importance - a.importance)
    .map(({ importance: _, ...r }) => r)
}
