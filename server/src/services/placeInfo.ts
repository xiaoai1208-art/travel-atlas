import type { ProviderFetcher } from '../providers/fetcher.js'
import { fetchCandidates, attachImages } from '../planner/wikidataSource.js'
import { scoreCandidate } from '../planner/ruleEngine.js'
import type { Candidate, PlanInput } from '../planner/types.js'
import { lookupPlace, searchCities } from './geocode.js'
import type { CityResult } from './geocode.js'
import { haversineKm } from '../planner/geo.js'
import { commonsCredits, fileNameFromWikidataUrl, parseWktPoint, sparql, toCommonsImage, wikipediaSummary } from './wikimedia.js'
import type { CommonsImage } from './wikimedia.js'

export type PlaceFacts = {
  wikidataId: string
  population: number | null
  populationDate: string | null
  elevationM: number | null
  website: string | null
  wikipedia: { zh: string | null; en: string | null }
  image: CommonsImage | null
}

/** Facts about a city from its Wikidata item (CC0); the photo comes with its Commons credit or not at all. */
export async function placeFacts(fetcher: ProviderFetcher, qid: string): Promise<PlaceFacts | null> {
  if (!/^Q\d+$/.test(qid)) return null
  const query = `
SELECT ?pop ?popDate ?elev ?web ?img ?wEn ?wZh WHERE {
  BIND(wd:${qid} AS ?i)
  OPTIONAL { ?i p:P1082 ?ps . ?ps ps:P1082 ?pop . OPTIONAL { ?ps pq:P585 ?popDate } ?ps wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank) }
  OPTIONAL { ?i wdt:P2044 ?elev }
  OPTIONAL { ?i wdt:P856 ?web }
  OPTIONAL { ?i wdt:P18 ?img }
  OPTIONAL { ?wEn schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> }
  OPTIONAL { ?wZh schema:about ?i ; schema:isPartOf <https://zh.wikipedia.org/> }
}
ORDER BY DESC(?popDate)
LIMIT 1`
  const { rows } = await sparql(fetcher, query)
  const r = rows[0]
  if (!r) return { wikidataId: qid, population: null, populationDate: null, elevationM: null, website: null, wikipedia: { zh: null, en: null }, image: null }
  const title = (url: string | undefined) => (url ? decodeURIComponent(url.split('/wiki/')[1] ?? '').replace(/_/g, ' ') || null : null)
  let image: CommonsImage | null = null
  const file = r.img?.value ? fileNameFromWikidataUrl(r.img.value) : null
  if (file) {
    try {
      const credits = await commonsCredits(fetcher, [file])
      if (credits.get(file)) image = toCommonsImage(file, credits, 960)
    } catch {
      image = null // without the licence information the photo is not shown
    }
  }
  return {
    wikidataId: qid,
    population: r.pop?.value ? Math.round(Number(r.pop.value)) : null,
    populationDate: r.popDate?.value?.slice(0, 10) ?? null,
    elevationM: r.elev?.value ? Math.round(Number(r.elev.value)) : null,
    website: r.web?.value ?? null,
    wikipedia: { zh: title(r.wZh?.value), en: title(r.wEn?.value) },
    image,
  }
}

export async function placeSummary(fetcher: ProviderFetcher, facts: PlaceFacts | null, name: string, lang: 'zh' | 'en') {
  const titles = facts?.wikipedia ?? { zh: null, en: null }
  let summary = null
  if (lang === 'zh' && titles.zh) summary = await wikipediaSummary(fetcher, 'zh', titles.zh)
  if (!summary && titles.en) summary = await wikipediaSummary(fetcher, 'en', titles.en)
  if (!summary && !facts) summary = await wikipediaSummary(fetcher, lang, name)
  return summary
}

/** The best-known real places around a city (Wikidata), with photos where credits are available. */
export async function placePlaces(fetcher: ProviderFetcher, place: CityResult): Promise<{ attractions: Candidate[]; food: Candidate[]; total: number }> {
  const input: PlanInput = {
    destination: { name: place.name, displayName: place.displayName, countryCode: place.countryCode, latlng: place.latlng, radiusKm: place.radiusKm, osmUrl: place.osmUrl, wikidataId: place.wikidataId },
    startDate: '2000-01-01',
    endDate: '2000-01-01',
    travellers: 1,
    budget: null,
    currency: 'USD',
    preferences: [],
    keywords: [],
    pace: 'moderate',
  }
  const all = await fetchCandidates(fetcher, input)
  const byScore = (list: Candidate[]) => [...list].sort((a, b) => scoreCandidate(b, input) - scoreCandidate(a, input))
  const attractions = byScore(all.filter((c) => !c.mealOnly)).slice(0, 24)
  const food = byScore(all.filter((c) => c.mealOnly || c.categories.includes('food')))
    .filter((c) => !attractions.includes(c))
    .slice(0, 12)
  await attachImages(fetcher, all, [...attractions, ...food].map((c) => c.id))
  return { attractions, food, total: all.length }
}

/**
 * Open a city known only by its Wikidata ID (e.g. from a country's popular-city list):
 * its OpenStreetMap relation when Wikidata records one (P402), otherwise a Nominatim match
 * carrying the same Wikidata ID or lying near its coordinates; failing both, the Wikidata item itself.
 */
export async function resolveWikidataPlace(fetcher: ProviderFetcher, qid: string, lang: 'zh' | 'en'): Promise<CityResult | null> {
  if (!/^Q\d+$/.test(qid)) return null
  const { rows } = await sparql(
    fetcher,
    `SELECT ?osm ?coord ?iso ?en ?zh WHERE {
  BIND(wd:${qid} AS ?i)
  OPTIONAL { ?i wdt:P402 ?osm }
  OPTIONAL { ?i wdt:P625 ?coord }
  OPTIONAL { ?i wdt:P17 ?c . ?c wdt:P297 ?iso }
  OPTIONAL { ?i rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?i rdfs:label ?zh FILTER(LANG(?zh) = "zh-hans") }
} LIMIT 1`,
  )
  const r = rows[0]
  if (!r) return null
  const osm = Number(r.osm?.value)
  if (Number.isInteger(osm) && osm > 0) {
    const found = await lookupPlace(fetcher, 'relation', osm, lang)
    if (found) return found
  }
  const coord = parseWktPoint(r.coord?.value)
  const iso = r.iso?.value ?? null
  const en = r.en?.value ?? null
  if (en) {
    const hits = (await searchCities(fetcher, en, lang)).filter((h) => !iso || h.countryCode === iso)
    const same = hits.find((h) => h.wikidataId === qid)
    if (same) return same
    const near = coord ? hits.find((h) => haversineKm(h.latlng, coord) < 20) : undefined
    if (near) return near
  }
  if (!coord) return null
  const name = (lang === 'zh' ? (r.zh?.value ?? en) : (en ?? r.zh?.value)) ?? qid
  return {
    name,
    displayName: name,
    countryCode: iso,
    latlng: coord,
    radiusKm: 8,
    osmType: 'wikidata',
    osmId: Number(qid.slice(1)),
    osmUrl: `https://www.wikidata.org/wiki/${qid}`,
    wikidataId: qid,
    placeType: 'city',
  }
}
