import type { DB } from '../db/index.js'
import type { ProviderFetcher } from '../providers/fetcher.js'
import type { LandmarkMapping } from '../data/landmarkMap.js'
import { findPhotos } from './photoFill.js'
import { commonsCredits, fileNameFromWikidataUrl, itemNames, sparql, toCommonsImage } from './wikimedia.js'
import type { CommonsImage } from './wikimedia.js'

/**
 * Picks the most internationally recognisable landmark for a country or city and
 * a photo whose subject is that landmark.
 *
 * Recognisability = number of Wikipedia language editions with an article about the
 * item (Wikidata "sitelinks"). Candidates must be landmark-type items (built
 * structures, monuments, mountains, waterfalls, national parks, World Heritage
 * Sites, …), not settlements or regions, still existing, and have a usable photo.
 * The photo is the landmark's own Wikidata image (P18).
 */

// Direct P31 types used to find candidates through Wikidata search (labels verified).
const SEARCH_TYPES = [
  'Q570116', 'Q2319498', 'Q1440300', 'Q1440476', 'Q11303', 'Q12518', 'Q16560', 'Q23413', 'Q44539', 'Q5393308', 'Q842402',
  'Q845945', 'Q697295', 'Q32815', 'Q2977', 'Q163687', 'Q4989906', 'Q179700', 'Q8502', 'Q8072', 'Q169358', 'Q34038', 'Q46169',
  'Q12280', 'Q12570', 'Q57821', 'Q839954', 'Q109607', 'Q33506', 'Q207694', 'Q153562', 'Q162875', 'Q12516', 'Q23397', 'Q150784',
  'Q35666', 'Q39594', 'Q35509', 'Q174782', 'Q160742', 'Q44613', 'Q53060',
]

// A type is acceptable if it is a subclass of one of these.
// Built / cultural landmarks rank ahead of natural ones (national landmarks and architecture first).
const BUILT_ROOTS = [
  'Q811979', // built structure
  'Q570116', // tourist attraction
  'Q2319498', // architectural landmark
  'Q4989906', // monument
  'Q839954', // archaeological site
  'Q33506', // museum
  'Q22698', // park
  'Q1107656', // garden
  'Q174782', // square
]
const NATURAL_ROOTS = [
  'Q8502', // mountain
  'Q34038', // waterfall
  'Q46169', // national park
  'Q35666', // glacier
  'Q150784', // canyon
  'Q23397', // lake
  'Q39594', // bay
  'Q35509', // cave
]
const ALLOW_ROOTS = [...BUILT_ROOTS, ...NATURAL_ROOTS]
/** Natural features are still good heroes (Mount Fuji), but at equal fame a built landmark wins. */
const NATURAL_WEIGHT = 0.75
/** Seas, gulfs and ranges shared by many countries never represent one country. */
const MAX_COUNTRIES = 3

// Never a hero image, matched on direct P31 only (subclass trees on Wikidata are too noisy to deny by).
const HARD_DENY = new Set([
  'Q1248784', 'Q644371', // airport, international airport
  'Q483110', 'Q1154710', 'Q1076486', 'Q2338524', // stadiums, sports venues, race tracks
  'Q55488', 'Q928830', // railway / metro station
  'Q3918', 'Q3914', 'Q16917', // university, school, hospital
  'Q3917681', 'Q40357', // embassy, prison
  'Q159719', 'Q83405', 'Q190107', // power station, factory, weather station
  'Q21745157', 'Q26883973', // destroyed artwork, lost sculpture
  'Q27686', 'Q63099748', // hotel, hotel building
  'Q165', 'Q1322134', 'Q37901', // sea, gulf, strait
  'Q67179750', 'Q2143825', // trail system, walking path (long routes cross many places)
])

const OK_EXT = /\.(jpe?g|png|webp)$/i
const BAD_FILE = /(^|[\s_(-])(map|locator|location map|flag|coat of arms|logo|plan|diagram|seal|emblem|blank)([\s_).-]|$)/i

