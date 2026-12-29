import type { ProviderFetcher } from '../providers/fetcher.js'
import { haversineKm } from '../planner/geo.js'
import { itemNames, parseWktPoint, sparql, zhSimplifiedTitles } from './wikimedia.js'
import { getCountry } from '../data/countries.js'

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
  /** Its own name (or one of its other names) is exactly what was typed. */
  exact?: boolean
  /** Wikidata sitelinks: how well known it is (only for Wikidata results). */
  fame?: number
  /** Matched by one of its other names only (Saba, whose alias is 沙巴) — after places with that name. */
  aliasOnly?: boolean
  /** Its area (Wikidata), for telling a big island (Hokkaido) from a small one. */
  areaKm2?: number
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

/**
 * Chinese names travellers use that the map data does not have as a name (or has for a better-known place
 * elsewhere): looked up by the English name in that country too. 乔治敦 is Guyana's capital, but in
 * Malaysia it is Penang's George Town.
 */
export const ZH_ALIASES: Record<string, Array<{ cc: string; en: string }>> = {
  乔治敦: [{ cc: 'MY', en: 'George Town, Penang' }],
  乔治市: [{ cc: 'MY', en: 'George Town, Penang' }],
  亚庇: [{ cc: 'MY', en: 'Kota Kinabalu' }],
  新山: [{ cc: 'MY', en: 'Johor Bahru' }],
  兰卡威: [{ cc: 'MY', en: 'Langkawi' }],
  浮罗交怡: [{ cc: 'MY', en: 'Langkawi' }],
  槟城: [{ cc: 'MY', en: 'Penang' }],
  马六甲: [{ cc: 'MY', en: 'Malacca' }],
  怡保: [{ cc: 'MY', en: 'Ipoh' }],
  古晋: [{ cc: 'MY', en: 'Kuching' }],
  仙本那: [{ cc: 'MY', en: 'Semporna' }],
  金马伦: [{ cc: 'MY', en: 'Cameron Highlands' }],
  云顶: [{ cc: 'MY', en: 'Genting Highlands' }],
  清迈: [{ cc: 'TH', en: 'Chiang Mai' }],
  青迈: [{ cc: 'TH', en: 'Chiang Mai' }],
  JB: [{ cc: 'MY', en: 'Johor Bahru' }],
  KL: [{ cc: 'MY', en: 'Kuala Lumpur' }],
  KK: [{ cc: 'MY', en: 'Kota Kinabalu' }],
  芭提雅: [{ cc: 'TH', en: 'Pattaya' }],
  苏梅岛: [{ cc: 'TH', en: 'Ko Samui' }],
  甲米: [{ cc: 'TH', en: 'Krabi' }],
  岘港: [{ cc: 'VN', en: 'Da Nang' }],
  芽庄: [{ cc: 'VN', en: 'Nha Trang' }],
  胡志明市: [{ cc: 'VN', en: 'Ho Chi Minh City' }],
  西贡: [{ cc: 'VN', en: 'Ho Chi Minh City' }],
  宿务: [{ cc: 'PH', en: 'Cebu' }],
  长滩岛: [{ cc: 'PH', en: 'Boracay' }],
  暹粒: [{ cc: 'KH', en: 'Siem Reap' }],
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
  const wanted = opts.country ? opts.country.toUpperCase().split(',') : null
  const aliases = (ZH_ALIASES[query] ?? ZH_ALIASES[query.toUpperCase()] ?? []).filter((a) => !wanted || wanted.includes(a.cc))
  const aliasUrls = new Set<string>()
  for (const a of aliases) {
    const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&extratags=1&namedetails=1&accept-language=${lang === 'zh' ? 'zh-Hans,zh-CN,zh,en' : 'en'}&countrycodes=${a.cc.toLowerCase()}&limit=3&q=${encodeURIComponent(a.en)}`
    urls.push(u)
    aliasUrls.add(u)
  }
  if (opts.broad) urls.push(`${base}&limit=10&q=${encodeURIComponent(query)}`)
  // Wikidata knows the names people use in Chinese (巴厘岛, 沙巴, 普吉岛, 兰卡威, 乔治敦) where
  // OpenStreetMap's search finds a village in Russia or Sichuan: asked alongside, by exact name or alias.
  const wd = wikidataPlaces(fetcher, query, lang, opts.country).catch(() => [] as CityResult[])
  const found = new Map<string, CityResult & { importance: number }>()
  const fromAlias = new Set<string>()
  for (const url of urls) {
    // An extra lookup by a Chinese alias's English name never fails the search.
    const data = aliasUrls.has(url) ? await fetcher.fetchJson<NominatimPlace[]>('nominatim', { url }).then((r) => r.data).catch(() => [] as NominatimPlace[]) : (await fetcher.fetchJson<NominatimPlace[]>('nominatim', { url })).data
    for (const [k, p] of data.entries()) {
      const cls = p.category ?? p.class ?? ''
      if (!AREA_CLASSES.has(cls) && !AREA_TYPES.has(p.type)) continue
      const r = toResult(p)
      // The best hit for a known Chinese name in its country counts as that name.
      if (aliasUrls.has(url) && k === 0) fromAlias.add(r.wikidataId ?? `${r.osmType}/${r.osmId}`)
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
      .replace(/[市州省県县区都]$/, '')
  const exact = (r: CityResult) => [...r.name.split('/'), r.nameEn ?? ''].some((n) => !!n && norm(n) === norm(query))
  const fromOsm = [...found.values()].map((r) => ({ ...r, exact: exact(r) || fromAlias.has(r.wikidataId ?? `${r.osmType}/${r.osmId}`) }))
  const wdHits = await wd
  // One list: the same place from both keeps OpenStreetMap's record (its area and province) with
  // Wikidata's fame and kind (island, state).
  const byQid = new Map(wdHits.filter((r) => r.wikidataId).map((r) => [r.wikidataId!, r]))
  const osmQids = fromOsm.map((r) => r.wikidataId).filter((q): q is string => !!q && !byQid.has(q))
  const fame = await sitelinks(fetcher, osmQids).catch(() => new Map<string, number>())
  const merged: Array<CityResult & { importance: number }> = []
  const seen = new Set<string>()
  for (const r of fromOsm) {
    const w = r.wikidataId ? byQid.get(r.wikidataId) : undefined
    const key = r.wikidataId ?? `${r.osmType}/${r.osmId}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push({
      ...r,
      exact: r.exact || !!w,
      aliasOnly: !r.exact && !!w?.aliasOnly,
      ...(w?.areaKm2 ? { areaKm2: w.areaKm2 } : {}),
      fame: w?.fame ?? (r.wikidataId ? fame.get(r.wikidataId) : undefined),
      ...(w && ['island', 'country', 'state'].includes(w.placeType) ? { placeType: w.placeType, radiusKm: Math.max(r.radiusKm, w.radiusKm) } : {}),
    })
  }
  for (const w of wdHits) {
    const key = w.wikidataId ?? `${w.osmType}/${w.osmId}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push({ ...w, importance: 0 })
  }
  // The place named so first, then the best known: 北京市 (300 Wikipedias) before Pekin, Illinois.
  const known = (r: CityResult & { importance: number }) => r.fame ?? Math.round(r.importance * 50)
  // In the country asked about, or for a short name like "JB" / "KL" that means one place to travellers here.
  // The alias table is how travellers here write those places: its place leads (乔治敦 → George Town, Penang).
  const fromAliasKey = (r: CityResult) => fromAlias.has(r.wikidataId ?? `${r.osmType}/${r.osmId}`)
  const ranked = merged
    // In the country asked about, a place named so there leads (乔治敦 in Malaysia is George Town).
    .sort((a, b) => Number(!!b.exact) - Number(!!a.exact) || Number(!b.aliasOnly) - Number(!a.aliasOnly) || Number(fromAliasKey(b)) - Number(fromAliasKey(a)) || known(b) - known(a))
    .slice(0, 12)
    .map(({ importance: _, ...r }) => r)
  const withCapitals = await addCapitals(fetcher, ranked, lang)
  return lang === 'zh' ? localizeNames(fetcher, withCapitals) : withCapitals
}

/** How many Wikipedias have an article on each item: how well known a place is. */
async function sitelinks(fetcher: ProviderFetcher, qids: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(qids.filter((q) => /^Q\d+$/.test(q)))].slice(0, 40)
  if (!ids.length) return new Map()
  const { rows } = await sparql(fetcher, `SELECT ?i ?links WHERE { VALUES ?i { ${ids.map((q) => `wd:${q}`).join(' ')} } ?i wikibase:sitelinks ?links }`)
  return new Map(rows.map((r) => [r.i!.value.split('/').pop()!, Number(r.links?.value ?? 0)]))
}

const CJK_RE = /[\u3400-\u9fff]/
const ISLAND_TYPES = new Set(['Q23442', 'Q33837', 'Q1402592', 'Q34763', 'Q112099'])

/**
 * Places Wikidata names exactly as typed (label or alias, in Chinese or English), with coordinates:
 * countries, states, islands and cities. Best known (most Wikipedia articles) first.
 */
export async function wikidataPlaces(fetcher: ProviderFetcher, q: string, lang: 'zh' | 'en', country?: string): Promise<CityResult[]> {
  const fold = (x: string) => x.normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s·・.,，-]/g, '')
  // "沙巴" is Wikidata's 沙巴州, "兰卡威" its alias 兰卡威岛: the kind word at the end does not count.
  const bare = (x: string) => {
    // Not 县 / 区: 上海县 and 西安区 are other places than 上海 and 西安.
    const y = x.replace(/(群岛|州|岛|省|市|府|都|island|islands|state|province)$/i, '')
    return y.length >= 2 ? y : x
  }
  const want = bare(fold(q))
  if (want.length < 2) return []
  const searchLang = CJK_RE.test(q) ? 'zh' : 'en'
  const res = await fetcher.fetchJson<{ search?: Array<{ id: string; label?: string; match?: { type: string; text: string } }> }>('wikidata', {
    url: `https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&limit=20&language=${searchLang}&uselang=${searchLang}&search=${encodeURIComponent(q)}`,
  })
  const ids = (res.data.search ?? []).filter((s) => bare(fold(s.match?.text ?? s.label ?? '')) === want || bare(fold(s.label ?? '')) === want).map((s) => s.id)
  if (!ids.length) return []
  // Named so in the label beats an alias (沙巴州 before Saba, whose alias is 沙巴).
  const byLabel = new Set((res.data.search ?? []).filter((s) => bare(fold(s.label ?? '')) === want || (s.match?.type === 'label' && bare(fold(s.match.text)) === want)).map((s) => s.id))
  const { rows } = await sparql(
    fetcher,
    `SELECT ?i ?coord ?cc ?self ?type ?cap ?links ?en ?zh ?area ?place ?isl ?admZh ?admEn WHERE {
  VALUES ?i { ${ids.map((id) => `wd:${id}`).join(' ')} }
  ?i wdt:P625 ?coord .
  OPTIONAL { ?i wdt:P17 ?c . ?c wdt:P297 ?cc }
  OPTIONAL { ?i wdt:P297 ?self }
  OPTIONAL { ?i wdt:P31 ?type }
  OPTIONAL { ?i wdt:P36 ?cap }
  OPTIONAL { ?i wikibase:sitelinks ?links }
  OPTIONAL { ?i rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?i rdfs:label ?zh FILTER(LANG(?zh) = "zh-hans" || LANG(?zh) = "zh-cn") }
  OPTIONAL { ?i wdt:P2046 ?area }
  OPTIONAL { ?i wdt:P131 ?adm . OPTIONAL { ?adm rdfs:label ?admZh FILTER(LANG(?admZh) = "zh-hans" || LANG(?admZh) = "zh-cn") } OPTIONAL { ?adm rdfs:label ?admEn FILTER(LANG(?admEn) = "en") } }
  # A place people travel to: a settlement, an area that is governed, an island, a region or a country —
  # not an exhibition centre, a university, a film or a hotel that shares the name.
  BIND(EXISTS { ?i wdt:P31/wdt:P279* ?k . VALUES ?k { wd:Q486972 wd:Q56061 wd:Q23442 wd:Q82794 wd:Q6256 wd:Q3624078 wd:Q33837 } } AS ?place)
  BIND(EXISTS { ?i wdt:P31/wdt:P279* wd:Q23442 } AS ?isl)
}`,
  )
  const by = new Map<string, { latlng: [number, number]; cc: Set<string>; self?: string; types: Set<string>; cap: boolean; links: number; en?: string; zh?: string; area?: number; place?: boolean; isl?: boolean; adm?: string }>()
  for (const r of rows) {
    const id = r.i!.value.split('/').pop()!
    const latlng = parseWktPoint(r.coord?.value)
    if (!latlng) continue
    const e = by.get(id) ?? { latlng, cc: new Set<string>(), types: new Set<string>(), cap: false, links: 0 }
    if (r.cc?.value) e.cc.add(r.cc.value.toUpperCase())
    if (r.self?.value) e.self = r.self.value.toUpperCase()
    if (r.type?.value) e.types.add(r.type.value.split('/').pop()!)
    if (r.cap?.value) e.cap = true
    e.links = Math.max(e.links, Number(r.links?.value ?? 0))
    e.en ??= r.en?.value
    e.zh ??= r.zh?.value
    if (r.area?.value) e.area = Math.max(e.area ?? 0, Number(r.area.value))
    if (r.place?.value === 'true' || r.place?.value === '1') e.place = true
    if (r.isl?.value === 'true' || r.isl?.value === '1') e.isl = true
    e.adm ??= (lang === 'zh' ? (r.admZh?.value ?? r.admEn?.value) : (r.admEn?.value ?? r.admZh?.value)) ?? undefined
    by.set(id, e)
  }
  const allowed = country ? country.toUpperCase().split(',') : null
  const out: CityResult[] = []
  for (const id of ids) {
    const e = by.get(id)
    if (!e || !e.place) continue
    const cc = e.self ?? [...e.cc][0] ?? null
    if (allowed && !(cc && allowed.includes(cc)) && ![...e.cc].some((c) => allowed.includes(c))) continue
    const island = !!e.isl || [...e.types].some((t) => ISLAND_TYPES.has(t)) || /岛|島$|island$/i.test(e.zh ?? e.en ?? '')
    const placeType = e.self ? 'country' : island ? 'island' : e.cap ? 'state' : 'city'
    // Islands are planned over the island (Bali is ~40 km across); a city over its own size, within limits.
    const fromArea = e.area ? Math.sqrt(e.area / Math.PI) : null
    const radiusKm = placeType === 'island' ? Math.min(45, Math.max(6, fromArea ?? 15)) : placeType === 'city' ? Math.min(15, Math.max(4, fromArea ?? 8)) : 30
    const name = (lang === 'zh' ? (e.zh ?? e.en) : (e.en ?? e.zh)) ?? q
    out.push({
      name,
      nameEn: e.en ?? null,
      // Where it is, so same-named places can be told apart (西安, 陕西省, 中国).
      displayName: [...new Set([name, e.adm, cc && !e.self ? ((lang === 'zh' ? getCountry(cc)?.name.zh : getCountry(cc)?.name.en) ?? cc) : null].filter((x): x is string => !!x))].join(', '),
      countryCode: cc,
      latlng: e.latlng,
      radiusKm: Math.round(radiusKm),
      osmType: 'wikidata',
      osmId: Number(id.slice(1)),
      osmUrl: `https://www.wikidata.org/wiki/${id}`,
      wikidataId: id,
      placeType,
      exact: true,
      fame: e.links,
      ...(byLabel.has(id) ? {} : { aliasOnly: true }),
      ...(e.area ? { areaKm2: Math.round(e.area) } : {}),
    })
  }
  return out.sort((a, b) => Number(!b.aliasOnly) - Number(!a.aliasOnly) || (b.fame ?? 0) - (a.fame ?? 0)).slice(0, 6)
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

