import type { ProviderFetcher } from '../providers/fetcher.js'
import { isUsableImageFile } from './landmarks.js'
import { commonsCredits, toCommonsImage } from './wikimedia.js'
import type { CommonsImage, PhotoVia } from './wikimedia.js'

/**
 * Real photos for things that have no photo of their own on Wikidata. In order:
 *   1. depicts  — Commons photos tagged "depicts = this item" (structured data)
 *   2. category — photos in the item's own Commons category (Wikidata P373)
 *   3. search   — Commons photos whose file name contains the item's full name
 *   4. nearby   — photos taken within a short distance of the place (geotagged)
 * Only JPEG photographs (no maps, logos, scans, artworks) with author + licence are used, so the
 * credit line the licence requires can always be shown.
 */

export type PhotoTarget = {
  /** Wikidata id of the thing, if it has one. */
  qid?: string | null
  /** Its Commons category (Wikidata P373), without "Category:". */
  commonsCategory?: string | null
  /** Names used to recognise it in file names (English / local). */
  names?: Array<string | null | undefined>
  /** [lat, lng] for the "taken nearby" fallback. */
  coords?: [number, number] | null
  /** How far "nearby" may be, in metres (default 400; at most 10 000). */
  nearbyRadius?: number
  /** Extra filter on file names, e.g. dropping packaging photos for food. */
  reject?: RegExp
  /** Skip the nearby fallback (e.g. a dish has no place). */
  noNearby?: boolean
}

type Hit = { title: string; index?: number; imageinfo?: Array<{ width?: number; height?: number; mime?: string }>; coordinates?: Array<{ dist?: number }> }

/** Things that are not photographs of the subject. */
const NOT_A_PHOTO = /banknote|bank note|coin|stamp|obverse|reverse|\bmap\b|\bplan\b|painting|drawing|engraving|lithograph|illustration|postcard|\bbook\b|page \d|scan|poster|diagram|logo|wordmark|signage|sign board|menu\b|receipt|screenshot|licen[cs]e plate|passenger licen|number plate|registration plate|passport|\bflag\b|coat of arms|\bseal\b|emblem|insignia|badge|\b1[0-8]\d\d\b/i
/** People-centred shots are a poor stand-in for a place or a dish. */
const PEOPLE = /portrait|selfie|wedding|president|minister|crowd|group photo|team\b|visit\b/i

const API = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo|coordinates&iiprop=size|mime'

async function query(fetcher: ProviderFetcher, params: string): Promise<Hit[]> {
  try {
    const { data } = await fetcher.fetchJson<{ query?: { pages?: Record<string, Hit> } }>('wikimedia_commons', { url: `${API}&${params}`, ttlSeconds: 30 * 86_400 })
    return Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  } catch {
    return []
  }
}

function words(names: PhotoTarget['names']): string[][] {
  return (names ?? [])
    .filter((n): n is string => Boolean(n && n.trim()))
    .map((n) =>
      n
        .toLowerCase()
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w.length > 2),
    )
    .filter((w) => w.length > 0)
}

function namesIt(title: string, ws: string[][]): boolean {
  const t = title.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
  return ws.some((w) => w.every((x) => t.includes(x)))
}

/** Usable photographs among the hits, best first: landscape, large enough, naming the subject. */
function rank(hits: Hit[], target: PhotoTarget, requireName: boolean): Array<{ file: string; dist?: number }> {
  const ws = words(target.names)
  const seen = new Set<string>()
  return hits
    .filter((h) => {
      if (seen.has(h.title)) return false
      seen.add(h.title)
      const i = h.imageinfo?.[0]
      const file = h.title.replace(/^File:/, '')
      if (!i || i.mime !== 'image/jpeg' || (i.width ?? 0) < 480 || (i.height ?? 0) < 320) return false
      if (!isUsableImageFile(file) || NOT_A_PHOTO.test(file) || target.reject?.test(file)) return false
      if (requireName && !namesIt(file, ws)) return false
      return true
    })
    .map((h) => {
      const i = h.imageinfo![0]
      const r = (i.width ?? 1) / (i.height ?? 1)
      const file = h.title.replace(/^File:/, '')
      const score = (namesIt(file, ws) ? 2 : 0) + (r >= 1.2 && r <= 2 ? 1 : r < 1 ? -1 : 0) - (PEOPLE.test(file) ? 2 : 0)
      return { file, dist: h.coordinates?.[0]?.dist, score, index: h.index ?? 0 }
    })
    .sort((a, b) => b.score - a.score || (a.dist ?? 0) - (b.dist ?? 0) || a.index - b.index)
    .map(({ file, dist }) => ({ file, dist }))
}

