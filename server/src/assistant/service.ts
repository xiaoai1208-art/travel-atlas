import { randomUUID } from 'node:crypto'
import type { AppContext } from '../context.js'
import { getCountry } from '../data/countries.js'
import { AppError, ProviderError } from '../lib/errors.js'
import { pastClimate } from '../planner/climate.js'
import { datesBetween, scoreCandidate } from '../planner/ruleEngine.js'
import { createPlan, editPlan, getPlan, MAX_PLAN_CITIES, MAX_PLAN_DAYS, regenerateDay } from '../planner/service.js'
import type { PlanView } from '../planner/service.js'
import { CATEGORIES } from '../planner/types.js'
import type { Candidate, Category, PlanInput } from '../planner/types.js'
import { getPopularCities } from '../services/countryMedia.js'
import { searchCities } from '../services/geocode.js'
import { itemCoordinate, itemNames } from '../services/wikimedia.js'
import { placeNameIn } from '../services/placeName.js'
import { haversineKm } from '../planner/geo.js'
import { completeJson } from './llm.js'
import type { LlmMessage } from './llm.js'
import { boostPrompt, boostSchema, recommendPrompt, recommendSchema, replyLanguage, summaryPrompt, summarySchema, understandPrompt, understandSchema } from './prompts.js'
import { emptyBrief } from './types.js'
import type { Brief, Card, ChatMessage, CitySuggestion, CityStop, Conversation, ConversationState, PlanCardDay, Understanding } from './types.js'

type Lang = 'zh' | 'en'
type Row = { id: string; title: string; state: string; messages: string; created_at: string; updated_at: string }

const GREETING: Record<Lang, string> = {
  zh: '你好！我是 Travel Atlas 的旅行助手。告诉我想去的国家或城市、什么时候出发、玩几天、几个人、大概预算，还有你的要求，比如「想去有特色的地方」「想吃当地美食」「天气凉快一点」。我会用真实的景点和天气数据帮你排行程。',
  en: "Hi! I'm the Travel Atlas trip assistant. Tell me the country or city, when you leave, how many days, how many people, a rough budget and what you like — e.g. \"places with local character\", \"local food\", \"somewhere cooler\". I'll build the plan from real places and weather data.",
}

const T = {
  zh: {
    rateLimited: 'AI 服务现在太忙（免费模型使用的人多），请等一两分钟再发一次。',
    failed: '抱歉，这次没能完成，请再试一次。',
    noCities: '这个国家暂时找不到可用的城市数据，可以直接告诉我想去的城市名。',
    cityNotFound: (n: string) => `没有在地图数据里找到「${n}」，可以换个写法或说英文名吗？`,
    tooManyCities: (c: number, d: number) => `${c} 个城市排不进 ${d} 天，请多加几天或少去一个城市。`,
    planTitle: (dest: string, n: number) => `${dest} · ${n} 天行程`,
    planFallback: (n: number, hi: string[]) => `${n} 天的行程排好了${hi.length ? `，重点包括${hi.join('、')}` : ''}。完整安排见下面的卡片；开放时间未核实，出发前请确认。`,
    regenerated: (d: number, places: string) => `已重新安排第 ${d} 天：${places || '（附近没有合适的地点）'}`,
    removed: (n: string) => `已从行程中去掉「${n}」，时间已重新排好。`,
    placeNotFound: (n: string) => `行程里没有找到「${n}」。`,
    noPlanYet: '还没有行程可以修改，我先帮你排一个。',
    needDates: '还需要知道出发日期和玩几天，才能排行程。',
    askLogistics:
      '排之前想确认几件事，好让第一天和最后一天排得实际一点（不知道也没关系，直接说「先排」就行）：\n1）从哪里出发？\n2）第一天大概几点落地？最后一天的回程航班几点起飞？\n3）想要轻松、适中还是紧凑一点的节奏？有没有不想去的地方？',
    needPlace: '想去哪个国家或城市呢？',
    missingKey: 'AI 助手还没有配置：请在 server/.env 里加上 GEMINI_API_KEY（或 GROQ_API_KEY），然后重启后端。',
  },
  en: {
    rateLimited: 'The AI service is busy right now (the free models are in high demand). Please wait a minute or two and send again.',
    failed: 'Sorry, that did not work. Please try again.',
    noCities: 'No city data is available for this country right now — just tell me the city you want.',
    cityNotFound: (n: string) => `I could not find “${n}” in the map data. Could you try another spelling?`,
    tooManyCities: (c: number, d: number) => `${c} cities do not fit into ${d} days. Add days or drop a city.`,
    planTitle: (dest: string, n: number) => `${dest} · ${n}-day itinerary`,
    planFallback: (n: number, hi: string[]) => `Your ${n}-day plan is ready${hi.length ? `, with ${hi.join(', ')}` : ''}. The full schedule is in the card below; opening hours are not verified.`,
    regenerated: (d: number, places: string) => `Day ${d} re-planned: ${places || '(no suitable places nearby)'}`,
    removed: (n: string) => `Removed “${n}” and re-timed the day.`,
    placeNotFound: (n: string) => `“${n}” is not in the plan.`,
    noPlanYet: 'There is no plan to change yet — let me make one first.',
    needDates: 'I still need the start date and the number of days.',
    askLogistics:
      'A few things first, so the first and last days are realistic (fine if you don\'t know yet — just say "go ahead"):\n1) Where are you flying from?\n2) Roughly when do you land on day 1, and when does the flight home leave on the last day?\n3) Relaxed, moderate or packed days? Anywhere you\'d rather skip?',
    needPlace: 'Which country or city would you like to visit?',
    missingKey: 'The AI assistant is not set up yet: add GEMINI_API_KEY (or GROQ_API_KEY) to server/.env and restart the server.',
  },
}