/**
 * The biggest town on an island or in a region (Hokkaido → Sapporo): where a trip there is based.
 * By population, among places on it (P706) or in it (P131).
 */
export async function mainTownOf(fetcher: ProviderFetcher, qid: string, lang: 'zh' | 'en'): Promise<CityResult | null> {
  if (!/^Q\d+$/.test(qid)) return null
  const { rows } = await sparql(
    fetcher,
    `SELECT ?c ?coord ?pop ?en ?zh ?cc WHERE {
  { ?c wdt:P706 wd:${qid} } UNION { ?c wdt:P131 wd:${qid} }
  ?c wdt:P31/wdt:P279* wd:Q486972 ; wdt:P1082 ?pop ; wdt:P625 ?coord .
  OPTIONAL { ?c wdt:P17 ?k . ?k wdt:P297 ?cc }
  OPTIONAL { ?c rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?c rdfs:label ?zh FILTER(LANG(?zh) = "zh-hans" || LANG(?zh) = "zh-cn") }
} ORDER BY DESC(?pop) LIMIT 1`,
  )
  const r = rows[0]
  const latlng = parseWktPoint(r?.coord?.value)
  if (!r || !latlng) return null
  const id = r.c!.value.split('/').pop()!
  const name = (lang === 'zh' ? (r.zh?.value ?? r.en?.value) : (r.en?.value ?? r.zh?.value)) ?? id
  const pop = Number(r.pop?.value ?? 0)
  return {
    name,
    nameEn: r.en?.value ?? null,
    displayName: name,
    countryCode: r.cc?.value?.toUpperCase() ?? null,
    latlng,
    radiusKm: pop > 1_000_000 ? 12 : pop > 200_000 ? 8 : 5,
    osmType: 'wikidata',
    osmId: Number(id.slice(1)),
    osmUrl: `https://www.wikidata.org/wiki/${id}`,
    wikidataId: id,
    placeType: 'city',
  }
}
