import { AppError } from '../lib/errors.js'
import type { ProviderFetcher } from '../providers/fetcher.js'

/** An exchange rate from Frankfurter: 1 unit of `base` = `rate` units of `quote`, published on `date`. */
export type FxRate = { base: string; quote: string; rate: number; date: string; provider: 'frankfurter' }

type RateRow = { date: string; base: string; quote: string; rate: number }

const today = () => new Date().toISOString().slice(0, 10)

/**
 * Reference rate for a date (or the latest when the date is missing or in the future).
 * Returns null when Frankfurter has no rate for this pair. Same-currency pairs are 1 by definition.
 */
export async function getRate(fetcher: ProviderFetcher, base: string, quote: string, date?: string | null): Promise<FxRate | null> {
  if (base === quote) return { base, quote, rate: 1, date: date && date <= today() ? date : today(), provider: 'frankfurter' }
  const past = date && date < today() ? date : null
  const url = `https://api.frankfurter.dev/v2/rates?base=${base}&quotes=${quote}${past ? `&date=${past}` : ''}`
  const { data } = await fetcher.fetchJson<RateRow[]>('frankfurter', { url, ttlSeconds: past ? 30 * 86_400 : 6 * 3600 })
  const row = Array.isArray(data) ? data.find((r) => r.quote === quote) : undefined
  if (!row || !(row.rate > 0)) return null
  return { base, quote, rate: row.rate, date: row.date, provider: 'frankfurter' }
}

export type FxCurrency = { code: string; name: string; symbol: string | null }

/** Currencies Frankfurter can convert today (fiat only). */
export async function listCurrencies(fetcher: ProviderFetcher): Promise<FxCurrency[]> {
  const { data } = await fetcher.fetchJson<Array<{ iso_code: string; name: string; symbol: string | null; type: string; end_date: string | null }>>('frankfurter', {
    url: 'https://api.frankfurter.dev/v2/currencies',
    ttlSeconds: 86_400,
  })
  const recent = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10)
  return data
    .filter((c) => c.type === 'currency' && /^[A-Z]{3}$/.test(c.iso_code) && (!c.end_date || c.end_date >= recent))
    .map((c) => ({ code: c.iso_code, name: c.name, symbol: c.symbol }))
    .sort((a, b) => a.code.localeCompare(b.code))
}

export async function convert(fetcher: ProviderFetcher, amount: number, from: string, to: string, date?: string | null) {
  const rate = await getRate(fetcher, from, to, date)
  if (!rate) throw new AppError(422, 'fx_unavailable', `No exchange rate is available for ${from} → ${to}.`)
  return { amount, from, to, result: Math.round(amount * rate.rate * 100) / 100, rate }
}
