import type { MessageKey } from '../../i18n/zh'

const TYPES: Record<string, MessageKey> = {
  city: 'place.type.city',
  town: 'place.type.town',
  village: 'place.type.village',
  hamlet: 'place.type.village',
  municipality: 'place.type.municipality',
  county: 'place.type.county',
  district: 'place.type.district',
  city_district: 'place.type.district',
  borough: 'place.type.district',
  suburb: 'place.type.district',
  quarter: 'place.type.district',
  state: 'place.type.region',
  province: 'place.type.region',
  region: 'place.type.region',
  state_district: 'place.type.region',
  island: 'place.type.island',
  islet: 'place.type.island',
  archipelago: 'place.type.archipelago',
  peninsula: 'place.type.peninsula',
  country: 'place.type.country',
}

/** "城市", "岛屿"… — falls back to a generic "地点" for OpenStreetMap types not listed here. */
export function placeTypeLabel(type: string, t: (key: MessageKey) => string): string {
  return t(TYPES[type] ?? 'place.type.place')
}