const now = () => new Date().toISOString()
const isCategory = (x: unknown): x is Category => typeof x === 'string' && (CATEGORIES as readonly string[]).includes(x)
const isoDate = (x: unknown) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) ? x : null)
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * Cities as the model or an older conversation gives them — plain names ("Tokyo") or
 * {name, country|countryCode, days} — as CityStops. Unknown countries and silly lengths are dropped.
 */
export function toStops(raw: unknown, fallbackCountry: string | null = null): CityStop[] {
  if (!Array.isArray(raw)) return []
  const out: CityStop[] = []
  for (const x of raw) {
    const o = typeof x === 'string' ? { name: x } : x && typeof x === 'object' ? (x as Record<string, unknown>) : null
    const name = typeof o?.name === 'string' ? o.name.trim().slice(0, 80) : ''
    if (!name || out.some((s) => s.name.toLowerCase() === name.toLowerCase())) continue
    const rawCode = typeof o?.countryCode === 'string' ? o.countryCode : typeof o?.country === 'string' ? o.country : ''
    const code = rawCode && getCountry(rawCode.toUpperCase()) ? rawCode.toUpperCase() : fallbackCountry
    const days = typeof o?.days === 'number' && o.days >= 1 && o.days <= MAX_PLAN_DAYS ? Math.round(o.days) : null
    out.push({ name, countryCode: code, days })
  }
  return out.slice(0, MAX_PLAN_CITIES)
}

/** The whole group's budget: an amount "per person" counts once for each traveller. */
export function totalBudget(b: Pick<Brief, 'budget' | 'budgetBasis' | 'travellers'>): number | null {
  if (!b.budget) return null
  return b.budgetBasis === 'per_person' ? b.budget * (b.travellers ?? 1) : b.budget
}

/** Merge the model's brief into the stored one, keeping only valid values. */
export function mergeBrief(prev: Brief, next: Partial<Brief> | undefined): Brief {
  if (!next) return prev
  const b: Brief = { ...prev }
  const code = typeof next.countryCode === 'string' ? next.countryCode.toUpperCase() : next.countryCode
  if (code === null || (typeof code === 'string' && getCountry(code))) b.countryCode = code ?? prev.countryCode
  if (Array.isArray(next.cities)) b.cities = toStops(next.cities)
  else b.cities = toStops(prev.cities)
  if (!b.countryCode && b.cities[0]?.countryCode) b.countryCode = b.cities[0].countryCode
  if (next.startDate !== undefined) b.startDate = isoDate(next.startDate) ?? (next.startDate === null ? null : prev.startDate)
  if (next.endDate !== undefined) b.endDate = isoDate(next.endDate) ?? (next.endDate === null ? null : prev.endDate)
  if (typeof next.days === 'number' && next.days >= 1 && next.days <= MAX_PLAN_DAYS) b.days = Math.round(next.days)
  if (typeof next.travellers === 'number' && next.travellers >= 1 && next.travellers <= 100) b.travellers = Math.round(next.travellers)
  if (typeof next.budget === 'number' && next.budget > 0) b.budget = next.budget
  if (next.budgetBasis === 'per_person' || next.budgetBasis === 'total') b.budgetBasis = next.budgetBasis
  else if ((next.budgetBasis as unknown) === '' || next.budgetBasis === null) b.budgetBasis = prev.budgetBasis ?? null
  if (typeof next.currency === 'string' && /^[A-Z]{3}$/.test(next.currency)) b.currency = next.currency
  if (Array.isArray(next.interests)) b.interests = [...new Set(next.interests.filter(isCategory))]
  if (Array.isArray(next.avoid)) b.avoid = [...new Set(next.avoid.filter(isCategory))]
  if (Array.isArray(next.keywords)) b.keywords = next.keywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).map((k) => k.trim().slice(0, 40)).slice(0, 10)
  if (next.popularity === null || next.popularity === 'famous' || next.popularity === 'balanced' || next.popularity === 'offbeat') b.popularity = next.popularity
  if (next.climate === null || next.climate === 'cooler' || next.climate === 'warmer') b.climate = next.climate
  if (next.pace === null || next.pace === 'relaxed' || next.pace === 'moderate' || next.pace === 'intensive') b.pace = next.pace
  if (typeof next.foodFocus === 'boolean') b.foodFocus = next.foodFocus
  if (next.notes === null || typeof next.notes === 'string') b.notes = next.notes ? next.notes.slice(0, 200) : null
  if (next.origin === null || typeof next.origin === 'string') b.origin = next.origin?.trim() ? next.origin.trim().slice(0, 80) : (prev.origin ?? null)
  const hhmm = (x: unknown) => (typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.trim()) ? x.trim() : null)
  if (next.arriveAt !== undefined) b.arriveAt = hhmm(next.arriveAt) ?? (next.arriveAt === '' || next.arriveAt === null ? (prev.arriveAt ?? null) : null)
  if (next.leaveAt !== undefined) b.leaveAt = hhmm(next.leaveAt) ?? (next.leaveAt === '' || next.leaveAt === null ? (prev.leaveAt ?? null) : null)
  if (next.edgeDays === 'half' || next.edgeDays === 'full') b.edgeDays = next.edgeDays
  else b.edgeDays = prev.edgeDays ?? null
  if (Array.isArray(next.avoidPlaces))
    b.avoidPlaces = [...new Set(next.avoidPlaces.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 80)))].slice(0, 30)
  else b.avoidPlaces = prev.avoidPlaces ?? []
  // Derive the end date from the length when needed.
  if (b.startDate && b.days && (!b.endDate || b.endDate < b.startDate)) b.endDate = addDays(b.startDate, b.days - 1)
  if (b.startDate && b.endDate && b.endDate >= b.startDate) b.days = datesBetween(b.startDate, b.endDate).length
  // Days per city that add up to more than the trip ("Tokyo 7, Seoul 3" in a 7-day trip) lengthen it.
  const perCity = b.cities.length && b.cities.every((c) => c.days) ? b.cities.reduce((n, c) => n + (c.days ?? 0), 0) : 0
  if (perCity && perCity <= MAX_PLAN_DAYS && (!b.days || perCity > b.days)) {
    b.days = perCity
    if (b.startDate) b.endDate = addDays(b.startDate, perCity - 1)
  }
  return b
}