export function isUsableImageFile(file: string): boolean {
  return OK_EXT.test(file) && !BAD_FILE.test(file)
}

export type LandmarkRef = { qid: string; nameEn: string | null; nameZh: string | null }
export type LandmarkStatus = 'curated' | 'auto' | 'none'

export type LandmarkProfile = {
  subjectType: 'country' | 'city'
  subjectKey: string
  status: LandmarkStatus
  method: string
  note: string
  primary: LandmarkRef | null
  secondary: LandmarkRef[]
  image: CommonsImage | null
  updatedAt: string
}

type ItemInfo = {
  qid: string
  sitelinks: number
  types: string[]
  countryCount: number
  images: string[]
  nameEn: string | null
  nameZh: string | null
  whs: boolean
  hasPopulation: boolean
  dissolved: boolean
}

const qidOf = (uri: string) => uri.split('/').pop() ?? uri

export async function searchIds(fetcher: ProviderFetcher, query: string, limit: number): Promise<string[]> {
  const url =
    'https://www.wikidata.org/w/api.php?action=query&list=search&format=json&srnamespace=0&srprop=&srsort=incoming_links_desc' +
    `&srlimit=${limit}&srsearch=${encodeURIComponent(query)}`
  const res = await fetcher.fetchJson<{ query?: { search?: Array<{ title: string }> } }>('wikidata', { url })
  return (res.data.query?.search ?? []).map((s) => s.title).filter((t) => /^Q\d+$/.test(t))
}

/** Sitelinks, types, images and labels for up to a few hundred items. */
export async function describeItems(fetcher: ProviderFetcher, qids: string[]): Promise<Map<string, ItemInfo>> {
  const out = new Map<string, ItemInfo>()
  const unique = [...new Set(qids)]
  for (let i = 0; i < unique.length; i += 300) {
    const chunk = unique.slice(i, i + 300)
    const query = `
SELECT ?i (SAMPLE(?sl) AS ?sitelinks) (GROUP_CONCAT(DISTINCT ?t; separator=" ") AS ?types) (COUNT(DISTINCT ?c) AS ?nc)
       (GROUP_CONCAT(DISTINCT ?img; separator="|") AS ?imgs) (SAMPLE(?en) AS ?nameEn) (SAMPLE(?zhHans) AS ?nameZhHans)
       (SAMPLE(?zhCn) AS ?nameZhCn) (SAMPLE(?whsFlag) AS ?whs) (SAMPLE(?popFlag) AS ?pop) (SAMPLE(?disFlag) AS ?dis)
WHERE {
  VALUES ?i { ${chunk.map((q) => `wd:${q}`).join(' ')} }
  ?i wikibase:sitelinks ?sl .
  OPTIONAL { ?i wdt:P31 ?t }
  OPTIONAL { ?i wdt:P17 ?c }
  OPTIONAL { ?i wdt:P18 ?img }
  OPTIONAL { ?i rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?i rdfs:label ?zhHans FILTER(LANG(?zhHans) = "zh-hans") }
  OPTIONAL { ?i rdfs:label ?zhCn FILTER(LANG(?zhCn) = "zh-cn") }
  BIND(EXISTS { ?i wdt:P1435 wd:Q9259 } AS ?whsFlag)
  BIND(EXISTS { ?i wdt:P1082 [] } AS ?popFlag)
  # No longer standing: dissolved/abolished, state "demolished or destroyed", or a demolition event.
  BIND(EXISTS { ?i wdt:P576 [] } || EXISTS { ?i wdt:P5817 wd:Q56556915 } || EXISTS { ?i wdt:P793 wd:Q331483 } AS ?disFlag)
}
GROUP BY ?i`
    const { rows } = await sparql(fetcher, query)
    for (const r of rows) {
      const qid = qidOf(r.i!.value)
      out.set(qid, {
        qid,
        sitelinks: Number(r.sitelinks?.value ?? 0),
        types: (r.types?.value ?? '').split(' ').filter(Boolean).map(qidOf),
        countryCount: Number(r.nc?.value ?? 0),
        images: (r.imgs?.value ?? '').split('|').filter(Boolean).map(fileNameFromWikidataUrl),
        nameEn: r.nameEn?.value ?? null,
        nameZh: r.nameZhHans?.value ?? r.nameZhCn?.value ?? null,
        whs: r.whs?.value === 'true',
        hasPopulation: r.pop?.value === 'true',
        dissolved: r.dis?.value === 'true',
      })
    }
  }
  return out
}

