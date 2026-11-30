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
}

export type Credit = Omit<CommonsImage, 'file' | 'url' | 'largeUrl' | 'fullUrl' | 'srcset'>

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
