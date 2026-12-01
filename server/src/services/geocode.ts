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

function toResult(p: NominatimPlace): CityResult & { importance: number } {
  let radiusKm = 8
  if (p.boundingbox) {
    const [s, n, w, e] = p.boundingbox.map(Number)
    radiusKm = haversineKm([s, w], [n, e]) / 2
  }
  return {
    name: p.name || p.display_name.split(',')[0],
    displayName: p.display_name,
    countryCode: p.address?.country_code?.toUpperCase() ?? null,
    latlng: [Number(p.lat), Number(p.lon)],
    radiusKm: Math.round(Math.min(15, Math.max(3, radiusKm)) * 10) / 10,
    osmType: p.osm_type,
    osmId: p.osm_id,
    osmUrl: `https://www.openstreetmap.org/${p.osm_type}/${p.osm_id}`,
    wikidataId: p.extratags?.wikidata ?? null,
    placeType: p.addresstype ?? p.type,
    importance: p.importance ?? 0,
  }
}

/** Places a traveller can look up: settlements, regions and islands (not stations, shops or streets). */
const AREA_CLASSES = new Set(['place', 'boundary'])
const AREA_TYPES = new Set(['island', 'archipelago', 'islet', 'peninsula'])

/**
 * City / region search. Nominatim's usage policy forbids search-as-you-type, so this is
 * only called when the user submits a query; results are cached for 30 days.
 * The settlement search keeps stations and streets with the same name from crowding out
 * the city; with `broad`, a second search adds regions, states and islands. Short Chinese /
 * Japanese names ("京都") are also tried with 市 ("京都市"), which is how OpenStreetMap names cities.
 */
export async function searchCities(fetcher: ProviderFetcher, q: string, lang: 'zh' | 'en', opts: { broad?: boolean } = {}): Promise<CityResult[]> {
  const query = q.trim()
  const urls: string[] = []
  const base = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&extratags=1&accept-language=${lang === 'zh' ? 'zh-Hans,zh-CN,zh,en' : 'en'}`
  const texts = [query]
  if (/[\u3400-\u9fff]/.test(query) && !/[市州省県县区岛島]$/.test(query)) texts.push(`${query}市`)
  for (const text of texts) urls.push(`${base}&limit=8&featureType=settlement&q=${encodeURIComponent(text)}`)
  if (opts.broad) urls.push(`${base}&limit=10&q=${encodeURIComponent(query)}`)
  const found = new Map<string, CityResult & { importance: number }>()
  for (const url of urls) {
    const { data } = await fetcher.fetchJson<NominatimPlace[]>('nominatim', { url })
    for (const p of data) {
      const cls = p.category ?? p.class ?? ''
      if (!AREA_CLASSES.has(cls) && !AREA_TYPES.has(p.type)) continue
      const r = toResult(p)
      const key = r.wikidataId ?? `${r.osmType}/${r.osmId}`
      if (!found.has(key)) found.set(key, r)
    }
  }
  // Places whose own name matches what was typed come first, then by Nominatim's importance.
  const norm = (x: string) =>
    x
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[市州省県县区]$/, '')
  const exact = (r: CityResult) => r.name.split('/').some((n) => norm(n) === norm(query))
  return [...found.values()]
    .sort((a, b) => Number(exact(b)) - Number(exact(a)) || b.importance - a.importance)
    .slice(0, 12)
    .map(({ importance: _, ...r }) => r)
}

/** One place by its OpenStreetMap id (node / way / relation), as shown on a city page. */
export async function lookupPlace(fetcher: ProviderFetcher, osmType: string, osmId: number, lang: 'zh' | 'en'): Promise<CityResult | null> {
  const letter = { node: 'N', way: 'W', relation: 'R' }[osmType]
  if (!letter || !Number.isInteger(osmId) || osmId <= 0) return null
  const url =
    `https://nominatim.openstreetmap.org/lookup?format=jsonv2&addressdetails=1&extratags=1&osm_ids=${letter}${osmId}` +
    `&accept-language=${lang === 'zh' ? 'zh-Hans,zh-CN,zh,en' : 'en'}`
  const { data } = await fetcher.fetchJson<NominatimPlace[]>('nominatim', { url })
  const p = data[0]
  if (!p) return null
  const { importance: _, ...r } = toResult(p)
  return r
}