export type TypeKinds = { built: Set<string>; natural: Set<string> }

const typeKindMemo = new Map<string, { built: boolean; natural: boolean }>()

/** Classify types as built and/or natural landmark types (subclass of a root). Memoised across calls. */
async function classifyTypes(fetcher: ProviderFetcher, types: string[]): Promise<TypeKinds> {
  const need = [...new Set(types)].filter((t) => !typeKindMemo.has(t))
  for (let i = 0; i < need.length; i += 150) {
    const chunk = need.slice(i, i + 150)
    const { rows } = await sparql(
      fetcher,
      `SELECT DISTINCT ?t ?root WHERE { VALUES ?t { ${chunk.map((t) => `wd:${t}`).join(' ')} } VALUES ?root { ${ALLOW_ROOTS.map((t) => `wd:${t}`).join(' ')} } ?t wdt:P279* ?root }`,
    )
    for (const t of chunk) typeKindMemo.set(t, { built: false, natural: false })
    for (const r of rows) {
      const k = typeKindMemo.get(qidOf(r.t!.value))!
      if (BUILT_ROOTS.includes(qidOf(r.root!.value))) k.built = true
      else k.natural = true
    }
  }
  const kinds: TypeKinds = { built: new Set(), natural: new Set() }
  for (const t of types) {
    const k = typeKindMemo.get(t)
    if (k?.built) kinds.built.add(t)
    if (k?.natural) kinds.natural.add(t)
  }
  return kinds
}

/** Rank candidates; exported for tests. */
export function rankCandidates(items: ItemInfo[], kinds: TypeKinds, opts: { penaliseMultiCountry: boolean }): ItemInfo[] {
  return items
    .filter(
      (it) =>
        !it.dissolved &&
        !it.hasPopulation &&
        it.images.some(isUsableImageFile) &&
        !it.types.some((t) => HARD_DENY.has(t)) &&
        !(opts.penaliseMultiCountry && it.countryCount > MAX_COUNTRIES) &&
        (it.whs || it.types.some((t) => kinds.built.has(t) || kinds.natural.has(t))),
    )
    .map((it) => {
      const built = it.whs || it.types.some((t) => kinds.built.has(t))
      const score =
        it.sitelinks * (opts.penaliseMultiCountry && it.countryCount > 1 ? 0.35 : 1) * (it.whs ? 1.1 : 1) * (built ? 1 : NATURAL_WEIGHT)
      return { it, score }
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.it)
}

/** Long side a photo needs to look sharp as a full-width hero (≈ 1200 px; 2× density on most screens is covered by srcset). */
export const HERO_MIN_LONG_SIDE = 1200
/** Absolute floor: below this a photo is never used, even as a last resort. */
export const ABSOLUTE_MIN_LONG_SIDE = 640

const longSide = (img: CommonsImage) => Math.max(img.width ?? 0, img.height ?? 0)

/**
 * Best photo of an item: usable file type, licence present, at least `minLongSide` px on its long side.
 * Among those, the highest resolution wins (or the given order, for ranked Commons results);
 * with `mustFitCard`, only photos close to the 16:9 card shape count.
 */
async function pickImage(fetcher: ProviderFetcher, files: string[], minLongSide: number, mustFitCard = false, keepOrder = false): Promise<CommonsImage | null> {
  const usable = [...new Set(files)].filter(isUsableImageFile)
  if (usable.length === 0) return null
  const credits = await commonsCredits(fetcher, usable)
  const candidates = usable
    .map((f) => toCommonsImage(f, credits, 960))
    .filter((img) => credits.has(img.file) && img.licence && longSide(img) >= minLongSide && (!mustFitCard || fitsCard(img)))
  if (!keepOrder) candidates.sort((a, b) => longSide(b) - longSide(a))
  return candidates[0] ?? null
}

/** Cards are 16:9; a photo within this factor of it fills the card with only a light crop. */
export const CARD_RATIO = 16 / 9
const CARD_FIT = 1.25
export function fitsCard(img: Pick<CommonsImage, 'width' | 'height'>): boolean {
  if (!img.width || !img.height) return false
  const r = img.width / img.height
  return (r > CARD_RATIO ? r / CARD_RATIO : CARD_RATIO / r) <= CARD_FIT
}

/** Things that "depict" a landmark without being a photo of it: money, stamps, maps, artworks, scans. */
const NOT_A_PHOTO = /banknote|bank note|£|\$|€|coin|stamp|obverse|reverse|map\b|plan\b|painting|drawing|engraving|lithograph|illustration|postcard|book|page \d|scan|poster|diagram|aerial view.*\d{4}\)|\b1[0-8]\d\d\b/i

