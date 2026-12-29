import type { ProviderFetcher } from '../providers/fetcher.js'
import { wishSearchWords } from './wishes.js'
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
  // The city's best-known places whatever their type (the Petronas Towers are "office buildings").
  try {
    const { rows } = await sparql(
      fetcher,
      `SELECT ?i WHERE { SERVICE wikibase:around { ?i wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral ; wikibase:radius "${radius}" } ?i wikibase:sitelinks ?sl . FILTER(?sl >= 40) } ORDER BY DESC(?sl) LIMIT 25`,
    )
    for (const r of rows) ids.add(r.i!.value.split('/').pop()!)
  } catch {
    // the usual searches still give the plan
  }
  const foundFor = new Map<string, string>()
  // Must-dos the usual sight types miss ("看红毛猩猩" → a wildlife centre an hour out): searched by word.
  for (const word of wishSearchWords(input.wishes ?? [])) {
    try {
      // A named sight (长城) has many small items of that name (towers, cable car stations): look at more,
      // the best known is chosen after.
      const named = /[\u4e00-\u9fff]|^[A-Z]/.test(word)
      for (const id of await searchIds(fetcher, `nearcoord:${Math.max(radius, 80)}km,${lat},${lng} ${word}`, named ? 20 : 5)) {
        ids.add(id)
        if (named && !foundFor.has(id)) foundFor.set(id, word)
      }
    } catch {
      // the plan still works without them
    }
  }
  if (ids.size === 0) return []
  // Places in the trip's own country only: Johor Bahru's map circle reaches into Singapore, across a border.
  const ok = new Set([input.destination.countryCode, ...(input.segments ?? []).map((s) => s.destination.countryCode)].filter((c): c is string => !!c).map((c) => c.toUpperCase()))
  // Hong Kong's and Macau's sights are filed under China (P17).
  if (ok.has('HK') || ok.has('MO')) ok.add('CN')
  const described = dropUmbrellas(dedupeNearby((await describe(fetcher, [...ids], input.destination.latlng)).filter((c) => !ok.size || !c.countryCode || ok.has(c.countryCode))))
  // Found by the name they said (箭扣长城 for 长城, even when its Chinese label is not in Simplified).
  for (const c of described) if (foundFor.has(c.id)) c.wish = foundFor.get(c.id)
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
// "Former world's tallest buildings" (Eiffel Tower, Petronas Towers) is a record, not a closure: "Former" only
// for kinds of place that close.
const CLOSED_CATEGORY = /^Category:defunct |^Category:former (amusement parks|theme parks|water parks|museums|zoos|aquariums|shopping malls|department stores|theatres|cinemas|restaurants|hotels|tourist attractions|attractions|markets|night markets|stadiums)\b|disestablishments in|\bclosed in \d{4}\b/i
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
    const nm = (x: Candidate) => [x.name.zh, x.name.en].filter((n): n is string => !!n).map((n) => n.toLowerCase().replace(/[\s'’·-]/g, ''))
    // …and one place under two items ("卢浮宫" the palace and "卢浮宫博物馆" in it): a name inside the other's, 300 m apart.
    const sameName = (k: Candidate) => haversineKm(k.latlng, c.latlng) <= 0.3 && nm(k).some((a) => nm(c).some((b) => a.length >= 2 && b.length >= 2 && (a.startsWith(b) || b.startsWith(a))))
    const twin = kept.find((k) => !k.mealOnly && !c.mealOnly && ((haversineKm(k.latlng, c.latlng) <= 0.08 && k.typeIds.some((t) => c.typeIds.includes(t))) || sameName(k)))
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
/** The English and Chinese names say different kinds of place (a museum vs an archive or a library). */
export function kindClash(en: string | null, zh: string): boolean {
  if (!en) return false
  const pairs: Array<[RegExp, RegExp]> = [
    [/\bmuseum\b/i, /档案馆|图书馆/],
    [/\barchives?\b/i, /博物馆|美术馆/],
    [/\blibrary\b/i, /博物馆|档案馆/],
    [/\b(temple|shrine)\b/i, /教堂|清真寺/],
    [/\bmosque\b|\bmasjid\b/i, /教堂|寺庙|神社/],
    [/\b(church|cathedral)\b/i, /清真寺|寺庙|神社/],
  ]
  return pairs.some(([e, z]) => e.test(en) && z.test(zh))
}

/** Kind words of more than one character: an alias must keep it (国家博物馆 is never 国家档案馆). */
const KIND_WORDS = ['博物馆', '美术馆', '图书馆', '档案馆', '纪念馆', '科学馆', '水族馆', '艺术馆', '展览馆', '纪念堂', '公园', '广场', '大厦', '中心', '车站', '神社', '教堂', '清真寺', '大学', '市场', '动物园', '植物园']

export function commonAlias(label: string, alts: string[]): string | null {
  const diff = (a: string, b: string) => [...a].filter((ch, i) => ch !== [...b][i]).length
  const L = [...label]
  const kind = KIND_WORDS.find((w) => label.endsWith(w))
  const cands = [...new Set(alts)].filter((a) => {
    const A = [...a]
    return A.length === L.length && A.length >= 2 && A[A.length - 1] === L[L.length - 1] && (!kind || a.endsWith(kind)) && !!hanOnly(a) && diff(a, label) >= 2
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
SELECT ?i (SAMPLE(?sl) AS ?sitelinks) (GROUP_CONCAT(DISTINCT ?t; separator=" ") AS ?types) (GROUP_CONCAT(DISTINCT ?t2; separator=" ") AS ?parents) (SAMPLE(?coord) AS ?c)
       (SAMPLE(?img) AS ?image) (SAMPLE(?web) AS ?website) (SAMPLE(?addr) AS ?address)
       (SAMPLE(?en) AS ?nameEn) (SAMPLE(?zhHans) AS ?nameZhHans) (SAMPLE(?zhCn) AS ?nameZhCn)
       (SAMPLE(?zhAny) AS ?nameZhAny) (SAMPLE(?ja) AS ?nameJa)
       (SAMPLE(?dEn) AS ?descEn) (SAMPLE(?dZh) AS ?descZh) (SAMPLE(?wEn) AS ?wikiEn) (SAMPLE(?wZh) AS ?wikiZh)
       (SAMPLE(?whsFlag) AS ?whs) (SAMPLE(?disFlag) AS ?dis) (SAMPLE(?chainFlag) AS ?chain) (MAX(?pop) AS ?population) (SAMPLE(?cc) AS ?country) (MAX(?el) AS ?elevation)
WHERE {
  VALUES ?i { ${chunk.map((q) => `wd:${q}`).join(' ')} }
  ?i wikibase:sitelinks ?sl .
  OPTIONAL { ?i wdt:P31 ?t }
  OPTIONAL { ?i wdt:P31/wdt:P279 ?t2 }
  OPTIONAL { ?i wdt:P625 ?coord }
  OPTIONAL { ?i wdt:P18 ?img }
  OPTIONAL { ?i wdt:P856 ?web }
  OPTIONAL { ?i wdt:P6375 ?addr }
  OPTIONAL { ?i wdt:P1082 ?pop }
  OPTIONAL { ?i wdt:P17 ?k . ?k wdt:P297 ?cc }
  OPTIONAL { ?i wdt:P2044 ?el }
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
      let typeIds = (r.types?.value ?? '').split(' ').filter(Boolean).map(qidOf)
      let cls = classify(typeIds)
      // A well-known place of a more exact kind than the app lists (a "Catholic cathedral", a "lattice
      // tower") is taken as the kind just above it.
      if (!cls.known && Number(r.sitelinks?.value ?? 0) >= 20) {
        const parents = (r.parents?.value ?? '').split(' ').filter(Boolean).map(qidOf)
        const up = classify(parents)
        if (up.known) {
          typeIds = [...typeIds, ...parents.filter((t) => classify([t]).known)]
          cls = up
        }
      }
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
      const rawZh = r.nameZhHans?.value ?? r.nameZhCn?.value ?? null
      // A Chinese label of another kind of place than the English one (National Museum → 国家档案馆): not used.
      const nameZh = rawZh && kindClash(nameEn, rawZh) ? null : rawZh
      if (!nameEn && !nameZh) continue
      const han = hanOnly(r.nameZhAny?.value) ?? hanOnly(r.nameJa?.value)
      if (!nameZh && han) hanFallback.set(qid, han)
      const file = r.image?.value ? fileNameFromWikidataUrl(r.image.value) : null
      out.push({
        id: qid,
        ...(r.country?.value ? { countryCode: r.country.value.toUpperCase() } : {}),
        ...(r.elevation?.value ? { elevationM: Math.round(Number(r.elevation.value)) } : {}),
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
