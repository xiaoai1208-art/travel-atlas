import { createHash } from 'node:crypto'
import type { ProviderFetcher } from '../providers/fetcher.js'

/** A Commons image with the attribution its licence requires. */
export type CommonsImage = {
  file: string
  /** Hot-linkable thumbnail, served by Wikimedia. */
  url: string
  /** 1920-px variant for hero images (or the original when smaller). */
  largeUrl: string
  /** Largest sensible size for the full-image viewer (3840-px or the original). */
  fullUrl: string
  /** All standard Wikimedia sizes available for this file, for srcset. */
  srcset: Array<{ width: number; url: string }>
  author: string | null
  licence: string | null
  licenceUrl: string | null
  sourceUrl: string
  width: number | null
  height: number | null
  /** How the photo was found when the item has no photo of its own (see services/photoFill.ts). */
  via?: PhotoVia
  /** For via = "nearby": how far from the place the photo was taken, in metres. */
  distanceM?: number
}

/**
 * depicts: a Commons photo tagged as showing this item; category: from the item's own Commons
 * category; search: a Commons photo whose title names it; nearby: taken within a short distance of
 * the place (not necessarily of it — the UI says so).
 */
export type PhotoVia = 'depicts' | 'category' | 'search' | 'nearby'

export type Credit = Omit<CommonsImage, 'file' | 'url' | 'largeUrl' | 'fullUrl' | 'srcset' | 'via' | 'distanceM'>

/** Thumbnail widths Wikimedia serves (others are rejected since the 2025 thumbnail standardisation). */
export const COMMONS_WIDTHS = [330, 500, 960, 1280, 1920, 3840] as const

/** "http://commons.wikimedia.org/wiki/Special:FilePath/Foo%20bar.jpg" → "Foo bar.jpg" */
export function fileNameFromWikidataUrl(value: string): string {
  return decodeURIComponent(value.split('/').pop() ?? value).replace(/_/g, ' ')
}

export function commonsFilePath(file: string, width: number): string {
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=${width}`
}

/**
 * Direct upload.wikimedia.org URL (media CDN) — avoids a redirect through commons.wikimedia.org,
 * which counts against Wikimedia's per-client request limits.
 * Uses Wikimedia's standard thumbnail widths; files smaller than the requested width are served at original size.
 */
function snapWidth(width: number): number {
  return COMMONS_WIDTHS.find((w) => w >= width) ?? 3840
}

export function commonsDirectUrl(file: string, requestedWidth: number, originalWidth: number | null): string {
  const width = snapWidth(requestedWidth)
  const name = file.replace(/ /g, '_')
  const md5 = createHash('md5').update(name).digest('hex')
  const path = `${md5[0]}/${md5.slice(0, 2)}/${encodeURIComponent(name)}`
  if (originalWidth !== null && originalWidth <= width) return `https://upload.wikimedia.org/wikipedia/commons/${path}`
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${path}/${width}px-${encodeURIComponent(name)}`
}

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

type ImageInfoResponse = {
  query?: {
    normalized?: Array<{ from: string; to: string }>
    pages?: Record<
      string,
      {
        title: string
        missing?: string
        imageinfo?: Array<{
          descriptionurl: string
          width?: number
          height?: number
          extmetadata?: Record<string, { value: string } | undefined>
        }>
      }
    >
  }
}

/** Look up author + licence for Commons files (40 per request to keep URLs short; cached). */
export async function commonsCredits(fetcher: ProviderFetcher, files: string[]): Promise<Map<string, Credit>> {
  const unique = [...new Set(files)]
  const out = new Map<string, Credit>()
  for (let i = 0; i < unique.length; i += 40) {
    const batch = unique.slice(i, i + 40)
    const titles = batch.map((f) => `File:${f}`).join('|')
    const url =
      'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|extmetadata' +
      '&iiextmetadatafilter=Artist|LicenseShortName|LicenseUrl&titles=' +
      encodeURIComponent(titles)
    const { data } = await fetcher.fetchJson<ImageInfoResponse>('wikimedia_commons', { url })
    const fromNormalized = new Map((data.query?.normalized ?? []).map((n) => [n.to, n.from]))
    for (const page of Object.values(data.query?.pages ?? {})) {
      const info = page.imageinfo?.[0]
      if (!info) continue
      const requested = (fromNormalized.get(page.title) ?? page.title).replace(/^File:/, '').replace(/_/g, ' ')
      const m = info.extmetadata ?? {}
      out.set(requested, {
        author: m.Artist ? stripHtml(m.Artist.value) || null : null,
        licence: m.LicenseShortName?.value ?? null,
        licenceUrl: m.LicenseUrl?.value ?? null,
        sourceUrl: info.descriptionurl,
        width: info.width ?? null,
        height: info.height ?? null,
      })
    }
  }
  return out
}

/** Standard sizes up to the original width, plus the original itself when it is smaller than 3840 px. */
export function commonsSrcSet(file: string, originalWidth: number | null): Array<{ width: number; url: string }> {
  if (originalWidth === null) return COMMONS_WIDTHS.slice(0, 5).map((w) => ({ width: w, url: commonsFilePath(file, w) }))
  const out: Array<{ width: number; url: string }> = COMMONS_WIDTHS.filter((w) => w < originalWidth).map((w) => ({ width: w, url: commonsDirectUrl(file, w, originalWidth) }))
  if (originalWidth <= 3840) out.push({ width: originalWidth, url: commonsDirectUrl(file, originalWidth, originalWidth) })
  return out
}

export function toCommonsImage(file: string, credits: Map<string, Credit>, width = 960, originalWidth?: number | null): CommonsImage {
  const c = credits.get(file)
  const w = originalWidth ?? c?.width ?? null
  // Without a known size, go through Special:FilePath, which never upscales.
  return {
    file,
    url: w === null ? commonsFilePath(file, width) : commonsDirectUrl(file, width, w),
    largeUrl: w === null ? commonsFilePath(file, 1920) : commonsDirectUrl(file, 1920, w),
    fullUrl: w === null ? commonsFilePath(file, 3840) : commonsDirectUrl(file, 3840, w),
    srcset: commonsSrcSet(file, w),
    author: c?.author ?? null,
    licence: c?.licence ?? null,
    licenceUrl: c?.licenceUrl ?? null,
    sourceUrl: c?.sourceUrl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`,
    width: c?.width ?? null,
    height: c?.height ?? null,
  }
}

