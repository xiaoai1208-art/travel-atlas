import type { ProviderFetcher } from '../providers/fetcher.js'
import { itemNames } from './wikimedia.js'

/**
 * Practical facts a traveller needs before landing, read from the country's Wikidata item:
 * emergency numbers, plug types, mains voltage, driving side and the calling code.
 * Anything Wikidata does not record is returned as empty / null, never guessed.
 */
export type Essentials = {
  wikidataId: string
  /** `addedFrom`: uses that Wikidata leaves out, added from the country's tourism office (named, linked). */
  emergency: Array<{ number: string; uses: Array<{ zh: string | null; en: string | null }>; addedFrom?: { name: string; url: string } }>
  /** IEC letter ("C") from Wikidata's aliases, plus the plug's name. */
  plugs: Array<{ type: string | null; zh: string | null; en: string | null }>
  voltage: Array<{ volts: number; hertz: number | null }>
  drivingSide: 'left' | 'right' | null
  callingCode: string | null
  source: { name: 'Wikidata'; url: string; licence: 'CC0' }
}

type Snak = { datavalue?: { value?: unknown } }
type Claim = { rank: 'preferred' | 'normal' | 'deprecated'; mainsnak: Snak; qualifiers?: Record<string, Snak[]> }
type Entity = { claims?: Record<string, Claim[]> }

/**
 * What Wikidata leaves out about a number, from the country's own tourism office. Japan: Wikidata lists
 * 119 only as the fire department, but 119 is also the number for an ambulance — what visitors most
 * need to know (JNTO, "Fire/Ambulance 119").
 */
const EMERGENCY_ADDITIONS: Record<string, Array<{ number: string; uses: Array<{ zh: string; en: string }>; source: { name: string; url: string } }>> = {
  Q17: [
    {
      number: '119',
      uses: [{ zh: '救护车', en: 'ambulance' }],
      source: { name: 'JNTO', url: 'https://www.japan.travel/en/plan/hotline/' },
    },
  ],
}

const LEFT = 'Q11920728'
const RIGHT = 'Q14565199'

const itemId = (s: Snak | undefined) => {
  const v = s?.datavalue?.value as { id?: string } | undefined
  return typeof v?.id === 'string' ? v.id : null
}
const amount = (s: Snak | undefined) => {
  const v = s?.datavalue?.value as { amount?: string } | undefined
  const n = v?.amount ? Number(v.amount) : NaN
  return Number.isFinite(n) ? n : null
}

/** Current statements: preferred ones if any, else normal ones; anything with an end date (P582) is history. */
export function currentClaims(claims: Claim[] | undefined): Claim[] {
  const live = (claims ?? []).filter((c) => c.rank !== 'deprecated' && !c.qualifiers?.P582)
  const preferred = live.filter((c) => c.rank === 'preferred')
  return preferred.length ? preferred : live
}

/** Plugs are best known by their IEC letter, which Wikidata keeps as an English alias ("Type C"). */
async function plugLetters(fetcher: ProviderFetcher, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!ids.length) return out
  const res = await fetcher.fetchJson<{ entities?: Record<string, { labels?: Record<string, { value: string }>; aliases?: Record<string, Array<{ value: string }>> }> }>('wikidata', {
    url: `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels%7Caliases&languages=en&ids=${ids.slice(0, 50).join('%7C')}`,
    ttlSeconds: 30 * 86_400,
  })
  for (const id of ids) {
    const e = res.data.entities?.[id]
    const all = [e?.labels?.en?.value, ...(e?.aliases?.en ?? []).map((a) => a.value)]
    const m = all.map((x) => /^Type ([A-N])$/i.exec(x ?? '')).find(Boolean)
    if (m) out.set(id, m[1]!.toUpperCase())
  }
  return out
}

