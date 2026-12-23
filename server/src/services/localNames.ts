import type { ProviderFetcher } from '../providers/fetcher.js'
import type { TripDetail } from '../repos/trips.js'

/**
 * Each place of a trip as it is written locally — "Nhà hát Múa rối Thăng Long, 57B Đinh Tiên Hoàng,
 * Hoàn Kiếm, Hà Nội" — for showing a taxi driver. Names come from Wikidata's label in the local
 * language (places the planner found) or the map's name at that point; addresses from OpenStreetMap via
 * Geoapify's reverse geocoding in the local language. Nothing is translated or guessed: a place with no
 * local name or no address close by gets none.
 */
export type LocalName = { name: string | null; address: string | null }

/** The language a country's signs and addresses are written in (ISO 639-1), for the common destinations. */
const COUNTRY_LANG: Record<string, string> = {
  VN: 'vi', JP: 'ja', KR: 'ko', CN: 'zh', TW: 'zh', HK: 'zh', MO: 'zh', TH: 'th', MY: 'ms', ID: 'id', KH: 'km', LA: 'lo', MM: 'my',
  PH: 'en', SG: 'en', IN: 'en', LK: 'si', NP: 'ne', MN: 'mn', AE: 'ar', SA: 'ar', QA: 'ar', EG: 'ar', JO: 'ar', MA: 'fr', TN: 'fr', TR: 'tr', IL: 'he',
  FR: 'fr', BE: 'fr', LU: 'fr', MC: 'fr', DE: 'de', AT: 'de', CH: 'de', LI: 'de', IT: 'it', SM: 'it', VA: 'it', ES: 'es', AD: 'ca', PT: 'pt', NL: 'nl',
  GB: 'en', IE: 'en', US: 'en', CA: 'en', AU: 'en', NZ: 'en', ZA: 'en', NO: 'nb', SE: 'sv', FI: 'fi', DK: 'da', IS: 'is', EE: 'et', LV: 'lv', LT: 'lt',
  PL: 'pl', CZ: 'cs', SK: 'sk', HU: 'hu', SI: 'sl', HR: 'hr', RS: 'sr', BA: 'bs', ME: 'sr', MK: 'mk', AL: 'sq', GR: 'el', CY: 'el', BG: 'bg', RO: 'ro',
  RU: 'ru', UA: 'uk', BY: 'be', GE: 'ka', AM: 'hy', AZ: 'az', KZ: 'kk', UZ: 'uz', MX: 'es', AR: 'es', CL: 'es', PE: 'es', CO: 'es', EC: 'es', BO: 'es',
  UY: 'es', PY: 'es', VE: 'es', CR: 'es', PA: 'es', CU: 'es', DO: 'es', GT: 'es', BR: 'pt', MV: 'dv', BT: 'dz', BN: 'ms',
}
export const localLanguageOf = (countryCode: string | null | undefined) => (countryCode ? (COUNTRY_LANG[countryCode.toUpperCase()] ?? null) : null)

/** The address belongs to the place when it is this close; further away it would send the driver elsewhere. */
const ADDRESS_WITHIN_M = 150
const NAME_WITHIN_M = 30

type Reverse = { results?: Array<{ name?: string; formatted?: string; distance?: number; country_code?: string; address_line1?: string; address_line2?: string }> }

async function reverse(fetcher: ProviderFetcher, latlng: [number, number], lang: string) {
  const url = `https://api.geoapify.com/v1/geocode/reverse?lat=${latlng[0].toFixed(6)}&lon=${latlng[1].toFixed(6)}&lang=${lang}&format=json`
  const { data } = await fetcher.fetchJson<Reverse>('geoapify', { url, auth: { type: 'query', param: 'apiKey' }, ttlSeconds: 60 * 86_400, timeoutMs: 8_000, retries: 1 })
  return data.results?.[0] ?? null
}

/** Wikidata labels in one language for many items (50 per request). */
async function wikidataLabels(fetcher: ProviderFetcher, ids: string[], lang: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50)
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels&languages=${lang}&ids=${batch.join('%7C')}`
    const { data } = await fetcher.fetchJson<{ entities?: Record<string, { labels?: Record<string, { value?: string }> }> }>('wikidata', { url, ttlSeconds: 30 * 86_400 })
    for (const id of batch) {
      const v = data.entities?.[id]?.labels?.[lang]?.value
      if (v) out.set(id, v)
    }
  }
  return out
}

export async function tripLocalNames(fetcher: ProviderFetcher, trip: TripDetail): Promise<{ places: Record<string, LocalName> }> {
  const acts = trip.days.flatMap((d) => d.activities).filter((a) => a.latlng)
  const guess = localLanguageOf(trip.countryCode) ?? 'en'
  const places: Record<string, LocalName> = {}
  const rev = new Map<string, { lang: string; r: Awaited<ReturnType<typeof reverse>> }>()
  for (const a of acts) {
    try {
      let lang = guess
      let r = await reverse(fetcher, a.latlng!, lang)
      // Multi-country trips: ask again in that country's language.
      const here = localLanguageOf(r?.country_code)
      if (here && here !== lang) {
        lang = here
        r = await reverse(fetcher, a.latlng!, lang)
      }
      rev.set(a.id, { lang, r })
    } catch {
      rev.set(a.id, { lang: guess, r: null })
    }
  }
  // Places the planner found are Wikidata items: their local label is the name on the sign.
  const byLang = new Map<string, string[]>()
  for (const a of acts) {
    if (!a.externalId || !/^Q\d+$/.test(a.externalId)) continue
    const lang = rev.get(a.id)?.lang ?? guess
    byLang.set(lang, [...(byLang.get(lang) ?? []), a.externalId])
  }
  const labels = new Map<string, string>()
  for (const [lang, ids] of byLang) {
    try {
      for (const [k, v] of await wikidataLabels(fetcher, [...new Set(ids)], lang === 'nb' ? 'nb' : lang)) labels.set(`${lang}:${k}`, v)
    } catch {
      // no local names this time
    }
  }
  for (const a of acts) {
    const { lang, r } = rev.get(a.id) ?? { lang: guess, r: null }
    const near = r && typeof r.distance === 'number' ? r.distance : Infinity
    const name = (a.externalId && labels.get(`${lang}:${a.externalId}`)) || (r?.name && near <= NAME_WITHIN_M ? r.name : null)
    const address = r?.formatted && near <= ADDRESS_WITHIN_M ? r.formatted : null
    if (name || address) places[a.id] = { name: name ?? null, address }
  }
  return { places }
}