const CLOSE_UP = /interior|inside|innen|detail|inscription|ceiling|altar|fresco|mosaic|organ\b|nave|choir|exhibit|portrait|statue of|close-?up|macro/i
const NOT_THE_PLACE = /bird|roller|heron|stork|eagle|tree|flower|insect|butterfl|lizard|elephant|lion|giraffe|zebra|rhino|monkey|visit|president|minister|people|crowd|wedding|festival|concert|parade/i

type CommonsHit = { title: string; index: number; imageinfo?: Array<{ width?: number; height?: number }> }

/**
 * Landscape photos of a landmark from Wikimedia Commons ("depicts" = the item), for when its main
 * Wikidata photo is the wrong shape for a card (a tall tower, a portrait shot). Ordered by how
 * clearly they are about the landmark: file name naming it, then rated Quality Images, then the rest.
 */
async function landscapePhotosOf(fetcher: ProviderFetcher, it: Pick<ItemInfo, 'qid' | 'nameEn'>, minLongSide: number): Promise<string[]> {
  const search = async (extra: string): Promise<CommonsHit[]> => {
    // JPEG = photographs; PNG / TIFF on Commons are mostly scans and drawings.
    const q = `haswbstatement:P180=${it.qid} filemime:image/jpeg filew:>${minLongSide - 1} ${extra}`.trim()
    const url =
      'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=30&prop=imageinfo&iiprop=size' +
      `&gsrsearch=${encodeURIComponent(q)}`
    try {
      const { data } = await fetcher.fetchJson<{ query?: { pages?: Record<string, CommonsHit> } }>('wikimedia_commons', { url, ttlSeconds: 30 * 86_400 })
      return Object.values(data.query?.pages ?? {}).sort((a, b) => a.index - b.index)
    } catch {
      return []
    }
  }
  const quality = await search('hastemplate:QualityImage')
  const any = await search('')
  const qualityTitles = new Set(quality.map((h) => h.title))
  const words = (it.nameEn ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 3)
  const names = (title: string) => words.length > 0 && words.every((w) => title.toLowerCase().includes(w))
  const seen = new Set<string>()
  return [...quality, ...any]
    .filter((h) => {
      if (seen.has(h.title)) return false
      seen.add(h.title)
      const i = h.imageinfo?.[0]
      return !!i && fitsCard({ width: i.width ?? null, height: i.height ?? null })
    })
    .map((h) => ({
      file: h.title.replace(/^File:/, ''),
      // A card should show the place itself: interiors, details, wildlife and people shots rank lower.
      score: (names(h.title) ? 2 : 0) + (qualityTitles.has(h.title) ? 1 : 0) - (CLOSE_UP.test(h.title) ? 2 : 0) - (NOT_THE_PLACE.test(h.title) ? 1 : 0),
      index: h.index,
    }))
    .filter((h) => isUsableImageFile(h.file) && !NOT_A_PHOTO.test(h.file))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((h) => h.file)
}

