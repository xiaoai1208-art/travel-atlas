import type { ProviderFetcher } from '../providers/fetcher.js'
import { fillMissingImages } from './photoFill.js'
import { countries } from '../data/countries.js'
import { commonsCredits, fileNameFromWikidataUrl, parseWktPoint, sparql, toCommonsImage } from './wikimedia.js'
import type { CommonsImage } from './wikimedia.js'

export type CountryMedia = {
  code: string
  wikidataId: string
  banner: CommonsImage | null
  wiki: { en: string | null; zh: string | null }
  capital: { wikidataId: string; nameZh: string | null; nameEn: string | null; latlng: [number, number] } | null
}

const QUERY = `
SELECT ?iso ?country ?banner ?enwiki ?zhwiki ?cap ?capCoord ?capZh ?capEn WHERE {
  ?country wdt:P297 ?iso .
  FILTER NOT EXISTS { ?country wdt:P576 [] }
  OPTIONAL { ?country wdt:P948 ?banner }
  OPTIONAL { ?enw schema:about ?country; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?enwiki }
  OPTIONAL { ?zhw schema:about ?country; schema:isPartOf <https://zh.wikipedia.org/>; schema:name ?zhwiki }
  OPTIONAL {
    ?country p:P36 ?capStmt . ?capStmt ps:P36 ?cap .
    FILTER NOT EXISTS { ?capStmt pq:P582 [] }
    ?cap wdt:P625 ?capCoord .
    OPTIONAL { ?cap rdfs:label ?capZh FILTER(LANG(?capZh) = "zh-hans") }
    OPTIONAL { ?cap rdfs:label ?capEn FILTER(LANG(?capEn) = "en") }
  }
}`

const qid = (uri: string) => uri.split('/').pop() ?? uri

let memo: { at: number; value: Map<string, CountryMedia> } | null = null

/**
 * Wikivoyage banner, Wikipedia article titles and capital location for every country,
 * from one Wikidata query (cached 30 days) plus Commons credit lookups (~5 batched calls).
 */
export async function getCountryMedia(fetcher: ProviderFetcher): Promise<Map<string, CountryMedia>> {
  if (memo && Date.now() - memo.at < 3_600_000) return memo.value
  const { rows } = await sparql(fetcher, QUERY)
  const capitalByCode = new Map(countries.map((c) => [c.code, c.capital[0]?.toLowerCase()]))

  // Several rows per country (multiple banners/capitals/items). Score and keep the best one.
  const best = new Map<string, { score: number; row: (typeof rows)[number] }>()
  for (const row of rows) {
    const iso = row.iso?.value
    if (!iso || !capitalByCode.has(iso)) continue
    const capitalMatches = !!row.capEn && row.capEn.value.toLowerCase() === capitalByCode.get(iso)
    const score = (row.enwiki ? 8 : 0) + (row.banner ? 4 : 0) + (capitalMatches ? 2 : 0) + (row.capCoord ? 1 : 0) + (row.capZh ? 0.5 : 0)
    const prev = best.get(iso)
    if (!prev || score > prev.score) best.set(iso, { score, row })
  }

  const bannerFiles = [...best.values()].map((b) => b.row.banner?.value).filter((v): v is string => !!v).map(fileNameFromWikidataUrl)
  const credits = await commonsCredits(fetcher, bannerFiles)

  const value = new Map<string, CountryMedia>()
  for (const [iso, { row }] of best) {
    const capCoord = parseWktPoint(row.capCoord?.value)
    value.set(iso, {
      code: iso,
      wikidataId: qid(row.country!.value),
      banner: row.banner ? toCommonsImage(fileNameFromWikidataUrl(row.banner.value), credits, 960) : null,
      wiki: { en: row.enwiki?.value ?? null, zh: row.zhwiki?.value ?? null },
      capital:
        row.cap && capCoord
          ? { wikidataId: qid(row.cap.value), nameZh: row.capZh?.value ?? null, nameEn: row.capEn?.value ?? null, latlng: capCoord }
          : null,
    })
  }
  memo = { at: Date.now(), value }
  return value
}

export type PopularCity = {
  wikidataId: string
  name: { zh: string | null; en: string | null }
  population: number
  latlng: [number, number]
  image: CommonsImage | null
}

