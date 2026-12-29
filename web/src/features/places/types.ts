import type { CommonsImageData, WikiSummary } from '../explore/types'
import type { Place } from '../planner/types'

/** A city, town, region or island from OpenStreetMap (Nominatim). */
export type GeoPlace = {
  name: string
  /** English name when the shown name is another language ("蒲种" → "Puchong"). */
  nameEn?: string | null
  displayName: string
  countryCode: string | null
  latlng: [number, number]
  radiusKm: number
  osmType: string
  osmId: number
  osmUrl: string
  wikidataId: string | null
  placeType: string
}

export type PlaceFacts = {
  wikidataId: string
  population: number | null
  populationDate: string | null
  elevationM: number | null
  website: string | null
  wikipedia: { zh: string | null; en: string | null }
  image: (CommonsImageData & { title?: string | null }) | null
}

/** photo: a found Commons photo when the place has none of its own (facts.image). */
export type PlaceDetail = { place: GeoPlace; facts: PlaceFacts | null; factsError: boolean; summary: WikiSummary | null; photo?: CommonsImageData | null }
export type PlacePlaces = { attractions: Place[]; food: Place[]; total: number }

export type PoiKind = 'food' | 'cafe' | 'stay' | 'sights'

export type Poi = {
  id: string
  name: string
  kind: PoiKind
  categories: string[]
  latlng: [number, number]
  distanceM: number | null
  address: string | null
  openingHours: string | null
  website: string | null
  phone: string | null
  cuisine: string[]
  /** Diets OpenStreetMap marks the place as serving (diet:vegetarian=yes …). */
  diet?: string[]
  stars: number | null
  brand: string | null
  wikidataId: string | null
  osmUrl: string | null
}

export type PoiList = { configured: boolean; kind: PoiKind; items: Poi[]; source: { name: string; url: string; attribution: string; licence: string } }

export type AiPicksResult = {
  kind: PoiKind
  summary: string
  picks: Array<{ id: string; reason: string; source: 'geoapify' | 'wikidata'; ref: string; name: string }>
  mustTry: Array<{ name: string; note: string }>
  model: string
  provider: string
  generatedAt: string
}