/**
 * A photo of this landmark that fits a card: its own Wikidata photo when that is already the right
 * shape, else the best landscape photo of it on Commons. null when neither exists.
 */
async function cardPhotoOf(fetcher: ProviderFetcher, it: ItemInfo, minLongSide: number, preferred?: string): Promise<CommonsImage | null> {
  const own = await pickImage(fetcher, preferred ? [preferred, ...it.images] : it.images, minLongSide, true)
  if (own) return own
  const files = (await landscapePhotosOf(fetcher, it, minLongSide)).slice(0, 8)
  return pickImage(fetcher, files, minLongSide, true, true)
}

const ref = (it: ItemInfo): LandmarkRef => ({ qid: it.qid, nameEn: it.nameEn, nameZh: it.nameZh })

type Subject = { type: 'country'; key: string; countryQid: string } | { type: 'city'; key: string; latlng: [number, number]; population: number }

async function candidatesFor(fetcher: ProviderFetcher, subject: Subject): Promise<string[]> {
  const scope =
    subject.type === 'country'
      ? `haswbstatement:P17=${subject.countryQid}`
      : `nearcoord:${subject.population > 3_000_000 ? 15 : subject.population > 500_000 ? 8 : 4}km,${subject.latlng[0]},${subject.latlng[1]}`
  const base = `${scope} haswbstatement:P18 -haswbstatement:P1082`
  // Sequential on purpose: Wikimedia rate-limits bursts.
  const lists = [
    await searchIds(fetcher, `${base} haswbstatement:${SEARCH_TYPES.map((t) => `P31=${t}`).join('|')}`, 200),
    await searchIds(fetcher, `${base} haswbstatement:P1435`, 100),
    await searchIds(fetcher, `${base} haswbstatement:P625`, 60),
  ]
  return [...new Set(lists.flat())]
}

