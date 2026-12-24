import type { ProviderFetcher } from '../providers/fetcher.js'
import { searchIds } from '../services/landmarks.js'
import { fillMissingImages, slimImage } from '../services/photoFill.js'
import { commonsCredits, fileNameFromWikidataUrl, parseWktPoint, sparql, toCommonsImage, zhSimplifiedTitles } from '../services/wikimedia.js'
import type { Credit } from '../services/wikimedia.js'
import { isUsableImageFile } from '../services/landmarks.js'
import { ADMIN_AREA, classify, groupsFor, isFullDay, isResortUmbrella, NEIGHBORHOOD, SEARCH_GROUPS } from './categories.js'
import { haversineKm } from './geo.js'
import type { Candidate, Category, PlanInput } from './types.js'

const qidOf = (uri: string) => uri.split('/').pop() ?? uri

/** Wikidata "state of use" (P5817) values that mean a visitor cannot go in (checked on Wikidata 2026-12-09). */
const CLOSED_STATES = [
  'Q56556915', // demolished or destroyed
  'Q104664889', // permanently closed
  'Q55653430', // temporarily closed
  'Q55570340', // closed to the public
  'Q63065035', // abandoned
  'Q11639308', // decommissioned
  'Q56651571', // out of service
  'Q111802839', // not in operation
  'Q125582222', // abolished
  'Q63187954', // structure under reconstruction
  'Q12377751', // under construction
  'Q110713763', // built but not yet in use
  'Q811683', // proposed
  'Q30108381', // cancelled
  'Q97317113', // on hold
]
  .map((q) => `wd:${q}`)
  .join(' ')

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
  const described = dropUmbrellas(dedupeNearby(await describe(fetcher, [...ids], input.destination.latlng)))
  return dropClosedPerWikipedia(fetcher, described)
}

/**
 * "Tokyo Disney Resort" is the area around Tokyo Disneyland and DisneySea, not a third park: an
 * amusement-park item that is also a resort is dropped when a real park lies within 3 km.
 */
export function dropUmbrellas(list: Candidate[]): Candidate[] {
  return list.filter((c) => !(isResortUmbrella(c) && list.some((o) => o !== c && isFullDay(o) && !isResortUmbrella(o) && haversineKm(o.latlng, c.latlng) <= 3)))
}

/**
 * Wikidata often has no closure date for a place that has shut (Tokyo One Piece Tower closed in 2020 but
 * its item says nothing). English Wikipedia files such pages under categories like "Defunct amusement
 * parks in Japan" or "2020 disestablishments in Japan": those places are dropped. "Destroyed in World
 * War II" or "demolished" categories are not used — many rebuilt temples and castles carry them.
 */
