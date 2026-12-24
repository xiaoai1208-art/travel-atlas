import type { ProviderFetcher } from '../providers/fetcher.js'
import { haversineKm } from '../planner/geo.js'
import { itemNames, parseWktPoint, sparql, zhSimplifiedTitles } from './wikimedia.js'

/** A city / town found through Nominatim (OpenStreetMap). */
export type CityResult = {
  /** In the reader's language: Simplified Chinese if a Chinese name exists, else the English / local name. */
  name: string
  /** English (or local Latin-script) name, for labels that must not mix scripts. */
  nameEn?: string | null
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
  namedetails?: Record<string, string> | null
  importance?: number
}

const CJK = /[\u3400-\u9fff]/

function toResult(p: NominatimPlace): CityResult & { importance: number } {
  let radiusKm = 8
  if (p.boundingbox) {
    const [s, n, w, e] = p.boundingbox.map(Number)
    radiusKm = haversineKm([s, w], [n, e]) / 2
  }
  return {
    name: p.name || p.display_name.split(',')[0],
    nameEn: p.namedetails?.['name:en'] ?? (p.namedetails?.name && !CJK.test(p.namedetails.name) ? p.namedetails.name : null),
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
export async function searchCities(fetcher: ProviderFetcher, q: string, lang: 'zh' | 'en', opts: { broad?: boolean; country?: string } = {}): Promise<CityResult[]> {
  const query = q.trim()
  const urls: string[] = []
  const base = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&extratags=1&namedetails=1&accept-language=${lang === 'zh' ? 'zh-Hans,zh-CN,zh,en' : 'en'}${opts.country && /^[a-z]{2}(,[a-z]{2})*$/i.test(opts.country) ? `&countrycodes=${opts.country.toLowerCase()}` : ''}`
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
  const ranked = [...found.values()]
    .sort((a, b) => Number(exact(b)) - Number(exact(a)) || b.importance - a.importance)
    .slice(0, 12)
    .map(({ importance: _, ...r }) => r)
  const withCapitals = await addCapitals(fetcher, ranked, lang)
  return lang === 'zh' ? localizeNames(fetcher, withCapitals) : withCapitals
}

const STATE_TYPES = /^(state|province|region|prefecture)$/

/**
 * "槟城" is first of all the state of Penang, whose middle is far from George Town, where a visitor goes.
 * Right after a state / province in the results comes its capital city (Wikidata P36), so the city is
 * one tap away instead of a plan centred on the middle of a whole state.
 */
async function addCapitals(fetcher: ProviderFetcher, results: CityResult[], lang: 'zh' | 'en'): Promise<CityResult[]> {
  const states = results.filter((r) => STATE_TYPES.test(r.placeType) && r.wikidataId && /^Q\d+$/.test(r.wikidataId)).slice(0, 3)
  if (!states.length) return results
  try {
    const { rows } = await sparql(
      fetcher,
      `SELECT ?s ?cap ?coord ?en ?zh WHERE {
  VALUES ?s { ${states.map((r) => `wd:${r.wikidataId}`).join(' ')} }
  ?s wdt:P36 ?cap . ?cap wdt:P625 ?coord .
  OPTIONAL { ?cap rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?cap rdfs:label ?zh FILTER(LANG(?zh) = "zh-hans" || LANG(?zh) = "zh-cn") }
}`,
    )
    const out = [...results]
    for (const st of states) {
      const row = rows.find((r) => r.s?.value.endsWith(`/${st.wikidataId}`))
      const qid = row?.cap?.value.split('/').pop()
      const latlng = parseWktPoint(row?.coord?.value)
      if (!row || !qid || !latlng) continue
      // Already in the list (as itself, or a place right there).
      if (out.some((r) => r.wikidataId === qid || (!STATE_TYPES.test(r.placeType) && haversineKm(r.latlng, latlng) < 3))) continue
      const en = row.en?.value ?? null
      const name = (lang === 'zh' ? (row.zh?.value ?? en) : (en ?? row.zh?.value)) ?? qid
      const at = out.indexOf(st)
      out.splice(at + 1, 0, {
        name,
        nameEn: en,
        displayName: `${name}, ${st.displayName}`,
        countryCode: st.countryCode,
        latlng,
        radiusKm: 6,
        osmType: 'wikidata',
        osmId: Number(qid.slice(1)),
        osmUrl: `https://www.wikidata.org/wiki/${qid}`,
        wikidataId: qid,
        placeType: 'city',
      })
    }
    return out.slice(0, 12)
  } catch {
    return results
  }
}

/**
 * OpenStreetMap's Chinese names are often Traditional ("雷克雅維克") or missing. Use the Simplified
 * name from Wikidata / Chinese Wikipedia instead; with no Chinese name at all, use the English one
 * rather than a mix. Falls back to the names as they were if those services are unavailable.
 */
export async function localizeNames(fetcher: ProviderFetcher, results: CityResult[]): Promise<CityResult[]> {
  try {
    const names = await itemNames(fetcher, results.map((r) => r.wikidataId).filter((q): q is string => !!q))
    // Places without a Wikidata link: try their Chinese name as a Chinese Wikipedia title.
    const loose = results.filter((r) => !r.wikidataId && CJK.test(r.name)).map((r) => r.name)
    const conv = loose.length ? await zhSimplifiedTitles(fetcher, loose) : new Map<string, string>()
    return results.map((r) => {
      const n = r.wikidataId ? names.get(r.wikidataId) : undefined
      const en = r.nameEn ?? n?.en ?? null
      const zh = n?.zh ?? conv.get(r.name) ?? null
      const name = zh ?? (CJK.test(r.name) ? (en ?? r.name) : r.name)
      // OSM writes some places in two scripts ("冰岛 / 冰島"): keep the first form only.
      const displayName = r.displayName
        .split(r.name)
        .join(name)
        .split(', ')
        .map((part) => part.split(' / ')[0])
        .join(', ')
      return { ...r, name, nameEn: en, displayName }
    })
  } catch {
    return results
  }
}

/** One place by its OpenStreetMap id (node / way / relation), as shown on a city page. */
export async function lookupPlace(fetcher: ProviderFetcher, osmType: string, osmId: number, lang: 'zh' | 'en'): Promise<CityResult | null> {
  const letter = { node: 'N', way: 'W', relation: 'R' }[osmType]
  if (!letter || !Number.isInteger(osmId) || osmId <= 0) return null
  const url =
    `https://nominatim.openstreetmap.org/lookup?format=jsonv2&addressdetails=1&extratags=1&namedetails=1&osm_ids=${letter}${osmId}` +
    `&accept-language=${lang === 'zh' ? 'zh-Hans,zh-CN,zh,en' : 'en'}`
  const { data } = await fetcher.fetchJson<NominatimPlace[]>('nominatim', { url })
  const p = data[0]
  if (!p) return null
  const { importance: _, ...r } = toResult(p)
  return lang === 'zh' ? (await localizeNames(fetcher, [r]))[0] : r
}
