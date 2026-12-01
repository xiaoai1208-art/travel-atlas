import type { Env } from '../env.js'
import { completeJson } from '../assistant/llm.js'
import type { JsonSchema } from '../assistant/prompts.js'
import type { ProviderFetcher } from '../providers/fetcher.js'
import type { Candidate } from '../planner/types.js'
import type { Poi, PoiKind } from './geoapify.js'

export type AiPick = { id: string; reason: string }
export type AiDish = { name: string; note: string }

const str = { type: 'string' }
const schema: JsonSchema = {
  name: 'place_picks',
  schema: {
    type: 'object',
    properties: {
      summary: str,
      picks: { type: 'array', items: { type: 'object', properties: { id: str, reason: str }, required: ['id', 'reason'] } },
      mustTry: { type: 'array', items: { type: 'object', properties: { name: str, note: str }, required: ['name', 'note'] } },
    },
    required: ['summary', 'picks', 'mustTry'],
  },
}

const KIND_TEXT: Record<PoiKind, string> = {
  food: 'restaurants and food courts for a visitor who wants good local food',
  cafe: 'cafés worth a visit',
  stay: 'places to stay, covering different budgets and areas',
  sights: 'sights and attractions most worth a visitor’s time',
}

type Listed = { id: string; line: string }

function listPois(pois: Poi[]): Listed[] {
  return pois.map((p, i) => {
    const bits = [
      p.name,
      p.categories.filter((c) => c.split('.').length > 1).slice(0, 2).join('/'),
      p.cuisine.length ? `cuisine: ${p.cuisine.join(', ')}` : '',
      p.stars ? `${p.stars}★` : '',
      p.brand ? `chain: ${p.brand}` : '',
      p.distanceM != null ? `${(p.distanceM / 1000).toFixed(1)} km from centre` : '',
      p.wikidataId ? 'has Wikipedia/Wikidata entry' : '',
    ].filter(Boolean)
    return { id: `g${i}`, line: bits.join(' | ') }
  })
}

function listCandidates(cands: Candidate[], lang: 'zh' | 'en'): Listed[] {
  return cands.map((c, i) => {
    const name = (lang === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.id
    const desc = c.description.en ?? c.description.zh ?? ''
    const bits = [name, desc, c.whs ? 'UNESCO World Heritage' : '', `${c.sitelinks} Wikipedia editions`, `${c.distanceFromCentreKm} km from centre`].filter(Boolean)
    return { id: `w${i}`, line: bits.join(' | ') }
  })
}

/**
 * The AI chooses from REAL places only (Geoapify/OpenStreetMap and Wikidata) and explains its choice.
 * Ids it returns that are not in the list are dropped, so it cannot add places that do not exist.
 */
export async function aiPicks(
  fetcher: ProviderFetcher,
  env: Env,
  args: { city: string; country: string | null; kind: PoiKind; lang: 'zh' | 'en'; pois: Poi[]; candidates: Candidate[] },
): Promise<{ picks: Array<AiPick & { source: 'geoapify' | 'wikidata'; ref: string; name: string }>; mustTry: AiDish[]; summary: string }> {
  const listed = [...listCandidates(args.candidates.slice(0, 30), args.lang), ...listPois(args.pois.slice(0, 50))]
  const refs = new Map<string, { source: 'geoapify' | 'wikidata'; ref: string; name: string }>()
  args.candidates.slice(0, 30).forEach((c, i) => refs.set(`w${i}`, { source: 'wikidata', ref: c.id, name: (args.lang === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.id }))
  args.pois.slice(0, 50).forEach((p, i) => refs.set(`g${i}`, { source: 'geoapify', ref: p.id, name: p.name }))
  if (listed.length === 0) return { picks: [], mustTry: [], summary: '' }

  const language = args.lang === 'zh' ? 'Simplified Chinese' : 'English'
  const system = `You are a well-travelled local guide writing for Travel Atlas. Write in ${language}.
From the LIST of real ${KIND_TEXT[args.kind]} in ${args.city}${args.country ? `, ${args.country}` : ''}, pick the 6–8 best for a traveller and say in one short sentence each why.
RULES:
- Pick ONLY by the given id (e.g. "g3", "w1"). Never add places that are not in the list.
- Prefer places that are well known, distinctive or typical of the city; avoid international chains unless nothing else fits; mix areas and price levels where possible.
- Reasons may use your general knowledge of the place or its type, but NEVER state prices, opening hours, phone numbers, addresses, ratings or awards you are not sure of.
- "summary": 1–2 sentences on what this city is like for ${args.kind === 'stay' ? 'where to stay' : args.kind === 'sights' ? 'sightseeing' : 'eating'}.
- "mustTry": ${args.kind === 'food' || args.kind === 'cafe' ? 'up to 6 dishes or drinks this city/region is known for (name + one-line note). General knowledge, no restaurant names.' : 'return [].'}`
  const user = `LIST (id | details):\n${listed.map((l) => `${l.id} | ${l.line}`).join('\n')}`
  const out = await completeJson<{ summary?: string; picks?: AiPick[]; mustTry?: AiDish[] }>(
    fetcher,
    env,
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    1400,
    schema,
  )
  const seen = new Set<string>()
  const picks: Array<AiPick & { source: 'geoapify' | 'wikidata'; ref: string; name: string }> = []
  for (const p of out.picks ?? []) {
    const ref = refs.get(String(p.id).trim())
    if (!ref || seen.has(p.id) || !p.reason?.trim()) continue
    seen.add(p.id)
    picks.push({ id: p.id, reason: p.reason.trim().slice(0, 240), ...ref })
    if (picks.length >= 8) break
  }
  const mustTry = args.kind === 'food' || args.kind === 'cafe' ? (out.mustTry ?? []).filter((d) => d.name?.trim()).slice(0, 6).map((d) => ({ name: d.name.trim().slice(0, 60), note: (d.note ?? '').trim().slice(0, 160) })) : []
  return { picks, mustTry, summary: (out.summary ?? '').trim().slice(0, 400) }
}
