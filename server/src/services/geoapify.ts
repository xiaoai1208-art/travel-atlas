import { isImplausibleHours } from '../planner/openingHours.js'
import type { ProviderFetcher } from '../providers/fetcher.js'

/** What a traveller looks for around a city. Each maps to Geoapify (OpenStreetMap) categories. */
export const POI_KINDS = ['food', 'cafe', 'stay', 'sights'] as const
export type PoiKind = (typeof POI_KINDS)[number]

const CATEGORIES: Record<PoiKind, string> = {
  food: 'catering.restaurant,catering.food_court',
  cafe: 'catering.cafe',
  stay: 'accommodation.hotel,accommodation.guest_house,accommodation.hostel,accommodation.motel,accommodation.apartment,accommodation.chalet',
  sights: 'tourism.sights,tourism.attraction,heritage,entertainment.museum,entertainment.culture,entertainment.zoo,entertainment.aquarium,entertainment.theme_park,entertainment.water_park,leisure.park',
}

/** A real place from OpenStreetMap, served by Geoapify. Fields are only what the source records. */
export type Poi = {
  id: string
  name: string
  /** The sign's own name when `name` is a readable (Latin / Chinese) alternative, e.g. Thai script. */
  localName?: string | null
  kind: PoiKind
  categories: string[]
  latlng: [number, number]
  distanceM: number | null
  address: string | null
  openingHours: string | null
  website: string | null
  phone: string | null
  cuisine: string[]
  /** "vegetarian", "vegan", "halal" when OpenStreetMap marks the place as serving it (yes / only). */
  diet: string[]
  stars: number | null
  brand: string | null
  wikidataId: string | null
  osmUrl: string | null
}

type Feature = {
  properties: {
    place_id: string
    name?: string
    lat: number
    lon: number
    categories?: string[]
    distance?: number
    formatted?: string
    address_line2?: string
    opening_hours?: string
    website?: string
    brand?: string
    contact?: { phone?: string }
    catering?: { cuisine?: string }
    accommodation?: { stars?: number }
    wiki_and_media?: { wikidata?: string }
    datasource?: { sourcename?: string; raw?: Record<string, unknown> }
  }
}

const OSM_TYPES: Record<string, string> = { n: 'node', w: 'way', r: 'relation', node: 'node', way: 'way', relation: 'relation' }
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const plausible = (h: string | null) => (h && !isImplausibleHours(h) ? h : null)

/** Latin or Chinese script (plus digits and punctuation): what this app's readers can read. */
const READABLE = /^[\p{Script=Latin}\p{Script=Han}\d\s\p{P}\p{S}\p{M}]+$/u

function toPoi(f: Feature, kind: PoiKind): Poi | null {
  const p = f.properties
  const raw = p.datasource?.raw ?? {}
  // OpenStreetMap sometimes keeps two spellings in one name ("Ramen-tei;ramentei"): the first is the sign.
  const signName = (str(p.name) ?? str(raw.name))?.split(';')[0]?.trim() || null
  if (!signName) return null
  // "ร้านขจร" means nothing to most readers: use OpenStreetMap's English / international name when
  // there is one, and keep the original next to it.
  let name = signName
  if (!READABLE.test(signName)) {
    const alt = [raw['name:en'], raw['int_name'], raw['name:latin']]
      .map((x) => str(x)?.split(';')[0]?.trim() || null)
      .find((x): x is string => !!x && READABLE.test(x))
    if (alt) name = alt
  }
  const osmType = OSM_TYPES[String(raw.osm_type ?? '')]
  const osmId = raw.osm_id
  const starsRaw = p.accommodation?.stars ?? Number(raw.stars)
  const cuisine = (str(p.catering?.cuisine) ?? str(raw.cuisine) ?? '')
    .split(/[;,]/)
    .map((c) => c.trim())
    .filter(Boolean)
  return {
    id: p.place_id,
    name,
    localName: name !== signName ? signName : null,
    kind,
    categories: p.categories ?? [],
    latlng: [p.lat, p.lon],
    distanceM: typeof p.distance === 'number' ? Math.round(p.distance) : null,
    address: str(p.address_line2) ?? str(p.formatted),
    // Impossible records ("15:00-13:00") are dropped: unknown is better than wrong.
    openingHours: plausible(str(p.opening_hours) ?? str(raw.opening_hours)),
    website: str(p.website) ?? str(raw.website) ?? str(raw['contact:website']),
    phone: str(p.contact?.phone) ?? str(raw.phone) ?? str(raw['contact:phone']),
    cuisine,
    diet: ['vegetarian', 'vegan', 'halal'].filter((d) => /^(yes|only)$/i.test(String(raw[`diet:${d}`] ?? '')) || cuisine.some((c) => c.toLowerCase() === d)),
    stars: Number.isFinite(starsRaw) && starsRaw > 0 && starsRaw <= 7 ? starsRaw : null,
    brand: str(p.brand) ?? str(raw.brand),
    wikidataId: str(p.wiki_and_media?.wikidata) ?? str(raw.wikidata),
    osmUrl: osmType && osmId ? `https://www.openstreetmap.org/${osmType}/${osmId}` : null,
  }
}

/** How useful a listing is to a traveller: independent places with real details first, chains last. */
function usefulness(p: Poi, radiusM: number): number {
  let s = 0
  if (p.wikidataId) s += 1
  if (p.website) s += 0.4
  if (p.openingHours) s += 0.4
  if (p.cuisine.length) s += 0.2
  if (p.stars) s += 0.2
  if (p.brand) s -= 1.2
  if (p.distanceM != null) s -= (p.distanceM / radiusM) * 1.2
  return s
}

/** Real restaurants / cafés / stays / sights around a point (Geoapify Places, data © OpenStreetMap). */
export async function placesNear(fetcher: ProviderFetcher, centre: [number, number], radiusKm: number, kind: PoiKind, lang: 'zh' | 'en', limit = 60): Promise<Poi[]> {
  const [lat, lng] = centre
  const radiusM = Math.round(Math.min(15, Math.max(1.5, radiusKm)) * 1000)
  const url =
    `https://api.geoapify.com/v2/places?categories=${CATEGORIES[kind]}` +
    `&filter=circle:${lng.toFixed(5)},${lat.toFixed(5)},${radiusM}&bias=proximity:${lng.toFixed(5)},${lat.toFixed(5)}` +
    `&limit=${limit}&lang=${lang}`
  const res = await fetcher.fetchJson<{ features?: Feature[] }>('geoapify', { url, auth: { type: 'query', param: 'apiKey' } })
  const seen = new Set<string>()
  const out: Poi[] = []
  for (const f of res.data.features ?? []) {
    const poi = toPoi(f, kind)
    if (!poi) continue
    const key = `${poi.name.toLowerCase()}|${poi.latlng[0].toFixed(3)}|${poi.latlng[1].toFixed(3)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(poi)
  }
  return out.sort((a, b) => usefulness(b, radiusM) - usefulness(a, radiusM))
}