/** Build a profile: curated mapping first, then automatic ranking, then "none" (flag/placeholder). */
export async function buildProfile(fetcher: ProviderFetcher, subject: Subject, mapping: LandmarkMapping | undefined): Promise<LandmarkProfile> {
  const now = new Date().toISOString()
  const base = { subjectType: subject.type, subjectKey: subject.key, updatedAt: now }
  let note = ''

  if (mapping) {
    const ids = [mapping.primary, ...(mapping.secondary ?? [])]
    const info = await describeItems(fetcher, ids)
    const ordered = ids.map((q) => info.get(q)).filter((x): x is ItemInfo => !!x)
    // A photo that fills the card: the primary landmark's, else the next curated landmark's.
    for (const it of ordered) {
      const image = await cardPhotoOf(fetcher, it, HERO_MIN_LONG_SIDE, it.qid === mapping.primary ? mapping.image : undefined)
      if (!image) continue
      return {
        ...base,
        status: 'curated',
        method: it.qid === mapping.primary ? 'curated-map' : 'curated-map (secondary landmark: primary had no photo that fits a card)',
        note: mapping.note ?? '',
        primary: ref(it),
        secondary: ordered.filter((x) => x.qid !== it.qid).map(ref),
        image,
      }
    }
    // Otherwise as before: primary landmark at hero resolution; else the next curated landmark; else the primary at a lower (but still usable) resolution.
    const attempts: Array<[ItemInfo, number]> = [...ordered.map((it): [ItemInfo, number] => [it, HERO_MIN_LONG_SIDE]), ...ordered.slice(0, 1).map((it): [ItemInfo, number] => [it, ABSOLUTE_MIN_LONG_SIDE])]
    for (const [it, min] of attempts) {
      const files = it.qid === mapping.primary && mapping.image ? [mapping.image] : it.images
      const image = await pickImage(fetcher, files, min)
      if (!image) continue
      const lowRes = min < HERO_MIN_LONG_SIDE
      return {
        ...base,
        status: 'curated',
        method: it.qid === mapping.primary ? (lowRes ? 'curated-map (low resolution)' : 'curated-map') : 'curated-map (secondary landmark: primary had no high-resolution photo)',
        note: mapping.note ?? '',
        primary: ref(it),
        secondary: ordered.filter((x) => x.qid !== it.qid).map(ref),
        image,
      }
    }
    note = `Curated landmarks have no usable licensed photo; fell back to automatic ranking. `
  }

  const ids = await candidatesFor(fetcher, subject)
  const info = await describeItems(fetcher, ids)
  const kinds = await classifyTypes(fetcher, [...info.values()].flatMap((i) => i.types))
  const ranked = rankCandidates([...info.values()], kinds, { penaliseMultiCountry: subject.type === 'country' })

  // A photo that fills the card, from the top three landmarks.
  for (const [i, it] of ranked.slice(0, 3).entries()) {
    const image = await cardPhotoOf(fetcher, it, HERO_MIN_LONG_SIDE)
    if (!image) continue
    return {
      ...base,
      status: 'auto',
      method: i > 0 ? `wikidata-sitelinks (rank ${i + 1}; higher-ranked had no photo that fits a card)` : 'wikidata-sitelinks',
      note: `${note}${it.sitelinks} Wikipedia editions.`,
      primary: ref(it),
      secondary: ranked.filter((x) => x.qid !== it.qid).slice(0, 4).map(ref),
      image,
    }
  }

  // Otherwise try the top few at hero resolution; only if none qualifies, accept the best one above the absolute floor.
  for (const min of [HERO_MIN_LONG_SIDE, ABSOLUTE_MIN_LONG_SIDE]) {
    for (const [i, it] of ranked.slice(0, 5).entries()) {
      const image = await pickImage(fetcher, it.images, min)
      if (!image) continue
      const reason = [i > 0 ? `rank ${i + 1}; higher-ranked had no suitable photo` : '', min < HERO_MIN_LONG_SIDE ? 'low resolution' : ''].filter(Boolean).join(', ')
      return {
        ...base,
        status: 'auto',
        method: reason ? `wikidata-sitelinks (${reason})` : 'wikidata-sitelinks',
        note: `${note}${it.sitelinks} Wikipedia editions.`,
        primary: ref(it),
        secondary: ranked.filter((x) => x.qid !== it.qid).slice(0, 4).map(ref),
        image,
      }
    }
  }

  // No landmark photo at all: a real photo that still represents the place, never left empty.
  const area = await areaPhoto(fetcher, subject, ranked.slice(0, 5))
  if (area) {
    return {
      ...base,
      status: 'auto',
      method: area.method,
      note: `${note}No landmark with a usable licensed photo; ${area.method}.`,
      primary: area.primary,
      secondary: ranked.filter((x) => x.qid !== area.primary?.qid).slice(0, 4).map(ref),
      image: area.image,
    }
  }

  return { ...base, status: 'none', method: 'no-suitable-image', note: `${note}No landmark with a usable licensed photo found.`, primary: null, secondary: [], image: null }
}

/**
 * Last resort when no landmark has a photo: for a country, its capital's own photo; then a Commons
 * photo showing one of the top landmarks; for a city, a photo taken in its centre.
 */