/** Candidate files for one target, with how each was found. Stops at the first method that finds something. */
async function candidates(fetcher: ProviderFetcher, t: PhotoTarget): Promise<Array<{ file: string; via: PhotoVia; dist?: number }>> {
  if (t.qid) {
    const hits = await query(fetcher, `generator=search&gsrnamespace=6&gsrlimit=20&gsrsearch=${encodeURIComponent(`haswbstatement:P180=${t.qid} filemime:image/jpeg`)}`)
    const r = rank(hits, t, false)
    if (r.length) return r.slice(0, 4).map((x) => ({ file: x.file, via: 'depicts' as const }))
  }
  if (t.commonsCategory) {
    const cat = `Category:${t.commonsCategory.replace(/^Category:/i, '')}`
    const hits = await query(fetcher, `generator=categorymembers&gcmtype=file&gcmlimit=40&gcmtitle=${encodeURIComponent(cat)}`)
    const r = rank(hits, t, false)
    if (r.length) return r.slice(0, 4).map((x) => ({ file: x.file, via: 'category' as const }))
  }
  const ws = words(t.names)
  for (const name of (t.names ?? []).filter((n): n is string => Boolean(n && n.trim()))) {
    if (!ws.length) break
    const hits = await query(fetcher, `generator=search&gsrnamespace=6&gsrlimit=20&gsrsearch=${encodeURIComponent(`intitle:"${name.replace(/"/g, '')}" filemime:image/jpeg`)}`)
    const r = rank(hits, t, true)
    if (r.length) return r.slice(0, 4).map((x) => ({ file: x.file, via: 'search' as const }))
  }
  if (t.coords && !t.noNearby) {
    const [lat, lng] = t.coords
    const radius = Math.min(10_000, Math.max(50, Math.round(t.nearbyRadius ?? 400)))
    const hits = await query(
      fetcher,
      `generator=geosearch&ggsnamespace=6&ggslimit=30&ggsradius=${radius}&ggscoord=${lat.toFixed(5)}|${lng.toFixed(5)}&codistancefrompoint=${lat.toFixed(5)}|${lng.toFixed(5)}`,
    )
    const r = rank(hits, t, false)
    if (r.length) return r.slice(0, 4).map((x) => ({ file: x.file, via: 'nearby' as const, dist: x.dist }))
  }
  return []
}

/** Find a real, credited photo for each target (null where nothing usable exists). Lookups are cached for 30 days. */
export async function findPhotos(fetcher: ProviderFetcher, targets: PhotoTarget[], width = 500): Promise<Array<CommonsImage | null>> {
  // A few at a time: the provider layer still rate-limits Wikimedia, and every answer is cached.
  const found: Array<Array<{ file: string; via: PhotoVia; dist?: number }>> = new Array(targets.length)
  let next = 0
  const worker = async () => {
    while (next < targets.length) {
      const i = next++
      found[i] = await candidates(fetcher, targets[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, worker))
  const files = [...new Set(found.flat().map((f) => f.file))]
  if (!files.length) return targets.map(() => null)
  let credits: Awaited<ReturnType<typeof commonsCredits>>
  try {
    credits = await commonsCredits(fetcher, files)
  } catch {
    return targets.map(() => null)
  }
  return found.map((list) => {
    // The licence requires a credit line: skip files whose author / licence could not be read.
    const pick = list.find((f) => {
      const c = credits.get(f.file)
      return c && c.licence
    })
    if (!pick) return null
    const img = toCommonsImage(pick.file, credits, width)
    return { ...img, via: pick.via, ...(pick.dist !== undefined ? { distanceM: Math.round(pick.dist) } : {}) }
  })
}

/** Fill `image` on every item that has none. */
export async function fillMissingImages<T extends { image: unknown }>(
  fetcher: ProviderFetcher,
  items: T[],
  targetOf: (item: T) => PhotoTarget,
  toImage: (img: CommonsImage) => T['image'],
  width = 500,
): Promise<void> {
  const missing = items.filter((i) => !i.image)
  if (!missing.length) return
  const photos = await findPhotos(fetcher, missing.map(targetOf), width)
  missing.forEach((item, i) => {
    const p = photos[i]
    if (p) item.image = toImage(p)
  })
}

/** CommonsImage → the slimmer image shape used by places and dishes. */
export function slimImage(img: CommonsImage) {
  return {
    file: img.file,
    url: img.url,
    author: img.author,
    licence: img.licence,
    licenceUrl: img.licenceUrl,
    sourceUrl: img.sourceUrl,
    ...(img.via ? { via: img.via } : {}),
    ...(img.distanceM !== undefined ? { distanceM: img.distanceM } : {}),
  }
}
