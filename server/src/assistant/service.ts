import { randomUUID } from 'node:crypto'
import type { AppContext } from '../context.js'
import { getCountry } from '../data/countries.js'
import { AppError, ProviderError } from '../lib/errors.js'
import { pastClimate } from '../planner/climate.js'
import { datesBetween, scoreCandidate } from '../planner/ruleEngine.js'
import { createPlan, editPlan, getPlan, regenerateDay } from '../planner/service.js'
import type { PlanView } from '../planner/service.js'
import { CATEGORIES } from '../planner/types.js'
import type { Candidate, Category, PlanInput } from '../planner/types.js'
import { getPopularCities } from '../services/countryMedia.js'
import { searchCities } from '../services/geocode.js'
import { completeJson } from './llm.js'
import type { LlmMessage } from './llm.js'
import { boostPrompt, boostSchema, recommendPrompt, recommendSchema, replyLanguage, summaryPrompt, summarySchema, understandPrompt, understandSchema } from './prompts.js'
import { emptyBrief } from './types.js'
import type { Brief, Card, ChatMessage, CitySuggestion, Conversation, ConversationState, PlanCardDay, Understanding } from './types.js'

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
    planTitle: (dest: string, n: number) => `${dest} · ${n} 天行程`,
    planFallback: (n: number, hi: string[]) => `${n} 天的行程排好了${hi.length ? `，重点包括${hi.join('、')}` : ''}。完整安排见下面的卡片；开放时间未核实，出发前请确认。`,
    regenerated: (d: number, places: string) => `已重新安排第 ${d} 天：${places || '（附近没有合适的地点）'}`,
    removed: (n: string) => `已从行程中去掉「${n}」，时间已重新排好。`,
    placeNotFound: (n: string) => `行程里没有找到「${n}」。`,
    noPlanYet: '还没有行程可以修改，我先帮你排一个。',
    needDates: '还需要知道出发日期和玩几天，才能排行程。',
    needPlace: '想去哪个国家或城市呢？',
    missingKey: 'AI 助手还没有配置：请在 server/.env 里加上 GEMINI_API_KEY（或 GROQ_API_KEY），然后重启后端。',
  },
  en: {
    rateLimited: 'The AI service is busy right now (the free models are in high demand). Please wait a minute or two and send again.',
    failed: 'Sorry, that did not work. Please try again.',
    noCities: 'No city data is available for this country right now — just tell me the city you want.',
    cityNotFound: (n: string) => `I could not find “${n}” in the map data. Could you try another spelling?`,
    planTitle: (dest: string, n: number) => `${dest} · ${n}-day itinerary`,
    planFallback: (n: number, hi: string[]) => `Your ${n}-day plan is ready${hi.length ? `, with ${hi.join(', ')}` : ''}. The full schedule is in the card below; opening hours are not verified.`,
    regenerated: (d: number, places: string) => `Day ${d} re-planned: ${places || '(no suitable places nearby)'}`,
    removed: (n: string) => `Removed “${n}” and re-timed the day.`,
    placeNotFound: (n: string) => `“${n}” is not in the plan.`,
    noPlanYet: 'There is no plan to change yet — let me make one first.',
    needDates: 'I still need the start date and the number of days.',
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

/** Merge the model's brief into the stored one, keeping only valid values. */
export function mergeBrief(prev: Brief, next: Partial<Brief> | undefined): Brief {
  if (!next) return prev
  const b: Brief = { ...prev }
  const code = typeof next.countryCode === 'string' ? next.countryCode.toUpperCase() : next.countryCode
  if (code === null || (typeof code === 'string' && getCountry(code))) b.countryCode = code ?? prev.countryCode
  if (Array.isArray(next.cities)) b.cities = next.cities.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).slice(0, 6)
  if (next.startDate !== undefined) b.startDate = isoDate(next.startDate) ?? (next.startDate === null ? null : prev.startDate)
  if (next.endDate !== undefined) b.endDate = isoDate(next.endDate) ?? (next.endDate === null ? null : prev.endDate)
  if (typeof next.days === 'number' && next.days >= 1 && next.days <= 30) b.days = Math.round(next.days)
  if (typeof next.travellers === 'number' && next.travellers >= 1 && next.travellers <= 100) b.travellers = Math.round(next.travellers)
  if (typeof next.budget === 'number' && next.budget > 0) b.budget = next.budget
  if (typeof next.currency === 'string' && /^[A-Z]{3}$/.test(next.currency)) b.currency = next.currency
  if (Array.isArray(next.interests)) b.interests = [...new Set(next.interests.filter(isCategory))]
  if (Array.isArray(next.avoid)) b.avoid = [...new Set(next.avoid.filter(isCategory))]
  if (Array.isArray(next.keywords)) b.keywords = next.keywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).map((k) => k.trim().slice(0, 40)).slice(0, 10)
  if (next.popularity === null || next.popularity === 'famous' || next.popularity === 'balanced' || next.popularity === 'offbeat') b.popularity = next.popularity
  if (next.climate === null || next.climate === 'cooler' || next.climate === 'warmer') b.climate = next.climate
  if (next.pace === null || next.pace === 'relaxed' || next.pace === 'moderate' || next.pace === 'intensive') b.pace = next.pace
  if (typeof next.foodFocus === 'boolean') b.foodFocus = next.foodFocus
  if (next.notes === null || typeof next.notes === 'string') b.notes = next.notes ? next.notes.slice(0, 200) : null
  // Derive the end date from the length when needed.
  if (b.startDate && b.days && (!b.endDate || b.endDate < b.startDate)) b.endDate = addDays(b.startDate, b.days - 1)
  if (b.startDate && b.endDate && b.endDate >= b.startDate) b.days = datesBetween(b.startDate, b.endDate).length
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
  const hit = known.find((k) => norm(k.name) === norm(name) || norm(k.displayName).startsWith(norm(name)))
  if (hit) return hit
  const results = (await searchCities(ctx.fetcher, name, lang)).filter((x) => !countryCode || x.countryCode === countryCode)
  // Prefer the city itself over a prefecture / state / province of the same name (Nagano, Penang…).
  const cityLike = new Set(['city', 'town', 'village', 'municipality', 'suburb', 'borough', 'quarter'])
  const r = results.find((x) => cityLike.has(x.placeType)) ?? results[0] ?? null
  return r ? toSuggestion(r, null) : null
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