// ---------- storage ----------

function toConversation(r: Row): Conversation {
  return { id: r.id, title: r.title, state: JSON.parse(r.state) as ConversationState, messages: JSON.parse(r.messages) as ChatMessage[], createdAt: r.created_at, updatedAt: r.updated_at }
}

export function listConversations(ctx: AppContext, userId: string) {
  const rows = ctx.db
    .prepare('SELECT id, title, created_at, updated_at FROM assistant_conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30')
    .all(userId) as Array<Pick<Row, 'id' | 'title' | 'created_at' | 'updated_at'>>
  return rows.map((r) => ({ id: r.id, title: r.title, createdAt: r.created_at, updatedAt: r.updated_at }))
}

/** Conversations are personal: someone else's id is "not found". */
export function requireConversationOwner(ctx: AppContext, id: string, userId: string) {
  const r = ctx.db.prepare('SELECT user_id FROM assistant_conversations WHERE id = ?').get(id) as { user_id: string | null } | undefined
  if (!r || r.user_id !== userId) throw new AppError(404, 'conversation_not_found', 'Conversation not found')
}

function ownerOf(ctx: AppContext, id: string): string | undefined {
  const r = ctx.db.prepare('SELECT user_id FROM assistant_conversations WHERE id = ?').get(id) as { user_id: string | null } | undefined
  return r?.user_id ?? undefined
}

export function getConversation(ctx: AppContext, id: string): Conversation {
  const r = ctx.db.prepare('SELECT * FROM assistant_conversations WHERE id = ?').get(id) as Row | undefined
  if (!r) throw new AppError(404, 'conversation_not_found', 'Conversation not found')
  return toConversation({ ...r })
}

function saveConversation(ctx: AppContext, c: Conversation) {
  ctx.db
    .prepare(
      `INSERT INTO assistant_conversations (id, title, state, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, state = excluded.state, messages = excluded.messages, updated_at = excluded.updated_at`,
    )
    .run(c.id, c.title, JSON.stringify(c.state), JSON.stringify(c.messages), c.createdAt, c.updatedAt)
}

export function createConversation(ctx: AppContext, lang: Lang, userId?: string): Conversation {
  const t = now()
  const c: Conversation = {
    id: randomUUID(),
    title: lang === 'zh' ? '新对话' : 'New conversation',
    state: { brief: emptyBrief(), planId: null, suggestions: [] },
    messages: [{ id: randomUUID(), role: 'assistant', text: GREETING[lang], createdAt: t }],
    createdAt: t,
    updatedAt: t,
  }
  saveConversation(ctx, c)
  if (userId) ctx.db.prepare('UPDATE assistant_conversations SET user_id = ? WHERE id = ?').run(userId, c.id)
  return c
}

export function deleteConversation(ctx: AppContext, id: string) {
  getConversation(ctx, id)
  ctx.db.prepare('DELETE FROM assistant_conversations WHERE id = ?').run(id)
}

// ---------- helpers ----------

function planContext(view: PlanView | null, lang: Lang): string {
  if (!view) return 'none'
  const name = (id: string) => {
    const p = view.places[id]
    return p ? ((lang === 'zh' ? (p.name.zh ?? p.name.en) : (p.name.en ?? p.name.zh)) ?? id) : id
  }
  return view.plan.days
    .map((d, i) => `Day ${i + 1} ${d.date}${d.segment !== undefined ? ` (${view.input.segments?.[d.segment]?.destination.name ?? ''})` : ''}: ${d.items.filter((x) => x.kind === 'visit').map((x) => name((x as { candidateId: string }).candidateId)).join(', ') || '-'}`)
    .join('\n')
}

