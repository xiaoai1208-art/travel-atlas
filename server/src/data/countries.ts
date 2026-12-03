import { createRequire } from 'node:module'

/**
 * Country reference data from the `world-countries` package
 * (mledoze/countries, ODbL 1.0). Bundled, so it works offline and costs no API calls.
 */
type RawCountry = {
  name: { common: string; official: string }
  cca2: string
  cca3: string
  independent: boolean | null
  unMember: boolean
  currencies: Record<string, { name: string; symbol?: string }> | null
  capital: string[] | null
  region: string
  subregion: string
  languages: Record<string, string> | null
  translations: Record<string, { common: string; official: string }>
  latlng: [number, number]
  landlocked: boolean
  area: number
}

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

export const COUNTRY_DATA_SOURCE = {
  name: 'world-countries (mledoze/countries)',
  url: 'https://github.com/mledoze/countries',
  licence: 'ODbL 1.0',
}

function continentOf(region: string, subregion: string): Continent {
  switch (region) {
    case 'Asia':
      return 'asia'
    case 'Europe':
      return 'europe'
    case 'Africa':
      return 'africa'
    case 'Oceania':
      return 'oceania'
    case 'Antarctic':
      return 'antarctica'
    case 'Americas':
      return subregion === 'South America' ? 'south_america' : 'north_america'
    default:
      return 'antarctica'
  }
}

const require = createRequire(import.meta.url)
const raw = require('world-countries/countries.json') as RawCountry[]

/**
 * Corrections to the dataset's Chinese names: a few are in Traditional characters, Dominica and the
 * Dominican Republic are swapped from standard usage, and the two Saint Martins share one name.
 */
export const ZH_FIX: Record<string, { zh: string; officialZh: string }> = {
  BQ: { zh: '荷兰加勒比区', officialZh: '荷兰加勒比区' },
  DM: { zh: '多米尼克', officialZh: '多米尼克国' },
  DO: { zh: '多米尼加', officialZh: '多米尼加共和国' },
  MK: { zh: '北马其顿', officialZh: '北马其顿共和国' },
  TW: { zh: '台湾', officialZh: '中华民国' },
  MF: { zh: '法属圣马丁', officialZh: '法属圣马丁' },
  SX: { zh: '荷属圣马丁', officialZh: '荷属圣马丁' },
  CC: { zh: '科科斯（基林）群岛', officialZh: '科科斯（基林）群岛' },
}

export const countries: Country[] = raw
  .map((c) => ({
    code: c.cca2,
    cca3: c.cca3,
    name: {
      en: c.name.common,
      zh: ZH_FIX[c.cca2]?.zh ?? c.translations.zho?.common ?? c.name.common,
      officialEn: c.name.official,
      officialZh: ZH_FIX[c.cca2]?.officialZh ?? c.translations.zho?.official ?? c.name.official,
    },
    continent: continentOf(c.region, c.subregion),
    region: c.region,
    subregion: c.subregion,
    capital: c.capital ?? [],
    currencies: Object.entries(c.currencies ?? {}).map(([code, v]) => ({ code, name: v.name, symbol: v.symbol ?? null })),
    languages: Object.entries(c.languages ?? {}).map(([code, name]) => ({ code, name })),
    latlng: c.latlng,
    areaKm2: c.area,
    landlocked: c.landlocked,
    independent: c.independent ?? false,
    unMember: c.unMember,
  }))
  .sort((a, b) => a.name.en.localeCompare(b.name.en))

const byCode = new Map(countries.map((c) => [c.code, c]))

export function getCountry(code: string): Country | undefined {
  return byCode.get(code.toUpperCase())
}
