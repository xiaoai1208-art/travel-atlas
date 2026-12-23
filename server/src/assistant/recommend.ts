import type { AppContext } from '../context.js'
import { pastClimate } from '../planner/climate.js'
import { scoreCandidate } from '../planner/ruleEngine.js'
import type { Candidate, Category, PlanInput } from '../planner/types.js'
import { fetchCandidates, isChainOutlet } from '../planner/wikidataSource.js'
import { familyOf, isChurch, notASight } from '../planner/categories.js'
import { haversineKm } from '../planner/geo.js'
import { placesNear } from '../services/geoapify.js'
import { completeJson } from './llm.js'
import { picksPrompt, picksSchema } from './prompts.js'
import type { Brief, CitySuggestion, PlacesCard, TimeNote } from './types.js'

type Lang = 'zh' | 'en'

/** Places shown per city, and how many real places the AI chooses from. */
const PICKS = 6
const LIST = 24

const nameOf = (c: Candidate, lang: Lang) => (lang === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.id

/** The first and last day of a month the next time it comes round (for past-years climate). */
export function monthRange(month: number, today: string): { start: string; end: string } {
  let y = Number(today.slice(0, 4))
  if (month < Number(today.slice(5, 7))) y++
  const last = new Date(Date.UTC(y, month, 0)).getUTCDate()
  const mm = String(month).padStart(2, '0')
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, '0')}` }
}

/**
 * Concrete places for the first turn, before any plan: for each city the real places (Wikidata) that
 * fit the traveller best — the AI chooses among them and says why and when — with what the months were
 * like there in recent years (Open-Meteo). Places shown before are never repeated; asking for more
 * detail ("具体一点") adds real cafés and restaurants (OpenStreetMap) next to the places already shown.
 */
export async function recommendFor(
  ctx: AppContext,
  b: Brief,
  cities: CitySuggestion[],
  lang: Lang,
  opts: { shown: Set<string>; deeper: boolean; previous: PlacesCard | null; today: string },
): Promise<{ card: PlacesCard; reply: string; ids: string[] }> {
  const months = (b.months?.length ? b.months : b.startDate ? [Number(b.startDate.slice(5, 7))] : []).slice(0, 2)
  const range = b.startDate && b.endDate ? { start: b.startDate, end: b.endDate } : months.length ? monthRange(months[0]!, opts.today) : { start: opts.today, end: opts.today }
  const prefs = [...new Set([...b.interests, ...(b.foodFocus ? (['food'] as Category[]) : [])])]
  const lists = await Promise.all(
    cities.map(async (c) => {
      const input: PlanInput = {
        destination: { name: c.name, nameEn: c.nameEn ?? null, displayName: c.displayName, countryCode: c.countryCode, latlng: c.latlng, radiusKm: c.radiusKm, osmUrl: c.osmUrl, wikidataId: c.wikidataId },
        startDate: range.start,
        endDate: range.end,
        travellers: b.travellers ?? 2,
        budget: null,
        currency: 'USD',
        preferences: prefs,
        keywords: b.keywords,
        pace: 'moderate',
        avoid: b.avoid,
        popularity: b.popularity ?? (b.audience === 'young' ? 'balanced' : undefined),
      }
      let found: Candidate[] = []
      try {
        found = await fetchCandidates(ctx.fetcher, input)
      } catch {
        found = []
      }
      // Only places of this city: within reach of its centre, not hotels or stations.
      const reach = Math.max(40, c.radiusKm * 3)
      const top = found
        .filter((x) => !x.mealOnly && !opts.shown.has(x.id) && !isChainOutlet(nameOf(x, lang)) && !notASight(x) && haversineKm(c.latlng, x.latlng) <= reach)
        .sort((x, y) => scoreCandidate(y, input) - scoreCandidate(x, input))
        .slice(0, LIST)
      const climate: PlacesCard['cities'][number]['climate'] = []
      for (const m of months) {
        try {
          const r = monthRange(m, opts.today)
          const cl = await pastClimate(ctx.fetcher, c.latlng, r.start, r.end)
          if (cl) climate.push({ month: m, maxC: cl.avgMaxC, minC: cl.avgMinC, wetDayShare: cl.wetDayShare, years: cl.years })
        } catch {
          // optional
        }
      }
      return { city: c, top, climate }
    }),
  )

  let reply = ''
  let chosen = new Map<string, { picks: Array<{ id: string; why: string; when: string }>; events: Array<{ name: string; when: string }> }>()
  if (lists.some((l) => l.top.length)) {
    const facts = lists
      .map((l) => {
        const cl = l.climate.map((x) => `month ${x.month}: avg high ${x.maxC}°C, low ${x.minC}°C, wet days ${Math.round(x.wetDayShare * 100)}%`).join('; ')
        const rows = l.top.map((x) => `${x.id} | ${nameOf(x, lang)} | ${x.categories.join('/') || 'sight'} | ${x.sitelinks} | ${x.indoor ? 'indoor' : 'outdoor'} | ${Math.round(haversineKm(l.city.latlng, x.latlng))} km`).join('\n')
        return `City: ${l.city.name} (${l.city.displayName}; country ${l.city.countryCode ?? '?'}; centre ${l.city.latlng.map((v) => v.toFixed(2)).join(', ')})${cl ? `\nPast years (Open-Meteo): ${cl}` : ''}\n${rows}`
      })
      .join('\n\n')
    const who = [b.audience ? `traveller: ${b.audience}` : '', b.interests.length ? `likes: ${b.interests.join(', ')}` : '', b.keywords.length ? `keywords: ${b.keywords.join(', ')}` : '', b.notes ?? '', (b.experiences ?? []).map((e) => e.need).join(', '), months.length ? `months: ${months.join(', ')}` : '', opts.deeper ? 'deeper: true' : '']
      .filter(Boolean)
      .join('; ')
    try {
      const out = await completeJson<{ cities?: Array<{ city?: string; picks?: Array<{ id?: string; why?: string; when?: string }>; events?: Array<{ name?: string; when?: string }> }>; reply?: string }>(
        ctx.fetcher,
        ctx.env,
        [
          { role: 'system', content: picksPrompt(lang) },
          { role: 'user', content: `Traveller: ${who || 'no details'}\n\n${facts}` },
        ],
        1800,
        picksSchema,
      )
      reply = typeof out.reply === 'string' ? out.reply.slice(0, 400) : ''
      for (const c of out.cities ?? []) {
        if (typeof c.city !== 'string') continue
        chosen.set(c.city, {
          picks: (c.picks ?? []).filter((p) => typeof p.id === 'string').map((p) => ({ id: p.id!, why: (p.why ?? '').slice(0, 160), when: (p.when ?? '').slice(0, 40) })),
          events: (c.events ?? []).filter((e) => typeof e.name === 'string').map((e) => ({ name: e.name!.slice(0, 60), when: (e.when ?? '').slice(0, 40) })).slice(0, 3),
        })
      }
    } catch {
      chosen = new Map()
    }
  }

  const card: PlacesCard = { type: 'places', cities: [] }
  const ids: string[] = []
  for (const l of lists) {
    const byId = new Map(l.top.map((x) => [x.id, x]))
    const ai = chosen.get(l.city.name)
    // Only ids from the real list count; without the AI's choice the best-scored places are shown.
    const picks = (ai?.picks ?? []).filter((p) => byId.has(p.id))
    // Never four palaces or six churches: at most two of a kind.
    const list = capKinds(picks.length ? picks : l.top.map((x) => ({ id: x.id, why: '', when: '' })), byId, 2).slice(0, picks.length ? PICKS + 1 : PICKS)
    const rows: PlacesCard['cities'][number]['picks'] = list.map((p) => {
      const x = byId.get(p.id)!
      ids.push(x.id)
      return { id: x.id, name: nameOf(x, lang), why: p.why, when: p.when, indoor: x.indoor, latlng: x.latlng, wikidataId: x.id }
    })
    card.cities.push({ name: l.city.name, climate: l.climate, picks: rows, events: ai?.events ?? [] })
  }
  // More detail on what was shown last time: real places to eat right next to each of them.
  if (opts.deeper && opts.previous) {
    for (const pc of opts.previous.cities) {
      const target = card.cities.find((x) => x.name === pc.name)
      if (!target) continue
      for (const p of pc.picks.slice(0, 4)) {
        try {
          const near = (await placesNear(ctx.fetcher, p.latlng, 0.4, 'cafe', lang, 12))
            .concat(await placesNear(ctx.fetcher, p.latlng, 0.4, 'food', lang, 12))
            .filter((x) => x.name && !x.brand && !isChainOutlet(x.name))
            .slice(0, 3)
          if (near.length) target.picks.unshift({ ...p, why: p.why, near: near.map((x) => x.name!) })
        } catch {
          // optional
        }
      }
    }
  }
  return { card, reply, ids }
}

/** Climate notes for a trip check from a places card (shown on the first turn). */
export function climateNotes(card: PlacesCard): TimeNote[] {
  return card.cities.flatMap((c) => c.climate.map((x) => ({ kind: 'climate' as const, city: c.name, month: x.month, maxC: x.maxC, minC: x.minC, wetDayShare: x.wetDayShare, years: x.years })))
}

/** Keep at most `max` places of one kind (churches; palaces; museums; temples and shrines), in order. */
export function capKinds<T extends { id: string }>(list: T[], byId: Map<string, Candidate>, max: number): T[] {
  const count = new Map<string, number>()
  return list.filter((p) => {
    const c = byId.get(p.id)
    if (!c) return false
    const kind = isChurch(c) ? 'church' : familyOf(c)
    if (!kind || kind === 'green' || kind === 'shopping') return true
    const n = (count.get(kind) ?? 0) + 1
    count.set(kind, n)
    return n <= max
  })
}