async function buildPlan(ctx: AppContext, state: ConversationState, chosen: string[], lang: Lang, history: LlmMessage[], userId?: string): Promise<{ text: string; card: Card | null }> {
  const b = state.brief
  if (!b.countryCode && b.cities.length === 0 && chosen.length === 0) return { text: T[lang].needPlace, card: null }
  if (!b.startDate || !b.endDate) return { text: T[lang].needDates, card: null }
  const dates = datesBetween(b.startDate, b.endDate)

  // Which cities: the ones named, else the current suggestions, else fresh suggestions.
  const names = chosen.length ? chosen : b.cities
  let cities: CitySuggestion[] = []
  for (const n of names) {
    const c = await resolveCity(ctx, n, b.countryCode, lang, state.suggestions)
    if (!c) return { text: T[lang].cityNotFound(n), card: null }
    cities.push(c)
  }
  if (cities.length === 0) {
    if (state.suggestions.length === 0) await suggestCities(ctx, state, [], lang, history)
    cities = state.suggestions.slice(0, cityCount(dates.length))
  }
  if (cities.length === 0) return { text: T[lang].noCities, card: null }
  cities = cities.slice(0, Math.min(dates.length, 6))

  // Split the days across the cities, in order.
  const per = Math.floor(dates.length / cities.length)
  let extra = dates.length % cities.length
  let cursor = 0
  const segments = cities.map((c) => {
    const n = per + (extra-- > 0 ? 1 : 0)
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
  const input: PlanInput = {
    destination:
      segments.length === 1
        ? first
        : { ...first, name: joinNames(segments.map((s) => s.destination), lang), displayName: country ? (lang === 'zh' ? country.name.zh : country.name.en) : first.displayName, wikidataId: null, osmUrl: null },
    startDate: b.startDate,
    endDate: b.endDate,
    travellers: b.travellers ?? 2,
    budget: b.budget,
    currency: b.currency ?? country?.currencies[0]?.code ?? 'MYR',
    preferences: [...new Set([...b.interests, ...(b.foodFocus ? (['food'] as Category[]) : [])])],
    keywords: b.keywords,
    pace: b.pace ?? 'moderate',
    avoid: b.avoid,
    popularity: b.popularity ?? undefined,
    segments: segments.length > 1 ? segments : undefined,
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
  const budgetNote = view.input.budget ? [`budget ${view.input.budget} ${view.input.currency} given, but no price data exists, so the plan was not checked against it — say this in one short sentence`] : []
  const msgs: LlmMessage[] = [
    { role: 'system', content: summaryPrompt(lang) },
    { role: 'user', content: `Wishes: ${JSON.stringify(b)}\nPlan:\n${compact}\nCaveats: ${[...view.plan.warnings, ...budgetNote, 'opening hours not verified', 'visit lengths are estimates'].join('; ')}` },
  ]
  let reply = (await completeJson<{ reply?: string }>(ctx.fetcher, ctx.env, msgs, 500, summarySchema)).reply ?? ''
  if (!inLanguage(reply, lang)) {
    // Small models sometimes answer in the language of the data: ask once more, then use a plain summary.
    msgs.push({ role: 'system', content: `Your reply was not in ${replyLanguage(lang)}. Write it again, only in ${replyLanguage(lang)}.` })
    reply = (await completeJson<{ reply?: string }>(ctx.fetcher, ctx.env, msgs, 500, summarySchema)).reply ?? ''
  }
  if (!inLanguage(reply, lang)) {
    const card0 = card as Extract<Card, { type: 'plan' }>
    const highlights = card0.days.flatMap((d) => d.places).slice(0, 3)
    reply = T[lang].planFallback(card0.days.length, highlights)
  }
  return { text: reply.slice(0, 1500), card }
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
    const guessedDates = Boolean(conv.state.brief.startDate) && !mentionsDate(userText)
    if (guessedDates) conv.state.brief = { ...conv.state.brief, startDate: null, endDate: null }
    const rawLead = typeof u.reply === 'string' ? u.reply.trim().slice(0, 800) : ''
    // A lead-in in the wrong language is dropped (the action's own text, in the right language, follows).
    let lead = rawLead && (inLanguage(rawLead, lang) || u.action === 'ask' || u.action === 'answer') ? rawLead : ''
    if (guessedDates && u.action === 'plan') {
      u.action = 'ask'
      lead = T[lang].needDates
    }
    let result: { text: string; card: Card | null } = { text: '', card: null }
    if (u.action === 'suggest_cities') result = await suggestCities(ctx, conv.state, u.consider_cities ?? [], lang, history)
    else if (u.action === 'plan') result = await buildPlan(ctx, conv.state, u.chosen_cities ?? [], lang, history, ownerOf(ctx, conv.id))
    else if (u.action === 'modify') result = await modifyPlan(ctx, conv.state, u, lang, history, ownerOf(ctx, conv.id))
    // A finished plan comes with its own summary; the model's lead-in would only repeat it.
    const body = (result.card?.type === 'plan' && result.text ? [result.text] : [lead, result.text]).filter(Boolean).join('\n\n')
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
