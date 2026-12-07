export type Continent = 'asia' | 'europe' | 'africa' | 'north_america' | 'south_america' | 'oceania' | 'antarctica'

export type Country = {
  code: string
  cca3: string
  name: { en: string; zh: string; officialEn: string; officialZh: string }
  continent: Continent
  region: string
  subregion: string
  capital: string[]
  currencies: Array<{ code: string; name: string; symbol: string | null }>
  languages: Array<{ code: string; name: string }>
  latlng: [number, number]
  areaKm2: number
  landlocked: boolean
  independent: boolean
  unMember: boolean
}

export type DataSource = { name: string; url: string; licence: string }

export type CommonsImageData = {
  file: string
  url: string
  largeUrl: string
  fullUrl?: string
  srcset?: Array<{ width: number; url: string }>
  author: string | null
  licence: string | null
  licenceUrl: string | null
  sourceUrl: string
  width?: number | null
  height?: number | null
  via?: 'depicts' | 'category' | 'search' | 'nearby'
  distanceM?: number
}

export type LandmarkRef = { qid: string; nameEn: string | null; nameZh: string | null }

/** Country/city → iconic landmark mapping with its verified photo. */
export type LandmarkProfile = {
  subjectType: 'country' | 'city'
  subjectKey: string
  status: 'curated' | 'auto' | 'none'
  method: string
  note: string
  primary: LandmarkRef | null
  secondary: LandmarkRef[]
  image: CommonsImageData | null
  updatedAt: string
}

export type LandmarkJobStatus = { running: boolean; current: string | null; queued: number; doneThisRun: number }

export type CountryMedia = {
  code: string
  wikidataId: string
  banner: CommonsImageData | null
  wiki: { en: string | null; zh: string | null }
  capital: { wikidataId: string; nameZh: string | null; nameEn: string | null; latlng: [number, number] } | null
}

export type WikiSummary = { lang: 'zh' | 'en'; title: string; extract: string; url: string; licence: string; fetchedAt: string }

export type PopularCity = {
  wikidataId: string
  name: { zh: string | null; en: string | null }
  population: number
  latlng: [number, number]
  /** The city's own Wikidata photo. */
  image: CommonsImageData | null
  /** The city's iconic landmark, once matched. */
  landmark: { primary: LandmarkRef | null; image: CommonsImageData; status: 'curated' | 'auto' | 'none' } | null
}

export type Weather = {
  latlng: [number, number]
  timezone: string
  current: { time: string; temperatureC: number; weatherCode: number; windKmh: number; humidity: number } | null
  daily: Array<{ date: string; weatherCode: number; maxC: number; minC: number; precipitationProbability: number | null }>
  source: { provider: string; url: string; licence: string; fetchedAt: string; stale: boolean }
}