function placeName(c: Candidate, lang: Lang) {
  return (lang === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.id
}

function daylightOf(sun: PlanView['plan']['days'][number]['sun']): PlanCardDay['daylight'] {
  if (!sun) return null
  if (typeof sun === 'string') return sun
  const [rh, rm] = sun.rise.split(':').map(Number)
  const [sh, sm] = sun.set.split(':').map(Number)
  const hours = Math.round(((sh! * 60 + sm!) - (rh! * 60 + rm!)) / 6) / 10
  return hours < 10 ? { hours } : null
}

export function planCard(view: PlanView, lang: Lang): Card {
  const segs = view.input.segments
  const nm = (id: string | null) => (id && view.places[id] ? placeName(view.places[id], lang) : null)
  const days: PlanCardDay[] = view.plan.days.map((d) => ({
    date: d.date,
    city: d.segment !== undefined && segs ? segs[d.segment].destination.name : null,
    places: d.items.filter((i) => i.kind === 'visit').map((i) => nm((i as { candidateId: string }).candidateId) ?? ''),
    meals: d.items.filter((i) => i.kind === 'meal').map((i) => nm((i as { suggestionId: string | null }).suggestionId)).filter((x): x is string => Boolean(x)),
    rainy: d.rainy,
    transfer: d.transfer ? { from: d.transfer.fromName, to: d.transfer.toName, mode: d.transfer.mode, minutes: d.transfer.minutes, km: d.transfer.km } : null,
    daylight: daylightOf(d.sun),
  }))
  return { type: 'plan', planId: view.id, title: T[lang].planTitle(view.input.destination.name, days.length), days, warnings: [...view.plan.warnings] }
}

function toSuggestion(c: { name: string; nameEn?: string | null; displayName: string; countryCode: string | null; latlng: [number, number]; radiusKm: number; osmUrl: string | null; wikidataId: string | null }, population: number | null): CitySuggestion {
  return { ...c, population, climate: null, reason: null }
}

const radiusForPopulation = (p: number | null) => (p === null ? 8 : p > 3_000_000 ? 12 : p > 500_000 ? 8 : 5)

async function resolveCity(ctx: AppContext, name: string, countryCode: string | null, lang: Lang, known: CitySuggestion[]): Promise<CitySuggestion | null> {
  const norm = (x: string) => x.toLowerCase().replace(/[\s\-'’.]/g, '')
  const hit = known.find((k) => (!countryCode || k.countryCode === countryCode) && (norm(k.name) === norm(name) || norm(k.nameEn ?? '') === norm(name) || norm(k.displayName).startsWith(norm(name))))
  if (hit) return hit
  const results = (await searchCities(ctx.fetcher, name, lang, countryCode ? { country: countryCode } : {})).filter((x) => !countryCode || x.countryCode === countryCode)
  // Prefer the city itself over a prefecture / state / province of the same name (Nagano, Penang…).
  const cityLike = new Set(['city', 'town', 'village', 'municipality', 'suburb', 'borough', 'quarter'])
  const r = results.find((x) => cityLike.has(x.placeType)) ?? results[0] ?? null
  if (!r) return null
  // Plan around the city centre Wikidata records when the map's point for the area is well away from it.
  if (r.wikidataId) {
    try {
      const centre = await itemCoordinate(ctx.fetcher, r.wikidataId)
      const d = centre ? haversineKm(centre, r.latlng) : 0
      if (centre && d > 2 && d < 40) return toSuggestion({ ...r, latlng: centre }, null)
    } catch {
      // keep the map's point
    }
  }
  return toSuggestion(r, null)
}

// ---------- actions ----------

async function suggestCities(ctx: AppContext, state: ConversationState, consider: string[], lang: Lang, history: LlmMessage[]): Promise<{ text: string; card: Card | null }> {
  const b = state.brief
  if (!b.countryCode) return { text: T[lang].needPlace, card: null }
  const country = getCountry(b.countryCode)!
  const pool: CitySuggestion[] = []
  const seen = new Set<string>()
  const add = (s: CitySuggestion | null) => {
    if (!s) return
    const key = s.wikidataId ?? s.name.toLowerCase()
    if (seen.has(key) || pool.length >= 8) return
    seen.add(key)
    pool.push(s)
  }
  for (const name of consider.slice(0, 5)) {
    try {
      add(await resolveCity(ctx, name, b.countryCode, lang, []))
    } catch {
      // skip names the map data does not know
    }
  }
  try {
    const popular = await getPopularCities(ctx.fetcher, b.countryCode, 12)
    for (const c of popular.cities) {
      const name = (lang === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.wikidataId
      add({
        name,
        nameEn: c.name.en,
        displayName: `${name}, ${lang === 'zh' ? country.name.zh : country.name.en}`,
        countryCode: b.countryCode,
        latlng: c.latlng,
        radiusKm: radiusForPopulation(c.population),
        osmUrl: null,
        wikidataId: c.wikidataId,
        population: c.population,
        climate: null,
        reason: null,
      })
    }
  } catch {
    // popular cities are optional when the assistant named some
  }
  if (pool.length === 0) return { text: T[lang].noCities, card: null }
  if (b.startDate && b.endDate) {
    for (const c of pool) {
      try {
        c.climate = await pastClimate(ctx.fetcher, c.latlng, b.startDate, b.endDate)
      } catch {
        c.climate = null
      }
    }
    if (b.climate) {
      const dir = b.climate === 'cooler' ? 1 : -1
      pool.sort((x, y) => ((x.climate?.avgMaxC ?? 99 * dir) - (y.climate?.avgMaxC ?? 99 * dir)) * dir)
    }
  }
  const facts = pool
    .map((c) => `${c.name}: population ${c.population ?? 'unknown'}${c.climate ? `; same dates ${c.climate.years.join('/')}: avg high ${c.climate.avgMaxC}°C, low ${c.climate.avgMinC}°C, wet days ${Math.round(c.climate.wetDayShare * 100)}%` : ''}`)
    .join('\n')
  const out = await completeJson<{ picks?: Array<{ name?: string; reason?: string }>; reply?: string }>(
    ctx.fetcher,
    ctx.env,
    [
      { role: 'system', content: recommendPrompt(lang) },
      ...history.slice(-2),
      { role: 'user', content: `Traveller brief: ${JSON.stringify(b)}\nCities:\n${facts}` },
    ],
    700,
    recommendSchema,
  )
  const ordered: CitySuggestion[] = []
  for (const p of out.picks ?? []) {
    const c = pool.find((x) => x.name === p.name)
    if (c && !ordered.includes(c)) {
      c.reason = typeof p.reason === 'string' ? p.reason.slice(0, 200) : null
      ordered.push(c)
    }
  }
  for (const c of pool) if (!ordered.includes(c)) ordered.push(c)
  state.suggestions = ordered
  return {
    text: (out.reply ?? '').slice(0, 1200),
    card: { type: 'cities', cities: ordered, dates: b.startDate && b.endDate ? { start: b.startDate, end: b.endDate } : null },
  }
}

function cityCount(days: number) {
  return days <= 3 ? 1 : days <= 6 ? 2 : days <= 10 ? 3 : 4
}

/**
 * The cities to plan: the brief's list, unless the model's pick for this turn keeps every one of them
 * (then its order and lengths win). Lengths and countries missing from the pick come from the brief.
 */
export function pickStops(brief: CityStop[], chosen: CityStop[]): CityStop[] {
  const key = (s: CityStop) => s.name.toLowerCase()
  if (!chosen.length) return brief
  if (!brief.every((s) => chosen.some((c) => key(c) === key(s)))) return brief
  return chosen.map((c) => {
    const known = brief.find((s) => key(s) === key(c))
    return { name: c.name, countryCode: c.countryCode ?? known?.countryCode ?? null, days: c.days ?? known?.days ?? null }
  })
}

/**
 * Days for each city: the lengths asked for, the rest shared out evenly among the others; when the
 * asked-for lengths do not fit the trip, the cities without one get a day each and the asked ones shrink
 * from the end, so every city keeps at least one day.
 */
export function splitDays(total: number, wanted: Array<number | null>): number[] {
  const n = wanted.length
  const out = wanted.map((w) => (w && w > 0 ? w : 0))
  const free = out.map((w, i) => (w === 0 ? i : -1)).filter((i) => i >= 0)
  let left = total - out.reduce((a, b) => a + b, 0)
  if (free.length) {
    const share = Math.max(1, Math.floor(left / free.length))
    free.forEach((i) => (out[i] = share))
    left = total - out.reduce((a, b) => a + b, 0)
    for (let k = 0; left > 0; k = (k + 1) % free.length, left--) out[free[k]]++
  } else if (left > 0) out[n - 1] += left
  // Too long: take days back from the end, never below one a city.
  for (let i = n - 1; out.reduce((a, b) => a + b, 0) > total && i >= 0; ) {
    if (out[i] > 1) out[i]--
    else i--
  }
  return out
}

async function buildPlan(ctx: AppContext, state: ConversationState, chosen: NonNullable<Understanding['chosen_cities']>, lang: Lang, history: LlmMessage[], userId?: string): Promise<{ text: string; card: Card | null }> {
  const b = state.brief
  if (!b.countryCode && b.cities.length === 0 && chosen.length === 0) return { text: T[lang].needPlace, card: null }
  if (!b.startDate || !b.endDate) return { text: T[lang].needDates, card: null }
  const dates = datesBetween(b.startDate, b.endDate)

  // Which cities: the ones named, else the current suggestions, else fresh suggestions. A city the
  // traveller asked for is never dropped quietly: the model's pick is used only when it keeps them all.
  const stops = pickStops(b.cities, toStops(chosen))
  let cities: CitySuggestion[] = []
  for (const st of stops) {
    // A city without its own country is looked for in the trip's country first, then anywhere.
    const c =
      (await resolveCity(ctx, st.name, st.countryCode ?? b.countryCode, lang, state.suggestions)) ??
      (st.countryCode ? null : await resolveCity(ctx, st.name, null, lang, state.suggestions))
    if (!c) return { text: T[lang].cityNotFound(st.name), card: null }
    cities.push(c)
  }
  if (stops.length) b.cities = stops
  if (cities.length === 0) {
    if (state.suggestions.length === 0) await suggestCities(ctx, state, [], lang, history)
    cities = state.suggestions.slice(0, cityCount(dates.length))
  }
  if (cities.length === 0) return { text: T[lang].noCities, card: null }
  if (cities.length > dates.length) return { text: T[lang].tooManyCities(cities.length, dates.length), card: null }
  cities = cities.slice(0, MAX_PLAN_CITIES)
  // A Chinese trip names every city in Chinese when Wikidata has a Chinese name ("赫尔辛基", not "Helsinki").
  if (lang === 'zh' && cities.some((c) => !CJK.test(c.name) && c.wikidataId)) {
    try {
      const names = await itemNames(ctx.fetcher, cities.filter((c) => !CJK.test(c.name) && c.wikidataId).map((c) => c.wikidataId!))
      cities = cities.map((c) => {
        const zh = c.wikidataId ? names.get(c.wikidataId)?.zh : null
        return zh && !CJK.test(c.name) ? { ...c, nameEn: c.nameEn ?? c.name, name: zh, displayName: c.displayName.replace(c.name, zh) } : c
      })
    } catch {
      // keep the names as found
    }
    // Still no Chinese name (the map's item is e.g. "Oslo Municipality"): the same name looked up as a city.
    for (const [i, c] of cities.entries()) {
      if (CJK.test(c.name)) continue
      try {
        const zh = await placeNameIn(ctx.fetcher, c.name, 'zh', c.countryCode)
        if (zh && CJK.test(zh)) cities[i] = { ...c, nameEn: c.nameEn ?? c.name, name: zh, displayName: c.displayName.replace(c.name, zh) }
      } catch {
        // keep it
      }
    }
  }

  // Split the days across the cities, in order: what the traveller asked for each, the rest shared out.
  const lengths = splitDays(dates.length, cities.map((_, i) => (stops.length === cities.length ? stops[i].days : null)))
  let cursor = 0
  const segments = cities.map((c, i) => {
    const n = lengths[i]
    const seg = {
      destination: { name: c.name, nameEn: c.nameEn ?? null, displayName: c.displayName, countryCode: c.countryCode, latlng: c.latlng, radiusKm: c.radiusKm, osmUrl: c.osmUrl, wikidataId: c.wikidataId },
      startDate: dates[cursor],
      endDate: dates[cursor + n - 1],
    }
    cursor += n
    return seg
  })
  const country = b.countryCode ? getCountry(b.countryCode) : undefined
  const first = segments[0].destination
  const countries = [...new Set(segments.map((s) => s.destination.countryCode).filter((x): x is string => Boolean(x)))].map((code) => getCountry(code)).filter((x): x is NonNullable<typeof x> => Boolean(x))
  const countryLabel = countries.length > 1 ? countries.map((x) => (lang === 'zh' ? x.name.zh : x.name.en)).join(lang === 'zh' ? '、' : ', ') : country ? (lang === 'zh' ? country.name.zh : country.name.en) : null
  const input: PlanInput = {
    destination:
      segments.length === 1
        ? first
        : { ...first, name: joinNames(segments.map((s) => s.destination), lang), displayName: countryLabel ?? first.displayName, wikidataId: null, osmUrl: null },
    startDate: b.startDate,
    endDate: b.endDate,
    travellers: b.travellers ?? 2,
    budget: totalBudget({ ...b, travellers: b.travellers ?? 2 }),
    currency: b.currency ?? country?.currencies[0]?.code ?? 'MYR',
    preferences: [...new Set([...b.interests, ...(b.foodFocus ? (['food'] as Category[]) : [])])],
    keywords: b.keywords,
    pace: b.pace ?? 'moderate',
    avoid: b.avoid,
    popularity: b.popularity ?? undefined,
    segments: segments.length > 1 ? segments : undefined,
    origin: b.origin,
    arriveAt: b.arriveAt,
    leaveAt: b.leaveAt,
    edgeDays: b.edgeDays ?? 'half',
    avoidPlaces: b.avoidPlaces,
    via: 'assistant',
  }

  const wishes = [b.notes, b.keywords.join(', '), b.popularity, b.foodFocus ? 'food' : null].filter(Boolean).join('; ')
  const view = await createPlan(ctx.db, ctx.fetcher, input, {
    userId,
    selectBoost: wishes
      ? async (seg, candidates) => {
          const top = candidates
            .filter((c) => !c.mealOnly)
            .sort((x, y) => scoreCandidate(y, seg) - scoreCandidate(x, seg))
            .slice(0, 25)
          const list = top.map((c) => `${c.id} | ${placeName(c, lang)} | ${c.categories.join('/') || 'sight'} | ${c.sitelinks}`).join('\n')
          const max = Math.max(1, datesBetween(seg.startDate, seg.endDate).length)
          const out = await completeJson<{ ids?: unknown[] }>(
            ctx.fetcher,
            ctx.env,
            [
              { role: 'system', content: boostPrompt() },
              { role: 'user', content: `Wishes: ${wishes}. Pick at most ${max}.\n${list}` },
            ],
            200,
            boostSchema,
          )
          const valid = new Set(top.map((c) => c.id))
          return (out.ids ?? []).filter((x): x is string => typeof x === 'string' && valid.has(x)).slice(0, max)
        }
      : undefined,
  })
  state.planId = view.id
  const card = planCard(view, lang)
  const compact = (card as Extract<Card, { type: 'plan' }>).days
    .map((d, i) => {
      const tr = d.transfer
        ? ` [travel day: ${d.transfer.from} → ${d.transfer.to}, ${d.transfer.mode === 'flight' ? `about ${d.transfer.km} km, flight or ferry` : `about ${Math.round(d.transfer.minutes / 6) / 10} h by car, ${d.transfer.km} km`}]`
        : ''
      const light = d.daylight === 'polar_night' ? ' (polar night)' : d.daylight && typeof d.daylight === 'object' ? ` (only ${d.daylight.hours} h of daylight)` : ''
      return `Day ${i + 1} ${d.date}${d.city ? ` ${d.city}` : ''}${tr}${light}${d.rainy ? ' (rain forecast)' : ''}: ${d.places.join(', ') || '-'}${d.meals.length ? `; meals near: ${d.meals.join(', ')}` : ''}`
    })
    .join('\n')
  // No prices are known, so the plan cannot be checked against a budget: the reply must say so.
  const budgetNote = view.input.budget
    ? [
        `budget: ${view.input.budget} ${view.input.currency} for all ${view.input.travellers} travellers${b.budgetBasis === 'per_person' ? ` (${b.budget} each)` : ''} — use exactly these figures; no price data exists, so the plan was not checked against it — say this in one short sentence`,
      ]
    : []
  // How the plan is shaped around travel, so the reply can say why some days are short.
  const shape = [
    flightShape(view.input),
    view.plan.days.some((d) => d.transfer?.mode === 'flight') ? 'the day of the flight between cities is a travel day with only one or two places near the hotel' : null,
    view.plan.days.some((d) => d.free) ? 'some afternoons are left free on purpose' : null,
    view.plan.days.some((d) => d.hot) ? 'hot weather: outdoor places kept to mornings and evenings' : null,
  ].filter(Boolean)
  const msgs: LlmMessage[] = [
    { role: 'system', content: summaryPrompt(lang) },
    { role: 'user', content: `Wishes: ${JSON.stringify(b)}\nPlan:\n${compact}\nHow the days are shaped: ${shape.join('; ') || 'normal'}\nCaveats: ${[...view.plan.warnings, ...budgetNote, 'opening hours not verified', 'visit lengths are estimates'].join('; ')}` },
  ]
  // The plan is already built and saved: a busy AI service must not lose it, so the summary falls back to plain text.
  const summarise = async () => {
    try {
      return (await completeJson<{ reply?: string }>(ctx.fetcher, ctx.env, msgs, 500, summarySchema)).reply ?? ''
    } catch {
      return ''
    }
  }
  let reply = await summarise()
  if (reply && !inLanguage(reply, lang)) {
    // Small models sometimes answer in the language of the data: ask once more, then use a plain summary.
    msgs.push({ role: 'system', content: `Your reply was not in ${replyLanguage(lang)}. Write it again, only in ${replyLanguage(lang)}.` })
    reply = await summarise()
  }
  // The flight times are in the plan: the reply must not ask for them again.
  const known = !!view.input.arriveAt && !!view.input.leaveAt
  if (known && reply && asksForFlightTimes(reply)) {
    msgs.push({ role: 'assistant', content: JSON.stringify({ reply }) })
    msgs.push({ role: 'system', content: `The traveller already gave both flight times (landing ${view.input.arriveAt}, flight home ${view.input.leaveAt}) and the plan uses them. Write the reply again without asking for or mentioning missing flight times.` })
    reply = await summarise()
    if (asksForFlightTimes(reply)) reply = ''
  }
  if (!inLanguage(reply, lang)) {
    const card0 = card as Extract<Card, { type: 'plan' }>
    const highlights = card0.days.flatMap((d) => d.places).slice(0, 3)
    reply = T[lang].planFallback(card0.days.length, highlights)
  }
  return { text: reply.slice(0, 1500), card }
}

/** "人少一点", "避开人潮", "不要太挤", "less crowded", "avoid the crowds", "quieter places". */
export function wantsFewerCrowds(text: string): boolean {
  return /人少|人不多|人少一点|避开人(潮|群)|不要太挤|别太挤|不挤|冷门|小众|less crowded|fewer (crowds|people|tourists)|avoid(ing)? (the )?crowds|not (too )?crowded|quiet(er)? (places|spots)|off the beaten/i.test(text)
}

/** What the reply may say about flight times: only what the plan actually knows. */
function flightShape(input: { edgeDays?: string; arriveAt?: string | null; leaveAt?: string | null; tripStart?: boolean; tripEnd?: boolean }): string | null {
  if (input.edgeDays === 'full') return null
  const a = input.arriveAt
  const l = input.leaveAt
  if (a && l) return `flight times known and used: day 1 starts after landing at ${a} (plus getting into the city), the last day ends in time for the ${l} flight home — do NOT ask for flight times`
  if (a) return `landing time known (${a}) and used for day 1; the flight home time is unknown, so the last day is planned as leaving around noon — invite them to share the flight home time`
  if (l) return `flight home time known (${l}) and used for the last day; the landing time is unknown, so day 1 is planned as arriving around noon — invite them to share the landing time`
  return 'flight times unknown: first day planned as arriving around noon (afternoon only), last day as leaving around noon — ask them to share flight times to adjust'
}

/** "您可以随时补充航班时间" / "share your flight times": asking for flight times. */
export function asksForFlightTimes(text: string): boolean {
  return /(航班|起飞|落地|抵达)时间[^。！？\n]{0,12}(补充|告诉|提供|分享|发|给)|(补充|告诉|提供|分享|发|给)[^。！？\n]{0,12}(航班|起飞|落地)时间|flight (times?|details)[^.!?\n]{0,40}(share|let me know|tell|send|provide)|(share|let me know|tell|send|provide)[^.!?\n]{0,40}flight (times?|details)/i.test(text)
}

const CJK = /[\u3400-\u9fff]/
/** Chinese replies must contain Chinese; English ones must not be mostly Chinese. */
function inLanguage(text: string, lang: Lang): boolean {
  if (!text.trim()) return false
  const cjk = (text.match(/[\u3400-\u9fff]/g) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  return lang === 'zh' ? cjk >= 10 || cjk > latin : cjk < latin
}

/** The conversation's language follows what the traveller writes (Chinese text → Chinese), else the interface. */
export function conversationLang(text: string, ui: Lang): Lang {
  if (CJK.test(text)) return 'zh'
  if ((text.match(/[A-Za-z]/g) ?? []).length >= 6) return 'en'
  return ui
}

async function modifyPlan(ctx: AppContext, state: ConversationState, u: Understanding, lang: Lang, history: LlmMessage[], userId?: string): Promise<{ text: string; card: Card | null }> {
  const m = u.modify
  if (!state.planId || !m || !m.op || m.op === 'replan') {
    const lead = !state.planId && m?.op && m.op !== 'replan' ? `${T[lang].noPlanYet}\n\n` : ''
    const r = await buildPlan(ctx, state, u.chosen_cities ?? [], lang, history, userId)
    return { text: lead + r.text, card: r.card }
  }
  let view = getPlan(ctx.db, state.planId)
  const nm = (id: string) => (view.places[id] ? placeName(view.places[id], lang) : id)
  if (m.op === 'regenerate_day') {
    const day = Math.min(Math.max(1, m.day ?? 1), view.plan.days.length) - 1
    view = await regenerateDay(ctx.db, ctx.fetcher, view.id, day, (Date.now() % 97) + 1, {
      ...(m.interests?.length ? { preferences: m.interests.filter(isCategory) } : {}),
      ...(m.keywords?.length ? { keywords: m.keywords.filter((k) => typeof k === 'string').slice(0, 10) } : {}),
      ...(m.avoid?.length ? { avoid: m.avoid.filter(isCategory) } : {}),
      ...(m.popularity ? { popularity: m.popularity } : {}),
    })
    const places = view.plan.days[day].items.filter((i) => i.kind === 'visit').map((i) => nm((i as { candidateId: string }).candidateId))
    return { text: T[lang].regenerated(day + 1, places.join(' → ')), card: planCard(view, lang) }
  }
  // remove_place
  const target = (m.place ?? '').toLowerCase().trim()
  const lists = view.plan.days.map((d) => d.items.filter((i) => i.kind === 'visit').map((i) => (i as { candidateId: string }).candidateId))
  let removed: string | null = null
  lists.forEach((l, di) => {
    if (removed || (m.day && di !== m.day - 1)) return
    const idx = l.findIndex((id) => {
      const p = view.places[id]
      return target && p && [p.name.zh, p.name.en].some((n) => n && (n.toLowerCase().includes(target) || target.includes(n.toLowerCase())))
    })
    if (idx >= 0) {
      removed = nm(l[idx])
      l.splice(idx, 1)
    }
  })
  if (!removed) return { text: T[lang].placeNotFound(m.place ?? ''), card: null }
  view = await editPlan(ctx.db, ctx.fetcher, view.id, lists)
  return { text: T[lang].removed(removed), card: planCard(view, lang) }
}

// ---------- one turn ----------


/**
 * "雷克雅未克 · 赫本 · 阿克雷里" only when every city has a Chinese name; otherwise all in English
 * ("Reykjavík · Höfn · Akureyri") — never a mix of scripts.
 */
export function joinNames(ds: Array<{ name: string; nameEn?: string | null }>, lang: 'zh' | 'en'): string {
  if (lang === 'zh' && ds.every((d) => CJK.test(d.name))) return ds.map((d) => d.name).join(' · ')
  return ds.map((d) => (CJK.test(d.name) ? (d.nameEn ?? d.name) : d.name)).join(' · ')
}

export async function sendMessage(ctx: AppContext, id: string, text: string, uiLang: Lang): Promise<Conversation> {
  const conv = getConversation(ctx, id)
  // Reply in the language the traveller is writing, whatever the interface language is.
  const lang = conversationLang(text, uiLang)
  const userMsg: ChatMessage = { id: randomUUID(), role: 'user', text: text.slice(0, 2000), createdAt: now() }
  conv.messages.push(userMsg)
  if (conv.messages.filter((m) => m.role === 'user').length === 1) conv.title = text.trim().slice(0, 40)

  const history: LlmMessage[] = conv.messages
    .slice(-9, -1)
    .filter((m) => !m.error)
    .map((m) => ({ role: m.role, content: m.text.slice(0, 500) }))
  let reply: ChatMessage
  try {
    const plan = conv.state.planId ? safePlan(ctx, conv.state.planId) : null
    if (conv.state.planId && !plan) conv.state.planId = null
    const context = `Current brief: ${JSON.stringify(conv.state.brief)}\nLast city suggestions: ${conv.state.suggestions.map((s) => s.name).join(', ') || 'none'}\nCurrent plan:\n${planContext(plan, lang)}\nReply language: ${replyLanguage(lang)}`
    const u = await completeJson<Understanding>(ctx.fetcher, ctx.env, [
      { role: 'system', content: understandPrompt(new Date().toISOString().slice(0, 10)) },
      { role: 'system', content: context },
      ...history,
      { role: 'user', content: userMsg.text },
    ], 1200, understandSchema)
    conv.state.brief = mergeBrief(conv.state.brief, u.brief)
    // The model sometimes fills in today's date when the traveller never said when. Without any word
    // about dates in what they wrote, the start date stays unknown and the app asks for it.
    const userText = conv.messages.filter((m) => m.role === 'user').map((m) => m.text).join(' ')
    // "人少一点" / "avoid crowds" is a wish for quieter places even when the model leaves it out.
    if (!conv.state.brief.popularity && wantsFewerCrowds(userMsg.text)) conv.state.brief = { ...conv.state.brief, popularity: 'offbeat' }
    const guessedDates = Boolean(conv.state.brief.startDate) && !mentionsDate(userText)
    if (guessedDates) conv.state.brief = { ...conv.state.brief, startDate: null, endDate: null }
    const rawLead = typeof u.reply === 'string' ? u.reply.trim().slice(0, 800) : ''
    // A lead-in in the wrong language is dropped (the action's own text, in the right language, follows).
    let lead = rawLead && (inLanguage(rawLead, lang) || u.action === 'ask' || u.action === 'answer') ? rawLead : ''
    if (guessedDates && u.action === 'plan') {
      u.action = 'ask'
      lead = T[lang].needDates
    }
    // Before the first plan, ask once where they fly from, their flight times and the pace — never twice,
    // and never blocking: "先排" plans with half first / last days.
    const b0 = conv.state.brief
    if (u.action === 'plan' && !conv.state.planId && !conv.state.askedLogistics && !b0.origin && !b0.arriveAt && !b0.leaveAt && !b0.edgeDays && !b0.pace) {
      u.action = 'ask'
      lead = T[lang].askLogistics
    }
    if (u.action === 'ask' && lead === T[lang].askLogistics) conv.state.askedLogistics = true
    let result: { text: string; card: Card | null } = { text: '', card: null }
    if (u.action === 'suggest_cities') result = await suggestCities(ctx, conv.state, u.consider_cities ?? [], lang, history)
    else if (u.action === 'plan') result = await buildPlan(ctx, conv.state, u.chosen_cities ?? [], lang, history, ownerOf(ctx, conv.id))
    else if (u.action === 'modify') result = await modifyPlan(ctx, conv.state, u, lang, history, ownerOf(ctx, conv.id))
    // Planning and changes speak for themselves: the model's lead-in was written before the app tried, so it
    // could promise a plan that then failed ("正在为您生成…" above "没有找到…"). Only the app's own text is shown.
    const body = (u.action === 'plan' || u.action === 'modify' ? [result.text || lead] : [lead, result.text]).filter(Boolean).join('\n\n')
    reply = body
      ? { id: randomUUID(), role: 'assistant', text: body, createdAt: now(), cards: result.card ? [result.card] : undefined }
      : { id: randomUUID(), role: 'assistant', text: T[lang].failed, createdAt: now(), error: true, detail: `Unexpected model output: ${JSON.stringify(u).slice(0, 300)}` }
  } catch (e) {
    const rate = e instanceof ProviderError && (e.code === 'provider_rate_limited' || e.code === 'provider_quota_exceeded')
    const missing = (e instanceof AppError && e.code === 'assistant_not_configured') || (e instanceof ProviderError && e.code === 'provider_missing_key')
    if (!rate && !missing) console.error('[assistant]', e)
    reply = {
      id: randomUUID(),
      role: 'assistant',
      text: missing ? T[lang].missingKey : rate ? T[lang].rateLimited : T[lang].failed,
      createdAt: now(),
      error: true,
      detail: e instanceof Error ? e.message.slice(0, 400) : String(e).slice(0, 400),
    }
  }
  conv.messages.push(reply)
  conv.updatedAt = now()
  saveConversation(ctx, conv)
  return conv
}

/** Whether the traveller said anything about when (a date, a month, "next week", a holiday …). */
export function mentionsDate(text: string): boolean {
  return /\d{1,2}\s*(月|号|日)|\d{4}[-/年]\d{1,2}|\b\d{1,2}[/.]\d{1,2}\b|[一二三四五六七八九十]{1,2}月|今天|明天|后天|大后天|下周|下星期|下个?月|这周|本周|这个?月|周末|星期|礼拜|过年|春节|新年|元旦|圣诞|开斋|国庆|假期|寒假|暑假|今年|明年|\b(today|tomorrow|tonight|weekend|next|this (week|month)|christmas|new year|holiday|vacation|summer|winter|spring|autumn|fall)\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b|\b\d{1,2}(st|nd|rd|th)\b/i.test(text)
}

function safePlan(ctx: AppContext, id: string): PlanView | null {
  try {
    return getPlan(ctx.db, id)
  } catch {
    return null
  }
}