const CLOSED_CATEGORY = /^Category:(defunct |former )|disestablishments in|\bclosed in \d{4}\b/i
export async function dropClosedPerWikipedia(fetcher: ProviderFetcher, list: Candidate[]): Promise<Candidate[]> {
  const titleOf = (u: string) => decodeURIComponent(u.split('/wiki/')[1] ?? '').replace(/_/g, ' ')
  const withPage = list.filter((c) => !c.mealOnly && c.wikipedia.en)
  const closed = new Set<string>()
  try {
    for (let i = 0; i < withPage.length; i += 50) {
      const chunk = withPage.slice(i, i + 50)
      const url =
        'https://en.wikipedia.org/w/api.php?action=query&format=json&prop=categories&cllimit=max&clshow=!hidden&redirects=1&titles=' +
        encodeURIComponent(chunk.map((c) => titleOf(c.wikipedia.en!)).join('|'))
      const res = await fetcher.fetchJson<{
        query?: { pages?: Record<string, { title: string; categories?: Array<{ title: string }> }>; redirects?: Array<{ from: string; to: string }>; normalized?: Array<{ from: string; to: string }> }
      }>('wikipedia', { url })
      const q = res.data.query ?? {}
      const final = (t: string) => {
        const n = q.normalized?.find((x) => x.from === t)?.to ?? t
        return q.redirects?.find((x) => x.from === n)?.to ?? n
      }
      const shut = new Set(Object.values(q.pages ?? {}).filter((p) => (p.categories ?? []).some((cat) => CLOSED_CATEGORY.test(cat.title))).map((p) => p.title))
      for (const c of chunk) if (shut.has(final(titleOf(c.wikipedia.en!)))) closed.add(c.id)
    }
  } catch {
    // Optional check: without Wikipedia the Wikidata closure markers still apply.
  }
  return closed.size ? list.filter((c) => !closed.has(c.id)) : list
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

/** A name in Chinese characters only (a Japanese name with kana, or Latin letters, is not one). */
const hanOnly = (s: string | null | undefined) => (s && /^[\u3400-\u9fff\uf900-\ufaff々·・\s]+$/.test(s) ? s.replace(/・/g, '·') : null)

/**
 * The name most people know a place by, when Wikidata's Chinese label is its official name
 * (鹿苑寺 → 金阁寺, 慈照寺 → 银阁寺): one Simplified alias of the same length and kind (same last
 * character) that differs in at least two characters. Spelling variants of one name count once; two
 * different candidates mean it is not clear, and nothing is added.
 */
export function commonAlias(label: string, alts: string[]): string | null {
  const diff = (a: string, b: string) => [...a].filter((ch, i) => ch !== [...b][i]).length
  const L = [...label]
  const cands = [...new Set(alts)].filter((a) => {
    const A = [...a]
    return A.length === L.length && A.length >= 2 && A[A.length - 1] === L[L.length - 1] && !!hanOnly(a) && diff(a, label) >= 2
  })
  const groups: string[] = []
  for (const a of cands) if (!groups.some((g) => diff(g, a) <= 1)) groups.push(a)
  return groups.length === 1 ? groups[0]! : null
}

async function zhAliases(fetcher: ProviderFetcher, qids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  for (let i = 0; i < qids.length; i += 150) {
    const chunk = qids.slice(i, i + 150)
    const { rows } = await sparql(
      fetcher,
      `SELECT ?i (GROUP_CONCAT(DISTINCT ?a; separator="|") AS ?alts) WHERE {
  VALUES ?i { ${chunk.map((q) => `wd:${q}`).join(' ')} }
  ?i skos:altLabel ?a FILTER(LANG(?a) = "zh-hans" || LANG(?a) = "zh-cn")
} GROUP BY ?i`,
    )
    for (const r of rows) out.set(qidOf(r.i!.value), (r.alts?.value ?? '').split('|').filter(Boolean))
  }
  return out
}

export async function describe(fetcher: ProviderFetcher, qids: string[], centre: [number, number]): Promise<Candidate[]> {
  const out: Candidate[] = []
  // Chinese characters to fall back on when there is no Simplified name (Traditional, or a Japanese kanji name).
  const hanFallback = new Map<string, string>()
  for (let i = 0; i < qids.length; i += 150) {
    const chunk = qids.slice(i, i + 150)
    const query = `
SELECT ?i (SAMPLE(?sl) AS ?sitelinks) (GROUP_CONCAT(DISTINCT ?t; separator=" ") AS ?types) (SAMPLE(?coord) AS ?c)
       (SAMPLE(?img) AS ?image) (SAMPLE(?web) AS ?website) (SAMPLE(?addr) AS ?address)
       (SAMPLE(?en) AS ?nameEn) (SAMPLE(?zhHans) AS ?nameZhHans) (SAMPLE(?zhCn) AS ?nameZhCn)
       (SAMPLE(?zhAny) AS ?nameZhAny) (SAMPLE(?ja) AS ?nameJa)
       (SAMPLE(?dEn) AS ?descEn) (SAMPLE(?dZh) AS ?descZh) (SAMPLE(?wEn) AS ?wikiEn) (SAMPLE(?wZh) AS ?wikiZh)
       (SAMPLE(?whsFlag) AS ?whs) (SAMPLE(?disFlag) AS ?dis) (SAMPLE(?chainFlag) AS ?chain) (MAX(?pop) AS ?population)
WHERE {
  VALUES ?i { ${chunk.map((q) => `wd:${q}`).join(' ')} }
  ?i wikibase:sitelinks ?sl .
  OPTIONAL { ?i wdt:P31 ?t }
  OPTIONAL { ?i wdt:P625 ?coord }
  OPTIONAL { ?i wdt:P18 ?img }
  OPTIONAL { ?i wdt:P856 ?web }
  OPTIONAL { ?i wdt:P6375 ?addr }
  OPTIONAL { ?i wdt:P1082 ?pop }
  OPTIONAL { ?i rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?i rdfs:label ?zhHans FILTER(LANG(?zhHans) = "zh-hans") }
  OPTIONAL { ?i rdfs:label ?zhCn FILTER(LANG(?zhCn) = "zh-cn") }
  OPTIONAL { ?i rdfs:label ?zhAny FILTER(LANG(?zhAny) = "zh" || LANG(?zhAny) = "zh-hant" || LANG(?zhAny) = "zh-tw" || LANG(?zhAny) = "zh-hk") }
  OPTIONAL { ?i rdfs:label ?ja FILTER(LANG(?ja) = "ja") }
  OPTIONAL { ?i schema:description ?dEn FILTER(LANG(?dEn) = "en") }
  OPTIONAL { ?i schema:description ?dZh FILTER(LANG(?dZh) = "zh-hans" || LANG(?dZh) = "zh-cn") }
  OPTIONAL { ?wEn schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> }
  OPTIONAL { ?wZh schema:about ?i ; schema:isPartOf <https://zh.wikipedia.org/> }
  BIND(EXISTS { ?i wdt:P1435 wd:Q9259 } AS ?whsFlag)
  # Gone or not open: dissolved, an official closure date, a demolition event, or a state of use such as
  # permanently / temporarily closed, closed to the public, abandoned, under (re)construction, decommissioned.
  BIND(EXISTS { ?i wdt:P576 [] } || EXISTS { ?i wdt:P3999 [] } || EXISTS { ?i wdt:P793 wd:Q331483 } ||
       EXISTS { VALUES ?gone { ${CLOSED_STATES} } ?i wdt:P5817 ?gone } AS ?disFlag)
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
      const sitelinks = Number(r.sitelinks?.value ?? 0)
      // Neighbourhoods: only well-known ones (Bukchon, Harajuku), and not plain administrative areas
      // (a Tokyo chōchō or Korean dong) unless they are famous in their own right (Ginza, Akihabara).
      if (typeIds.includes(NEIGHBORHOOD) && typeIds.filter((t) => t !== NEIGHBORHOOD).every((t) => !classify([t]).known)) {
        if (sitelinks < 7 || (typeIds.some((t) => ADMIN_AREA.has(t)) && sitelinks < 30)) continue
        // A whole ward or town (Toshima, ~300,000 people) is not a district to walk around.
        if (Number(r.population?.value ?? 0) >= 10_000) continue
      }
      const nameEn = r.nameEn?.value ?? null
      // Chain outlets (a McDonald's or Starbucks branch) are not what a traveller looks for in a city's food.
      if (cls.mealOnly && (r.chain?.value === 'true' || isChainOutlet(nameEn))) continue
      // Simplified Chinese only: the bare "zh" label is often Traditional; without a Simplified name, English is used.
      const nameZh = r.nameZhHans?.value ?? r.nameZhCn?.value ?? null
      if (!nameEn && !nameZh) continue
      const han = hanOnly(r.nameZhAny?.value) ?? hanOnly(r.nameJa?.value)
      if (!nameZh && han) hanFallback.set(qid, han)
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
        sitelinks,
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
  // Still none: the Traditional or Japanese name in characters reads better in a Chinese plan than romaji
  // ("高瀬川二条苑", not "Takasegawa Nijōen").
  for (const c of out) if (!c.name.zh && hanFallback.has(c.id)) c.name.zh = hanFallback.get(c.id)!
  // Famous places better known by another name: "鹿苑寺（金阁寺）".
  const famous = out.filter((c) => c.name.zh && c.sitelinks >= 30)
  if (famous.length) {
    try {
      const aka = await zhAliases(fetcher, famous.map((c) => c.id))
      for (const c of famous) {
        const a = commonAlias(c.name.zh!, aka.get(c.id) ?? [])
        if (a) c.name.zh = `${c.name.zh}（${a}）`
      }
    } catch {
      // the label alone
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
