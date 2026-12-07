import type { ProviderFetcher } from '../providers/fetcher.js'
import { searchIds } from '../services/landmarks.js'
import { fillMissingImages, slimImage } from '../services/photoFill.js'
import { commonsCredits, fileNameFromWikidataUrl, parseWktPoint, sparql, toCommonsImage, zhSimplifiedTitles } from '../services/wikimedia.js'
import type { Credit } from '../services/wikimedia.js'
import { isUsableImageFile } from '../services/landmarks.js'
import { classify, groupsFor, SEARCH_GROUPS } from './categories.js'
import { haversineKm } from './geo.js'
import type { Candidate, CandidateImage, Category, PlanInput } from './types.js'

const qidOf = (uri: string) => uri.split('/').pop() ?? uri

/**
 * Real places around the destination, from Wikidata (CC0):
 * one search per relevant group (sorted by how linked-to each item is), then one
 * query for names, descriptions, types, coordinates, photos, websites and addresses.
 * Places that no longer exist are dropped.
 */
const WIDEN_BELOW = 8
const WIDE_KM = 50

export async function fetchCandidates(fetcher: ProviderFetcher, input: PlanInput): Promise<Candidate[]> {
  const [lat, lng] = input.destination.latlng
  const radius = Math.max(3, Math.min(20, Math.round(input.destination.radiusKm)))
  const ids = new Set<string>()
  const search = async (km: number) => {
    for (const g of groupsFor(input.preferences)) {
      const { types, limit } = SEARCH_GROUPS[g]
      const q = `nearcoord:${km}km,${lat},${lng} haswbstatement:${types.map((t) => `P31=${t}`).join('|')}`
      for (const id of await searchIds(fetcher, q, limit)) ids.add(id)
    }
  }
  await search(radius)
  // Small towns (Höfn, Iceland) have few sights in town but notable ones in the surroundings:
  // look further out before giving up, rather than leaving the days empty.
  if (ids.size < WIDEN_BELOW && radius < WIDE_KM) await search(WIDE_KM)
  if (ids.size === 0) return []
  return dedupeNearby(await describe(fetcher, [...ids], input.destination.latlng))
}

/**
 * Wikidata sometimes has two items for one building ("Lebuh Aceh Mosque" and "Acheh Mosque", 20 m
 * apart). Places of the same kind within 80 m count as one; the better-known item stays.
 */
export function dedupeNearby(list: Candidate[]): Candidate[] {
  const sorted = [...list].sort((a, b) => b.sitelinks - a.sitelinks)
  const kept: Candidate[] = []
  for (const c of sorted) {
    const twin = kept.find((k) => !k.mealOnly && !c.mealOnly && haversineKm(k.latlng, c.latlng) <= 0.08 && k.typeIds.some((t) => c.typeIds.includes(t)))
    if (!twin) kept.push(c)
  }
  const keep = new Set(kept)
  return list.filter((c) => keep.has(c))
}

/** Branches of international chains, recognised by name (Wikidata often lists them without a brand). */
const CHAINS = /^(mcdonald|starbucks|kfc\b|kentucky fried|burger king|subway\b|pizza hut|domino'?s|kenny rogers|texas chicken|marrybrown|a&w\b|tim hortons|dunkin|krispy kreme|the coffee bean|coffee bean|baskin|costa coffee|nando'?s|wendy'?s|taco bell|popeyes|carl'?s jr|hard rock cafe|sushi king|secret recipe|old town white coffee|oldtown|tealive|chatime|family ?mart|7-eleven)/i

export function isChainOutlet(name: string | null): boolean {
  return !!name && (CHAINS.test(name.trim()) || /®/.test(name))
}