async function areaPhoto(fetcher: ProviderFetcher, subject: Subject, top: ItemInfo[]): Promise<{ method: string; primary: LandmarkRef | null; image: CommonsImage } | null> {
  if (subject.type === 'country') {
    try {
      const { rows } = await sparql(
        fetcher,
        `SELECT ?cap ?img ?en ?zh WHERE {
  wd:${subject.countryQid} wdt:P36 ?cap . ?cap wdt:P18 ?img .
  OPTIONAL { ?cap rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?cap rdfs:label ?zh FILTER(LANG(?zh) = "zh-hans") }
} LIMIT 5`,
      )
      for (const r of rows) {
        const image = await pickImage(fetcher, [fileNameFromWikidataUrl(r.img!.value)], ABSOLUTE_MIN_LONG_SIDE)
        if (image) return { method: 'capital-photo (no landmark photo)', primary: { qid: qidOf(r.cap!.value), nameEn: r.en?.value ?? null, nameZh: r.zh?.value ?? null }, image }
      }
    } catch {
      // fall through
    }
  }
  const photos = await findPhotos(
    fetcher,
    top.map((it) => ({ qid: it.qid, names: [it.nameEn], noNearby: true })),
    960,
  )
  const i = photos.findIndex(Boolean)
  if (i >= 0) return { method: `commons-${photos[i]!.via} photo of the landmark`, primary: ref(top[i]), image: photos[i]! }
  // Territories without a capital or landmark photos (Antarctica, Bouvet Island, Tokelau …): the
  // territory's own photo, a Commons photo showing it, or one taken there.
  if (subject.type === 'country') {
    try {
      const { rows } = await sparql(
        fetcher,
        `SELECT ?img ?coord ?en WHERE {
  OPTIONAL { wd:${subject.countryQid} wdt:P18 ?img }
  OPTIONAL { wd:${subject.countryQid} wdt:P625 ?coord }
  OPTIONAL { wd:${subject.countryQid} rdfs:label ?en FILTER(LANG(?en) = "en") }
} LIMIT 5`,
      )
      for (const r of rows) {
        if (!r.img?.value) continue
        const image = await pickImage(fetcher, [fileNameFromWikidataUrl(r.img.value)], ABSOLUTE_MIN_LONG_SIDE)
        if (image) return { method: 'photo of the territory itself', primary: null, image }
      }
      const m = rows.find((r) => r.coord?.value)?.coord!.value.match(/Point\(([-\d.]+) ([-\d.]+)\)/)
      const [p] = await findPhotos(
        fetcher,
        [{ qid: subject.countryQid, names: [rows[0]?.en?.value], coords: m ? [Number(m[2]), Number(m[1])] : null, nearbyRadius: 10_000 }],
        960,
      )
      if (p) return { method: `commons-${p.via} photo of the territory`, primary: null, image: p }
    } catch {
      // fall through
    }
  }
  if (subject.type === 'city') {
    const [p] = await findPhotos(fetcher, [{ coords: subject.latlng, nearbyRadius: 1500 }], 960)
    if (p) return { method: 'photo taken in the city centre', primary: null, image: p }
  }
  return null
}

// ---------- persistence ----------

type Row = {
  subject_type: 'country' | 'city'
  subject_key: string
  primary_qid: string | null
  primary_name_en: string | null
  primary_name_zh: string | null
  secondary: string
  image_file: string | null
  image_author: string | null
  image_licence: string | null
  image_licence_url: string | null
  image_source_url: string | null
  image_width: number | null
  image_height: number | null
  status: LandmarkStatus
  method: string
  note: string
  updated_at: string
}