/** Most populous cities of a country according to Wikidata. */
export async function getPopularCities(fetcher: ProviderFetcher, iso: string, limit = 12): Promise<{ cities: PopularCity[]; fetchedAt: string }> {
  // First the population figures alone (one row per figure: with images and labels in the same query a
  // city's rows multiplied and pushed Johor Bahru past the limit), then the details of the biggest.
  const iso2 = iso.replace(/[^A-Z]/g, '')
  const figures = await sparql(
    fetcher,
    `SELECT DISTINCT ?city ?pop ?popDate ?part ?det WHERE {
  ?country wdt:P297 "${iso2}" .
  FILTER NOT EXISTS { ?country wdt:P576 [] }
  ?city wdt:P17 ?country .
  # Any P31 statement, not only the best-ranked (Johor Bahru's preferred type is "city in Malaysia").
  FILTER EXISTS { ?city p:P31/ps:P31 ?type . VALUES ?type { wd:Q515 wd:Q1549591 wd:Q1637706 wd:Q200250 wd:Q5119 wd:Q22865 } }
  FILTER NOT EXISTS { ?city wdt:P576 [] }
  ?city p:P1082 ?ps . ?ps ps:P1082 ?pop ; wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
  OPTIONAL { ?ps pq:P585 ?popDate }
  OPTIONAL { ?ps pq:P518 ?part }
  OPTIONAL { ?ps pq:P459 ?det }
}
ORDER BY DESC(?pop)
LIMIT 3000`,
  )
  const fetchedAt = figures.fetchedAt
  // One population per city: its latest dated figure for the city itself — not one that "applies to part",
  // and not an estimate by another method when plain counts exist (Kuala Lumpur's 9 million is the metro
  // area's) — then the cities by that figure.
  const plain = new Set(figures.rows.filter((r) => !r.part && !r.det).map((r) => r.city!.value))
  const latest = new Map<string, (typeof figures.rows)[number]>()
  for (const r of figures.rows) {
    if (r.part) continue
    if (r.det && plain.has(r.city!.value)) continue
    const id = r.city!.value
    const cur = latest.get(id)
    const d = r.popDate?.value ?? ''
    const cd = cur?.popDate?.value ?? ''
    if (!cur || d > cd || (d === cd && Number(r.pop!.value) < Number(cur.pop!.value))) latest.set(id, r)
  }
  const top = [...latest.values()].sort((a, b) => Number(b.pop!.value) - Number(a.pop!.value)).slice(0, 40)
  const details = top.length
    ? await sparql(
        fetcher,
        `SELECT ?city ?coord ?banner ?img ?zh ?zhAny ?en WHERE {
  VALUES ?city { ${top.map((r) => `wd:${qid(r.city!.value)}`).join(' ')} }
  ?city wdt:P625 ?coord .
  OPTIONAL { ?city wdt:P948 ?banner }
  OPTIONAL { ?city wdt:P18 ?img }
  OPTIONAL { ?city rdfs:label ?zh FILTER(LANG(?zh) = "zh-hans") }
  OPTIONAL { ?city rdfs:label ?zhAny FILTER(LANG(?zhAny) = "zh-cn") }
  OPTIONAL { ?city rdfs:label ?en FILTER(LANG(?en) = "en") }
}`,
      )
    : { rows: [] as typeof figures.rows }
  const info = new Map<string, (typeof details.rows)[number]>()
  for (const d of details.rows) if (!info.has(d.city!.value)) info.set(d.city!.value, d)
  const rows = top.filter((r) => info.has(r.city!.value)).map((r) => ({ ...info.get(r.city!.value)!, ...r }))

  const byCity = new Map<string, PopularCity & { file: string | null }>()
  const seenNames = new Set<string>()
  for (const r of rows) {
    const id = qid(r.city!.value)
    if (byCity.has(id)) continue
    const en = r.en?.value ?? null
    // Drop duplicates such as "Tokyo" (city) next to "Tokyo" (metropolis) — keep the more populous.
    const dedupeKey = (en ?? r.zh?.value ?? id).toLowerCase()
    if (seenNames.has(dedupeKey)) continue
    seenNames.add(dedupeKey)
    const latlng = parseWktPoint(r.coord?.value)
    if (!latlng) continue
    // The city's own Wikidata image (P18) represents the city; the Wikivoyage banner is only a fallback.
    const fileUrl = r.img?.value ?? r.banner?.value
    byCity.set(id, {
      wikidataId: id,
      name: { zh: r.zh?.value ?? r.zhAny?.value ?? null, en },
      population: Math.round(Number(r.pop!.value)),
      latlng,
      image: null,
      file: fileUrl ? fileNameFromWikidataUrl(fileUrl) : null,
    })
    if (byCity.size >= limit) break
  }

  const list = [...byCity.values()]
  const credits = await commonsCredits(fetcher, list.map((c) => c.file).filter((f): f is string => !!f))
  const cities: PopularCity[] = list.map(({ file, ...c }) => ({ ...c, image: file ? toCommonsImage(file, credits, 960) : null }))
  // Cities without a photo of their own: a real Commons photo of the city, or one taken in its centre.
  await fillMissingImages(fetcher, cities, (c) => ({ qid: c.wikidataId, names: [c.name.en], coords: c.latlng, nearbyRadius: 1500 }), (img) => img, 960)
  return { fetchedAt, cities }
}
