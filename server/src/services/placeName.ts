import type { ProviderFetcher } from '../providers/fetcher.js'
import { searchCities } from './geocode.js'
import { itemNames } from './wikimedia.js'

const CJK = /[㐀-鿿]/
const norm = (x: string) =>
  x
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[市州省県县区]$/, '')
    .trim()

type Claims = Record<string, Array<{ mainsnak?: { datavalue?: { value?: { id?: string } | string } } }>>

/** ISO codes (P297) of the countries (P17) each item is in. */
async function countriesOf(fetcher: ProviderFetcher, qids: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>()
  if (!qids.length) return out
  const get = async (ids: string[]) =>
    (
      await fetcher.fetchJson<{ entities?: Record<string, { claims?: Claims }> }>('wikidata', {
        url: `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.join('%7C')}`,
      })
    ).data.entities ?? {}
  const items = await get(qids.slice(0, 50))
  const countryIds = new Map<string, string[]>()
  for (const q of qids) {
    const ids = (items[q]?.claims?.P17 ?? []).map((c) => (c.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id).filter((x): x is string => !!x)
    countryIds.set(q, ids)
  }
  const all = [...new Set([...countryIds.values()].flat())]
  const countries = all.length ? await get(all.slice(0, 50)) : {}
  for (const [q, ids] of countryIds) {
    out.set(
      q,
      new Set(ids.map((id) => countries[id]?.claims?.P297?.[0]?.mainsnak?.datavalue?.value).filter((x): x is string => typeof x === 'string').map((x) => x.toUpperCase())),
    )
  }
  return out
}

/**
 * The name of a city in the other language, e.g. "赫本" → "Höfn" for a trip in Iceland. A candidate
 * only counts when its own name equals what was asked and, when a country is given, it lies in that
 * country, so "赫本" never becomes Bern. Returns null when nothing matches.
 */
export async function placeNameIn(fetcher: ProviderFetcher, q: string, lang: 'zh' | 'en', country?: string | null): Promise<string | null> {
  const fromZh = CJK.test(q)
  const qids = new Set<string>()
  try {
    for (const r of await searchCities(fetcher, q, fromZh ? 'zh' : 'en', { country: country ?? undefined })) if (r.wikidataId) qids.add(r.wikidataId)
  } catch {
    /* Wikidata search below may still find it */
  }
  try {
    const res = await fetcher.fetchJson<{ search?: Array<{ id: string }> }>('wikidata', {
      url: `https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&limit=${country ? 40 : 10}&language=${fromZh ? 'zh' : 'en'}&uselang=${fromZh ? 'zh' : 'en'}&search=${encodeURIComponent(q)}`,
    })
    for (const s of res.data.search ?? []) qids.add(s.id)
  } catch {
    /* Nominatim candidates only */
  }
  const ids = [...qids].slice(0, country ? 50 : 20)
  if (!ids.length) return null
  const names = await itemNames(fetcher, ids)
  const want = norm(q)
  const matching = ids.filter((id) => {
    const n = names.get(id)
    const own = fromZh ? n?.zh : n?.en
    return !!own && norm(own) === want && !!(lang === 'en' ? n?.en : n?.zh)
  })
  if (!matching.length) return null
  let pick = matching
  if (country) {
    const where = await countriesOf(fetcher, matching)
    const allowed = country.toUpperCase().split(',')
    pick = matching.filter((id) => allowed.some((code) => where.get(id)?.has(code)))
  }
  const first = pick[0]
  if (!first) return null
  const n = names.get(first)!
  return lang === 'en' ? n.en : n.zh
}
