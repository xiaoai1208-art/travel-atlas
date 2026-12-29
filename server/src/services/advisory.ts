import type { ProviderFetcher } from '../providers/fetcher.js'
import { countries } from '../data/countries.js'

/** The U.S. Department of State's advisory for a country: level 1 (normal precautions) to 4 (do not travel). */
export type Advisory = { level: 1 | 2 | 3 | 4; title: string; url: string; updated: string | null }

type Row = { Title?: string; Link?: string; Updated?: string }

// The feed names countries its own way; these do not match the country list by name.
const ALIAS: Record<string, string> = {
  burma: 'MM',
  'north korea': 'KP',
  'south korea': 'KR',
  'the bahamas': 'BS',
  'the gambia': 'GM',
  "cote d'ivoire": 'CI',
  'democratic republic of the congo': 'CD',
  'republic of congo': 'CG',
  'federated states of micronesia': 'FM',
  macau: 'MO',
  'hong kong': 'HK',
  gaza: 'PS',
  'west bank': 'PS',
  turkiye: 'TR',
  'cabo verde': 'CV',
  eswatini: 'SZ',
  'timor-leste': 'TL',
  czechia: 'CZ',
}

const fold = (x: string) =>
  x
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .trim()

let byName: Map<string, string> | null = null
function codeOf(name: string): string | null {
  if (!byName) {
    byName = new Map()
    for (const c of countries) {
      byName.set(fold(c.name.en), c.code)
      byName.set(fold(c.name.officialEn), c.code)
    }
  }
  const n = fold(name)
  return ALIAS[n] ?? byName.get(n) ?? null
}

/** Every country's advisory, keyed by ISO code (read once a day). */
export async function advisories(fetcher: ProviderFetcher): Promise<Map<string, Advisory>> {
  const { data } = await fetcher.fetchJson<Row[]>('state_dept', { url: 'https://cadataapi.state.gov/api/TravelAdvisories', headers: { Accept: 'application/json' } })
  const out = new Map<string, Advisory>()
  for (const r of Array.isArray(data) ? data : []) {
    const m = /^(.+?)\s+-\s+Level\s+([1-4])\b/.exec(r.Title ?? '')
    if (!m) continue
    const code = codeOf(m[1]!)
    if (!code) continue
    const level = Number(m[2]) as Advisory['level']
    // One country can have several entries (Israel and Gaza): the strictest counts.
    const prev = out.get(code)
    if (prev && prev.level >= level) continue
    out.set(code, { level, title: r.Title!, url: r.Link ?? 'https://travel.state.gov/', updated: r.Updated ?? null })
  }
  return out
}

/** The advisory for these countries at level 3 or 4 ("reconsider" / "do not travel"), strictest first. */
export async function seriousAdvisories(fetcher: ProviderFetcher, codes: string[]): Promise<Array<Advisory & { country: string }>> {
  const all = await advisories(fetcher)
  return [...new Set(codes.map((c) => c.toUpperCase()))]
    .map((c) => ({ country: c, a: all.get(c) }))
    .filter((x): x is { country: string; a: Advisory } => !!x.a && x.a.level >= 3)
    .map((x) => ({ ...x.a, country: x.country }))
    .sort((a, b) => b.level - a.level)
}