export async function countryEssentials(fetcher: ProviderFetcher, qid: string): Promise<Essentials> {
  const res = await fetcher.fetchJson<{ entities?: Record<string, Entity> }>('wikidata', {
    url: `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${qid}`,
    ttlSeconds: 7 * 86_400,
  })
  const claims = res.data.entities?.[qid]?.claims ?? {}

  const emergencyClaims = currentClaims(claims.P2852)
  const plugIds = currentClaims(claims.P2853).map((c) => itemId(c.mainsnak)).filter((x): x is string => !!x)
  const numberIds = emergencyClaims.map((c) => itemId(c.mainsnak)).filter((x): x is string => !!x)
  const useIds = emergencyClaims.flatMap((c) => (c.qualifiers?.P366 ?? []).map(itemId)).filter((x): x is string => !!x)
  const names = await itemNames(fetcher, [...plugIds, ...numberIds, ...useIds])
  const letters = await plugLetters(fetcher, plugIds)

  const emergency: Essentials['emergency'] = []
  for (const c of emergencyClaims) {
    const id = itemId(c.mainsnak)
    const label = id ? (names.get(id)?.en ?? names.get(id)?.zh) : null
    // The items are named after the number itself ("112"); keep only labels that are a dialable number.
    if (!label || !/^[\d\s+]{2,8}$/.test(label)) continue
    const uses = (c.qualifiers?.P366 ?? []).map(itemId).filter((x): x is string => !!x).map((u) => names.get(u) ?? { zh: null, en: null })
    const existing = emergency.find((e) => e.number === label.trim())
    if (existing) existing.uses.push(...uses)
    else emergency.push({ number: label.trim(), uses })
  }

  for (const add of EMERGENCY_ADDITIONS[qid] ?? []) {
    const e = emergency.find((x) => x.number === add.number)
    if (!e) continue
    const missing = add.uses.filter((u) => !e.uses.some((x) => x.en?.toLowerCase() === u.en.toLowerCase()))
    if (missing.length) {
      e.uses.push(...missing)
      e.addedFrom = add.source
    }
  }

  const voltage: Essentials['voltage'] = []
  for (const c of currentClaims(claims.P2884)) {
    const volts = amount(c.mainsnak)
    if (volts === null) continue
    const hertz = amount(c.qualifiers?.P2144?.[0])
    if (!voltage.some((v) => v.volts === volts && v.hertz === hertz)) voltage.push({ volts, hertz })
  }

  const sides = new Set(currentClaims(claims.P1622).map((c) => itemId(c.mainsnak)))
  const drivingSide = sides.size === 1 ? (sides.has(LEFT) ? 'left' : sides.has(RIGHT) ? 'right' : null) : null

  const code = currentClaims(claims.P474)[0]?.mainsnak.datavalue?.value
  return {
    wikidataId: qid,
    emergency,
    plugs: plugIds
      .map((id) => ({ type: letters.get(id) ?? null, ...(names.get(id) ?? { zh: null, en: null }) }))
      .filter((n) => n.type || n.zh || n.en)
      .sort((a, b) => (a.type ?? 'Z').localeCompare(b.type ?? 'Z')),
    voltage,
    drivingSide,
    callingCode: typeof code === 'string' ? code : null,
    source: { name: 'Wikidata', url: `https://www.wikidata.org/wiki/${qid}`, licence: 'CC0' },
  }
}

/** Typical weather per calendar month, averaged over the last three complete years of observations. */
export type MonthlyClimate = {
  latlng: [number, number]
  timezone: string
  years: number[]
  months: Array<{ month: number; maxC: number; minC: number; wetDays: number; precipMm: number; daylightH: number | null }>
  source: { name: 'Open-Meteo historical weather (ERA5)'; url: string; licence: 'CC BY 4.0' }
}

type ArchiveDaily = {
  timezone?: string
  daily?: {
    time: string[]
    temperature_2m_max: Array<number | null>
    temperature_2m_min: Array<number | null>
    precipitation_sum: Array<number | null>
    daylight_duration?: Array<number | null>
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function summariseMonths(d: NonNullable<ArchiveDaily['daily']>, years: number): MonthlyClimate['months'] {
  const acc = Array.from({ length: 12 }, () => ({ n: 0, max: 0, min: 0, wet: 0, precip: 0, dl: 0, dlN: 0 }))
  d.time.forEach((t, i) => {
    const mx = d.temperature_2m_max[i]
    const mn = d.temperature_2m_min[i]
    if (mx === null || mn === null || mx === undefined || mn === undefined) return
    const a = acc[Number(t.slice(5, 7)) - 1]!
    a.n++
    a.max += mx
    a.min += mn
    const p = d.precipitation_sum[i] ?? 0
    a.precip += p
    if (p >= 1) a.wet++
    const dl = d.daylight_duration?.[i]
    if (typeof dl === 'number') {
      a.dl += dl
      a.dlN++
    }
  })
  return acc.flatMap((a, i) =>
    a.n === 0
      ? []
      : [
          {
            month: i + 1,
            maxC: round1(a.max / a.n),
            minC: round1(a.min / a.n),
            // Per-month figures: totals divided by the number of years observed.
            wetDays: Math.round(a.wet / years),
            precipMm: Math.round(a.precip / years),
            daylightH: a.dlN ? round1(a.dl / a.dlN / 3600) : null,
          },
        ],
  )
}

export async function monthlyClimate(fetcher: ProviderFetcher, lat: number, lng: number, now = new Date()): Promise<MonthlyClimate | null> {
  const la = Math.round(lat * 10) / 10
  const lo = Math.round(lng * 10) / 10
  const last = now.getUTCFullYear() - 1
  const years = [last - 2, last - 1, last]
  const url =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${la}&longitude=${lo}&start_date=${years[0]}-01-01&end_date=${last}-12-31` +
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,daylight_duration&timezone=auto'
  // Three years of daily observations: the archive can take half a minute the first time (kept 30 days).
  const { data } = await fetcher.fetchJson<ArchiveDaily>('openmeteo', { url, ttlSeconds: 30 * 86_400, timeoutMs: 60_000, retries: 1 })
  if (!data.daily) return null
  const months = summariseMonths(data.daily, years.length)
  if (months.length < 12) return null
  return {
    latlng: [la, lo],
    timezone: data.timezone ?? 'UTC',
    years,
    months,
    source: { name: 'Open-Meteo historical weather (ERA5)', url: 'https://open-meteo.com/en/docs/historical-weather-api', licence: 'CC BY 4.0' },
  }
}