export async function describe(fetcher: ProviderFetcher, qids: string[], centre: [number, number]): Promise<Candidate[]> {
  const out: Candidate[] = []
  for (let i = 0; i < qids.length; i += 150) {
    const chunk = qids.slice(i, i + 150)
    const query = `
SELECT ?i (SAMPLE(?sl) AS ?sitelinks) (GROUP_CONCAT(DISTINCT ?t; separator=" ") AS ?types) (SAMPLE(?coord) AS ?c)
       (SAMPLE(?img) AS ?image) (SAMPLE(?web) AS ?website) (SAMPLE(?addr) AS ?address)
       (SAMPLE(?en) AS ?nameEn) (SAMPLE(?zhHans) AS ?nameZhHans) (SAMPLE(?zhCn) AS ?nameZhCn)
       (SAMPLE(?dEn) AS ?descEn) (SAMPLE(?dZh) AS ?descZh) (SAMPLE(?wEn) AS ?wikiEn) (SAMPLE(?wZh) AS ?wikiZh)
       (SAMPLE(?whsFlag) AS ?whs) (SAMPLE(?disFlag) AS ?dis) (SAMPLE(?chainFlag) AS ?chain)
WHERE {
  VALUES ?i { ${chunk.map((q) => `wd:${q}`).join(' ')} }
  ?i wikibase:sitelinks ?sl .
  OPTIONAL { ?i wdt:P31 ?t }
  OPTIONAL { ?i wdt:P625 ?coord }
  OPTIONAL { ?i wdt:P18 ?img }
  OPTIONAL { ?i wdt:P856 ?web }
  OPTIONAL { ?i wdt:P6375 ?addr }
  OPTIONAL { ?i rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?i rdfs:label ?zhHans FILTER(LANG(?zhHans) = "zh-hans") }
  OPTIONAL { ?i rdfs:label ?zhCn FILTER(LANG(?zhCn) = "zh-cn") }
  OPTIONAL { ?i schema:description ?dEn FILTER(LANG(?dEn) = "en") }
  OPTIONAL { ?i schema:description ?dZh FILTER(LANG(?dZh) = "zh-hans" || LANG(?dZh) = "zh-cn") }
  OPTIONAL { ?wEn schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> }
  OPTIONAL { ?wZh schema:about ?i ; schema:isPartOf <https://zh.wikipedia.org/> }
  BIND(EXISTS { ?i wdt:P1435 wd:Q9259 } AS ?whsFlag)
  BIND(EXISTS { ?i wdt:P576 [] } || EXISTS { ?i wdt:P5817 wd:Q56556915 } || EXISTS { ?i wdt:P793 wd:Q331483 } AS ?disFlag)
  BIND(EXISTS { ?i wdt:P1716 [] } || EXISTS { ?i wdt:P749 [] } AS ?chainFlag)
}
GROUP BY ?i`
    const { rows } = await sparql(fetcher, query)
    for (const r of rows) {
      if (r.dis?.value === 'true') continue
      const latlng = parseWktPoint(r.c?.value)
      if (!latlng) continue
      const qid = qidOf(r.i!.value)
      const typeIds = (r.types?.value ?? '').split(' ').filter(Boolean).map(qidOf)
      const cls = classify(typeIds)
      if (!cls.known) continue
      const nameEn = r.nameEn?.value ?? null
      // Chain outlets (a McDonald's or Starbucks branch) are not what a traveller looks for in a city's food.
      if (cls.mealOnly && (r.chain?.value === 'true' || isChainOutlet(nameEn))) continue
      // Simplified Chinese only: the bare "zh" label is often Traditional; without a Simplified name, English is used.
      const nameZh = r.nameZhHans?.value ?? r.nameZhCn?.value ?? null
      if (!nameEn && !nameZh) continue
      const file = r.image?.value ? fileNameFromWikidataUrl(r.image.value) : null
      out.push({
        id: qid,
        name: { zh: nameZh, en: nameEn },
        description: { zh: r.descZh?.value ?? null, en: r.descEn?.value ?? null },
        latlng,
        categories: cls.categories as Category[],
        typeIds,
        indoor: cls.indoor,
        mealOnly: cls.mealOnly,
        sitelinks: Number(r.sitelinks?.value ?? 0),
        whs: r.whs?.value === 'true',
        website: r.website?.value ?? null,
        address: r.address?.value ?? null,
        wikipedia: { zh: r.wikiZh?.value ?? null, en: r.wikiEn?.value ?? null },
        sourceUrl: `https://www.wikidata.org/wiki/${qid}`,
        image: file && isUsableImageFile(file) ? { file, url: '', author: null, licence: null, licenceUrl: null, sourceUrl: '' } : null,
        visitMin: cls.visitMin,
        distanceFromCentreKm: Math.round(haversineKm(centre, latlng) * 10) / 10,
      })
    }
  }
  // Items with a Chinese Wikipedia article but no Simplified label: use the article title, converted.
  const missing = out.filter((c) => !c.name.zh && c.wikipedia.zh)
  if (missing.length) {
    try {
      const titleOf = (u: string) => decodeURIComponent(u.split('/wiki/')[1] ?? '').replace(/_/g, ' ')
      const conv = await zhSimplifiedTitles(fetcher, missing.map((c) => titleOf(c.wikipedia.zh!)))
      for (const c of missing) c.name.zh = conv.get(titleOf(c.wikipedia.zh!)) ?? null
    } catch {
      // keep the English name
    }
  }
  return out
}

/** Fill in thumbnail URL + author/licence for the photos of the given places (only those shown). */
export async function attachImages(fetcher: ProviderFetcher, candidates: Candidate[], ids: Iterable<string>): Promise<void> {
  const want = new Set(ids)
  const pending = candidates.filter((c) => want.has(c.id) && c.image && !c.image.url)
  if (pending.length) {
    let credits: Map<string, Credit> | null = null
    try {
      credits = await commonsCredits(fetcher, pending.map((c) => c.image!.file))
    } catch {
      credits = null
    }
    for (const c of pending) {
      // Without credits we cannot show the attribution the licence requires, so the photo is not shown.
      if (!credits || !credits.get(c.image!.file)) {
        c.image = null
        continue
      }
      const img = toCommonsImage(c.image!.file, credits, 500)
      c.image = { file: img.file, url: img.url, author: img.author, licence: img.licence, licenceUrl: img.licenceUrl, sourceUrl: img.sourceUrl }
    }
  }
  // Places with no photo of their own: a real photo of them on Commons, or one taken right next to them.
  // (Geoapify restaurants are not looked up here — they have no Wikidata item.)
  await fillMissingImages(
    fetcher,
    candidates.filter((c) => want.has(c.id) && (c.source ?? 'wikidata') === 'wikidata'),
    (c) => ({ qid: c.id, names: [c.name.en], coords: c.latlng, nearbyRadius: 300 }),
    slimImage,
  )
}