export function saveProfile(db: DB, p: LandmarkProfile) {
  db.prepare(
    `INSERT INTO landmark_profiles (subject_type, subject_key, primary_qid, primary_name_en, primary_name_zh, secondary,
       image_file, image_author, image_licence, image_licence_url, image_source_url, image_width, image_height, status, method, note, updated_at)
     VALUES (@subject_type, @subject_key, @primary_qid, @primary_name_en, @primary_name_zh, @secondary,
       @image_file, @image_author, @image_licence, @image_licence_url, @image_source_url, @image_width, @image_height, @status, @method, @note, @updated_at)
     ON CONFLICT (subject_type, subject_key) DO UPDATE SET
       primary_qid = excluded.primary_qid, primary_name_en = excluded.primary_name_en, primary_name_zh = excluded.primary_name_zh,
       secondary = excluded.secondary, image_file = excluded.image_file, image_author = excluded.image_author,
       image_licence = excluded.image_licence, image_licence_url = excluded.image_licence_url, image_source_url = excluded.image_source_url,
       image_width = excluded.image_width, image_height = excluded.image_height, status = excluded.status, method = excluded.method,
       note = excluded.note, updated_at = excluded.updated_at`,
  ).run({
    subject_type: p.subjectType,
    subject_key: p.subjectKey,
    primary_qid: p.primary?.qid ?? null,
    primary_name_en: p.primary?.nameEn ?? null,
    primary_name_zh: p.primary?.nameZh ?? null,
    secondary: JSON.stringify(p.secondary),
    image_file: p.image?.file ?? null,
    image_author: p.image?.author ?? null,
    image_licence: p.image?.licence ?? null,
    image_licence_url: p.image?.licenceUrl ?? null,
    image_source_url: p.image?.sourceUrl ?? null,
    image_width: p.image?.width ?? null,
    image_height: p.image?.height ?? null,
    status: p.status,
    method: p.method,
    note: p.note,
    updated_at: p.updatedAt,
  })
}

function fromRow(r: Row): LandmarkProfile {
  const image: CommonsImage | null = r.image_file
    ? {
        ...toCommonsImage(r.image_file, new Map(), 960, r.image_width),
        author: r.image_author,
        licence: r.image_licence,
        licenceUrl: r.image_licence_url,
        sourceUrl: r.image_source_url ?? toCommonsImage(r.image_file, new Map()).sourceUrl,
        width: r.image_width,
        height: r.image_height,
      }
    : null
  return {
    subjectType: r.subject_type,
    subjectKey: r.subject_key,
    status: r.status,
    method: r.method,
    note: r.note,
    primary: r.primary_qid ? { qid: r.primary_qid, nameEn: r.primary_name_en, nameZh: r.primary_name_zh } : null,
    secondary: JSON.parse(r.secondary) as LandmarkRef[],
    image,
    updatedAt: r.updated_at,
  }
}

/**
 * Landmark names as shown today: Simplified Chinese (zh-hans / zh-cn label, else the Chinese
 * Wikipedia title converted) and English, looked up fresh (cached) so older profiles that stored a
 * Traditional or missing name are corrected without a rebuild. Stored names are kept as fallback.
 */
export async function withCurrentNames<T extends { primary: LandmarkRef | null; secondary?: LandmarkRef[] }>(
  fetcher: ProviderFetcher,
  profiles: T[],
  opts: { secondary?: boolean } = {},
): Promise<T[]> {
  const qids = profiles.flatMap((p) => [p.primary?.qid, ...(opts.secondary ? (p.secondary ?? []).map((s) => s.qid) : [])]).filter((q): q is string => !!q)
  if (!qids.length) return profiles
  let names: Map<string, { zh: string | null; en: string | null }>
  try {
    names = await itemNames(fetcher, qids)
  } catch {
    return profiles
  }
  const fix = (r: LandmarkRef): LandmarkRef => {
    const n = names.get(r.qid)
    // Only a verified Simplified name counts; with none, the app shows the English name instead
    // (a stored name may be Traditional).
    return n ? { qid: r.qid, nameEn: n.en ?? r.nameEn, nameZh: n.zh } : r
  }
  return profiles.map((p) => ({ ...p, primary: p.primary ? fix(p.primary) : null, ...(p.secondary ? { secondary: p.secondary.map(fix) } : {}) }))
}

export function getProfile(db: DB, type: 'country' | 'city', key: string): LandmarkProfile | null {
  const r = db.prepare('SELECT * FROM landmark_profiles WHERE subject_type = ? AND subject_key = ?').get(type, key) as Row | undefined
  return r ? fromRow(r) : null
}

export function listProfiles(db: DB, type: 'country' | 'city'): LandmarkProfile[] {
  return (db.prepare('SELECT * FROM landmark_profiles WHERE subject_type = ? ORDER BY subject_key').all(type) as Row[]).map(fromRow)
}