type SparqlResponse = { results: { bindings: Array<Record<string, { value: string; 'xml:lang'?: string } | undefined>> } }

export async function sparql(fetcher: ProviderFetcher, query: string, ttlSeconds?: number) {
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`
  const res = await fetcher.fetchJson<SparqlResponse>('wikidata', { url, ttlSeconds, headers: { Accept: 'application/sparql-results+json' } })
  return { rows: res.data.results.bindings, fetchedAt: res.fetchedAt, stale: res.stale }
}

/** "Point(139.69 35.68)" → [lat, lng] */
export function parseWktPoint(wkt: string | undefined): [number, number] | null {
  if (!wkt) return null
  const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(wkt)
  return m ? [Number(m[2]), Number(m[1])] : null
}

export type WikiSummary = {
  lang: 'zh' | 'en'
  title: string
  extract: string
  url: string
  licence: 'CC BY-SA 4.0'
  fetchedAt: string
}

type RestSummary = { title: string; extract?: string; content_urls?: { desktop?: { page?: string } }; type?: string }

/** Lead-section summary of a Wikipedia article. Chinese is requested as Simplified (zh-cn variant). */
export async function wikipediaSummary(fetcher: ProviderFetcher, lang: 'zh' | 'en', title: string): Promise<WikiSummary | null> {
  const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`
  try {
    const res = await fetcher.fetchJson<RestSummary>('wikipedia', { url, headers: lang === 'zh' ? { 'Accept-Language': 'zh-cn' } : undefined })
    if (!res.data.extract || res.data.type === 'disambiguation') return null
    return {
      lang,
      title: res.data.title,
      extract: res.data.extract,
      url: res.data.content_urls?.desktop?.page ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}`,
      licence: 'CC BY-SA 4.0',
      fetchedAt: res.fetchedAt,
    }
  } catch (e) {
    if (e instanceof Error && 'code' in e && (e as { code: string }).code === 'provider_upstream_error') return null
    throw e
  }
}

const stripDisambiguation = (t: string) => t.replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim()

/**
 * Simplified-Chinese forms of zh.wikipedia article titles. Chinese Wikipedia stores one article for
 * both scripts and converts between them itself, so "雷克雅維克" comes back as "雷克雅未克".
 * Disambiguation suffixes such as "（冰岛）" are dropped. Titles without an article are left out.
 */
export async function zhSimplifiedTitles(fetcher: ProviderFetcher, titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const unique = [...new Set(titles.filter(Boolean))]
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50)
    const url =
      'https://zh.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=info&inprop=varianttitles&titles=' +
      encodeURIComponent(chunk.join('|'))
    const res = await fetcher.fetchJson<{
      query?: {
        normalized?: Array<{ from: string; to: string }>
        redirects?: Array<{ from: string; to: string }>
        pages?: Array<{ title: string; missing?: boolean; varianttitles?: Record<string, string> }>
      }
    }>('wikipedia', { url })
    const q = res.data.query ?? {}
    const norm = new Map((q.normalized ?? []).map((n) => [n.from, n.to]))
    const redir = new Map((q.redirects ?? []).map((n) => [n.from, n.to]))
    const pages = new Map((q.pages ?? []).filter((p) => !p.missing).map((p) => [p.title, p]))
    for (const t of chunk) {
      const n = norm.get(t) ?? t
      const page = pages.get(redir.get(n) ?? n)
      if (!page) continue
      const cn = page.varianttitles?.['zh-cn'] ?? page.varianttitles?.['zh-hans']
      if (cn) out.set(t, stripDisambiguation(cn))
    }
  }
  return out
}

/**
 * Display names for Wikidata items: Chinese in Simplified script (Wikidata's zh-hans / zh-cn label,
 * else the item's Chinese Wikipedia title converted to Simplified), and English. null when none exists.
 */
export async function itemNames(fetcher: ProviderFetcher, qids: string[]): Promise<Map<string, { zh: string | null; en: string | null }>> {
  const out = new Map<string, { zh: string | null; en: string | null }>()
  const unique = [...new Set(qids.filter((q) => /^Q\d+$/.test(q)))]
  const needWiki = new Map<string, string>()
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50)
    const url =
      'https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels%7Csitelinks&sitefilter=zhwiki&languages=zh-hans%7Czh-cn%7Cen%7Cmul&ids=' +
      chunk.join('%7C')
    const res = await fetcher.fetchJson<{
      entities?: Record<string, { labels?: Record<string, { value: string }>; sitelinks?: Record<string, { title: string }> }>
    }>('wikidata', { url })
    for (const qid of chunk) {
      const e = res.data.entities?.[qid]
      const zh = e?.labels?.['zh-hans']?.value ?? e?.labels?.['zh-cn']?.value ?? null
      // Many items now keep their name only as a "mul" (default for all languages) label; use it as the
      // English name when it is written in Latin script (e.g. "Atomium").
      const mul = e?.labels?.mul?.value
      const en = e?.labels?.en?.value ?? (mul && /^[\p{Script=Latin}\d\s\p{P}\p{S}]+$/u.test(mul) ? mul : null)
      out.set(qid, { zh, en })
      const wiki = e?.sitelinks?.zhwiki?.title
      if (!zh && wiki) needWiki.set(qid, wiki)
    }
  }
  if (needWiki.size) {
    const conv = await zhSimplifiedTitles(fetcher, [...needWiki.values()])
    for (const [qid, title] of needWiki) {
      const zh = conv.get(title)
      if (zh) out.set(qid, { ...out.get(qid)!, zh })
    }
  }
  return out
}

/**
 * The coordinate Wikidata records for an item (P625): for a city, its centre. An OpenStreetMap
 * boundary's own point can be far from it (Oslo municipality: 6 km north, in the forest).
 */
export async function itemCoordinate(fetcher: ProviderFetcher, qid: string): Promise<[number, number] | null> {
  if (!/^Q\d+$/.test(qid)) return null
  const url = `https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&property=P625&entity=${qid}`
  const res = await fetcher.fetchJson<{ claims?: { P625?: Array<{ mainsnak?: { datavalue?: { value?: { latitude?: number; longitude?: number; globe?: string } } } }> } }>('wikidata', { url })
  const v = res.data.claims?.P625?.[0]?.mainsnak?.datavalue?.value
  if (!v || typeof v.latitude !== 'number' || typeof v.longitude !== 'number') return null
  if (v.globe && !v.globe.endsWith('/Q2')) return null // Earth only
  return [v.latitude, v.longitude]
}
