import type { ProviderFetcher } from '../providers/fetcher.js'

type NagerHoliday = { date: string; localName: string; name: string; global: boolean; types?: string[] }

/**
 * National public holidays of one country in one year (Nager.Date, free, no key), as date → name.
 * Only holidays for the whole country that close offices and many shops ("Public"); regional ones are left out.
 * The English name is kept (shown on English trips; Chinese trips only say it is a public holiday).
 */
export async function publicHolidays(fetcher: ProviderFetcher, countryCode: string, year: number): Promise<Record<string, string>> {
  if (!/^[A-Z]{2}$/.test(countryCode) || !Number.isInteger(year)) return {}
  const { data } = await fetcher.fetchJson<NagerHoliday[]>('nager', { url: `https://date.nager.at/api/v3/PublicHolidays/${year}/${countryCode}` })
  const out: Record<string, string> = {}
  for (const h of Array.isArray(data) ? data : []) {
    if (!h || typeof h.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(h.date) || h.global === false) continue
    if (h.types && h.types.length && !h.types.includes('Public')) continue
    const name = h.name || h.localName
    out[h.date] = out[h.date] ? `${out[h.date]} / ${name}` : name
  }
  return out
}
