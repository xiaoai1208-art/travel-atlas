import { randomUUID } from 'node:crypto'
import type { AppContext } from '../context.js'
import { getCountry } from '../data/countries.js'
import { AppError, ProviderError } from '../lib/errors.js'
import { pastClimate } from '../planner/climate.js'
import { datesBetween, scoreCandidate } from '../planner/ruleEngine.js'
import { createPlan, editPlan, fitIntoDay, getPlan, MAX_PLAN_CITIES, MAX_PLAN_DAYS, planCandidates, regenerateDay } from '../planner/service.js'
import { familyOf } from '../planner/categories.js'
import type { PlanView } from '../planner/service.js'
import { CATEGORIES } from '../planner/types.js'
import type { Candidate, Category, PlanInput, VisitItem } from '../planner/types.js'
import { getPopularCities } from '../services/countryMedia.js'
import { mainTownOf, searchCities, wikidataPlaces, ZH_ALIASES } from '../services/geocode.js'
import { seriousAdvisories } from '../services/advisory.js'
import { itemCoordinate, itemNames } from '../services/wikimedia.js'
import { placeNameIn } from '../services/placeName.js'
import { haversineKm } from '../planner/geo.js'
import { completeJson } from './llm.js'
import { checkTrip, freeOfAllergens, namesMeatDish, SLOT_KINDS } from './tripCheck.js'
import { isKindWish, placesForWish, wishesMissed } from '../planner/wishes.js'
import { recommendFor } from './recommend.js'
import { nextOccurrence, splitDays } from './timeCheck.js'
import { allergiesInText, mobilityInText,
  trainInText,
  noFoodsInText,
  avoidKindsInText,
  sightsInText,
  dayPlaceEditsInText,
  avoidPlacesInText, flightsInText, moneyInText, paceInText, relativeDayInText, placeWordsInText, conversationLangOf, countriesInText, dietInText, isCorrection, lessWalkingInText, ownWishes, peopleInText, routeInText, travelDaysInText } from './textRules.js'
import type { LlmMessage } from './llm.js'
import { boostPrompt, boostSchema, placeNamesSchema, recommendPrompt, recommendSchema, replyLanguage, summaryPrompt, summarySchema, understandPrompt, understandSchema } from './prompts.js'
import { emptyBrief, EXPERIENCE_KINDS } from './types.js'
import type { PlaceOption, PlacesCard, CheckCard, FollowUp, TimeNote, Experience, Brief, Card, ChatMessage, CitySuggestion, CityStop, Conversation, ConversationState, PlanCardDay, PlanChange, Understanding } from './types.js'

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
    advisory: (cc: string, level: number, url: string) => `⚠️ 美国国务院对${getCountry(cc)?.name.zh ?? cc}的旅行建议是第 ${level} 级「${level === 4 ? '不要前往' : '重新考虑前往'}」。出发前请先看官方说明，也查一下你自己国家外交部的建议：${url}`,
    allergyNote: (a: string[]) => `过敏提醒（${a.map((x) => ALLERGY_ZH[x] ?? x).join('、')}）：上面没有推荐常含这些成分的菜，但餐厅的做法没有核实。点餐时每次都要说明，最好带一张写着当地语言的过敏说明卡，并随身带好医生开的药。`,
    mobilityNote: (m: string) => `${m === 'wheelchair' ? '轮椅' : '行动不便'}：这里没有无障碍数据（坡道、电梯、无障碍厕所、路面都没有核实），所以这不是一份"无障碍行程"。已按轻松节奏、少走路来排；出发前请逐个向景点确认，也可以在 wheelmap.org 查看。`,
    tooManyPlaces: (days: number, n: number) => `${days} 天去 ${n} 个地方排不下：每个地方至少要一天，跨城市还要花路上的时间。可以多加几天，或者先选其中一两个，我再来排。`,
    whichPlace: (said: string, opts: string[]) => `「${said}」有几个有名的地方：${opts.join('、')}。你说的是哪一个？`,
    placeAs: (said: string, city: string) => `「${said}」按${city}安排（${said}是一个州 / 地区，${city}是它的首府或主要城市）。想住别的城市请告诉我。`,
    tooManyCities: (c: number, d: number) => `${c} 个城市排不进 ${d} 天，请多加几天或少去一个城市。`,
    planTitle: (dest: string, n: number) => `${dest} · ${n} 天行程`,
    wishWeak: (w: Array<{ w: string; name: string }>) => `${w.map((x) => `「${x.w}」只找到比较小的地方（${x.name}）`).join('；')}。想看有名的，可以加一座大城市。`,
    cityKeptOut: (c: string[]) => `没排进去：${c.map((x) => `「${x}」`).join('、')}——天数不够再分一座城市。多留几天或少去一座，我再排。`,
    noFoodNote: (f: string[]) => `已记下：不吃${f.map((x) => ({ beef: '牛肉', pork: '猪肉' })[x] ?? x).join('、')}。推荐菜里没有这类菜；点餐时请再说明一次（很多汤底和酱料也会用到）。`,
    nyepi: (d: string) => `⚠️ ${d} 是安宁日（Nyepi）：巴厘岛机场关闭 24 小时，所有人不能外出（酒店里也要保持安静）。这一天不能飞，也不能出门游玩，请改航班或日期。`,
    wishNoRoom: (w: Array<{ w: string; name: string }>) => `没排进去：${w.map((x) => `「${x.w}」（${x.name}）`).join('、')}——找到了，但这几天的时间排不下（离市区较远，或首末日只有半天）。多留一天、或告诉我航班时间，我再试。`,
    wishesMissed: (w: string[]) => `没排进去：${w.map((x) => `「${x}」`).join('、')}——地图数据里没找到能做这件事的地点。告诉我具体地点名，我再加进去。`,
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
    assumedDates: (start: string, days: number) => `出发日期还没定：先按 ${zhDate(start)} 出发${days ? `、玩 ${days} 天` : ''}来排`,
    assumedNoFlights: '预算先按不含国际机票算（还没确认）',
    assumedTravellers: '人数先按 2 人算',
    assumedHalfDays: '还不知道航班时间：第一天和最后一天先按半天算',
    assumedPace: '节奏先按适中',
    qYear: (said: string, assumed: string) => `你说的 ${zhDate(said)} 已经过了，我先按 ${assumed.slice(0, 4)} 年排的。是 ${assumed.slice(0, 4)} 年吗？如果这只是测试，就不用管。`,
    qDates: '你打算哪天出发、玩几天？告诉我后我按真实日期（天气、假期、营业日）再调整。',
    qWhen: '你打算哪天出发？告诉我后我按真实日期（天气、假期、营业日）再调整。',
    sorry: '抱歉，刚才答错了，按你说的重新来：',
    qFlightsInBudget: '你的预算包括国际机票吗？',
    qFlights: '从哪里出发？第一天大概几点落地、最后一天几点的回程航班？（不知道也没关系）',
    qPace: '每天想轻松一点、适中，还是排紧凑一点？',
    noPlaces: '这几个城市暂时没找到合适的地点资料，可以换个城市或说说你想做什么。',
    placesLead: '先给你每个城市值得去的地方（都是真实地点）：',
    placesLeadOne: (city: string) => `先给你${city}值得去的地方（都是真实地点）：`,
  },
  en: {
    rateLimited: 'The AI service is busy right now (the free models are in high demand). Please wait a minute or two and send again.',
    failed: 'Sorry, that did not work. Please try again.',
    noCities: 'No city data is available for this country right now — just tell me the city you want.',
    cityNotFound: (n: string) => `I could not find “${n}” in the map data. Could you try another spelling?`,
    advisory: (cc: string, level: number, url: string) => `⚠️ The U.S. Department of State's travel advisory for ${getCountry(cc)?.name.en ?? cc} is Level ${level}: ${level === 4 ? 'Do Not Travel' : 'Reconsider Travel'}. Read the official advice before going, and check your own government's too: ${url}`,
    allergyNote: (a: string[]) => `Allergy (${a.join(', ')}): no dish above usually contains it, but no restaurant's recipes were checked. Say it every time you order, carry an allergy card in the local language, and keep your prescribed medicine with you.`,
    mobilityNote: (m: string) => `${m === 'wheelchair' ? 'Wheelchair' : 'Limited mobility'}: there is no accessibility data here (ramps, lifts, accessible toilets and paths are not checked), so this is not an "accessible itinerary". Days are gentle with little walking; check each place before you go, or look it up on wheelmap.org.`,
    tooManyPlaces: (days: number, n: number) => `${n} places in ${days} ${days === 1 ? 'day' : 'days'} will not fit: each needs at least a day, plus the time to travel between them. Add days, or pick one or two of them and I will plan those.`,
    whichPlace: (said: string, opts: string[]) => `There are several well-known places called “${said}”: ${opts.join('; ')}. Which one do you mean?`,
    placeAs: (said: string, city: string) => `“${said}” is planned from ${city} (its capital or main city). Tell me if you would rather stay somewhere else.`,
    tooManyCities: (c: number, d: number) => `${c} cities do not fit into ${d} days. Add days or drop a city.`,
    planTitle: (dest: string, n: number) => `${dest} · ${n}-day itinerary`,
    wishWeak: (w: Array<{ w: string; name: string }>) => `${w.map((x) => `“${x.w}”: only smaller places were found (${x.name})`).join('; ')}. For famous ones, add a bigger city.`,
    cityKeptOut: (c: string[]) => `Not in the plan: ${c.join(', ')} — not enough days for another city. Add days or drop a city and I'll plan again.`,
    noFoodNote: (f: string[]) => `Noted: no ${f.join(' or ')}. No such dishes are suggested; say it again when ordering (stocks and sauces often use it).`,
    nyepi: (d: string) => `⚠️ ${d} is Nyepi, Bali's Day of Silence: the airport is closed for 24 hours and no one may go out (hotels stay quiet too). No flights or sightseeing that day — change the flight or the dates.`,
    wishNoRoom: (w: Array<{ w: string; name: string }>) => `Not in the plan: ${w.map((x) => `“${x.w}” (${x.name})`).join(', ')} — found, but it does not fit these days (far out of town, or only half days at the start and end). Add a day or tell me your flight times and I'll try again.`,
    wishesMissed: (w: string[]) => `Not in the plan: ${w.map((x) => `"${x}"`).join(', ')} — no place for it was found in the map data. Tell me the place's name and I'll add it.`,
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
    assumedDates: (start: string, days: number) => `No start date yet: planned as leaving on ${enDate(start)}${days ? ` for ${days} days` : ''}`,
    assumedNoFlights: 'Budget taken as not including international flights (not confirmed yet)',
    assumedTravellers: 'Planned for 2 travellers',
    assumedHalfDays: 'Flight times unknown: the first and last days are half days for now',
    assumedPace: 'Moderate pace for now',
    qYear: (said: string, assumed: string) => `${enDate(said)} has already passed, so I planned it for ${assumed.slice(0, 4)}. Is that right? (If this is only a test, ignore this.)`,
    qDates: 'When do you leave, and for how many days? Then I will adjust to the real dates (weather, holidays, opening days).',
    qWhen: 'When do you leave? Then I will adjust to the real dates (weather, holidays, opening days).',
    sorry: 'Sorry, I got that wrong. Here it is again, as you asked:',
    qFlightsInBudget: 'Does your budget include the international flights?',
    qFlights: 'Where do you fly from, and roughly when do you land on day 1 and fly home on the last day? (Fine if you don\'t know yet.)',
    qPace: 'Relaxed, moderate or packed days?',
    noPlaces: 'No place data was found for these cities right now. Try another city, or tell me what you would like to do.',
    placesLead: 'Here is what is worth seeing in each city (all real places):',
    placesLeadOne: (city: string) => `Here is what is worth seeing in ${city} (all real places):`,
  },
}

const zhDate = (iso: string) => `${Number(iso.slice(0, 4))}年${Number(iso.slice(5, 7))}月${Number(iso.slice(8, 10))}日`
const enDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const now = () => new Date().toISOString()

/**
 * What the assistant is doing for a conversation right now, so the waiting traveller sees real steps
 * (understanding → bases → places → weather → route → food → photos → writing). Kept in memory only.
 */
export type Progress = { stage: 'understand' | 'bases' | 'places' | 'weather' | 'route' | 'food' | 'photos' | 'writing'; city?: string; i?: number; n?: number; at: number }
const progress = new Map<string, Progress>()
export function getProgress(id: string): Progress | null {
  const p = progress.get(id)
  return p && Date.now() - p.at < 15 * 60_000 ? p : null
}
const setProgress = (id: string, p: Omit<Progress, 'at'>) => progress.set(id, { ...p, at: Date.now() })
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
    const region = typeof o?.region === 'string' && o.region.trim() ? o.region.trim().slice(0, 60) : null
    out.push({ name, countryCode: code, days, ...(region ? { region } : {}) })
  }
  return out.slice(0, MAX_PLAN_CITIES)
}

/** The whole group's budget: an amount "per person" counts once for each traveller. */
export function totalBudget(b: Pick<Brief, 'budget' | 'budgetBasis' | 'travellers'>): number | null {
  if (!b.budget) return null
  return b.budgetBasis === 'per_person' ? b.budget * (b.travellers ?? 1) : b.budget
}

/** Merge the model's brief into the stored one, keeping only valid values. */
/** The countries a brief is about (its list, else its main country, else its cities' countries). */
export function briefCountries(b: Partial<Brief>): string[] {
  const list = Array.isArray(b.countries) ? b.countries.filter((x): x is string => typeof x === 'string').map((x) => x.toUpperCase()) : []
  if (list.length) return list.filter((x) => getCountry(x))
  const code = typeof b.countryCode === 'string' ? b.countryCode.toUpperCase() : null
  if (code && getCountry(code)) return [code]
  const fromCities = Array.isArray(b.cities) ? toStops(b.cities).map((c) => c.countryCode).filter((x): x is string => !!x) : []
  return [...new Set(fromCities)]
}

/**
 * Whether the model's brief is about a different destination than before ("首尔" earlier, now "澳洲和新西兰"):
 * none of its countries were in the trip. Then the old cities and country are dropped, not carried along.
 */
export function destinationChanged(prev: Brief, next: Partial<Brief>): boolean {
  const before = briefCountries(prev)
  const after = briefCountries(next)
  return before.length > 0 && after.length > 0 && !after.some((c) => before.includes(c))
}

export function mergeBrief(prev: Brief, next: Partial<Brief> | undefined): Brief {
  if (!next) return prev
  // A new destination: what belonged to the old one (its cities, country) does not carry over.
  if (destinationChanged(prev, next)) prev = { ...prev, cities: [], countries: [], countryCode: null }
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
  // A month or a date is never where they fly from ("from Feb 5").
  const notOrigin = (x: string) => /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(\s*\d+)?$|^\d|^(today|tomorrow|next\b)|月|号|日$/i.test(x.trim())
  if (next.origin === null || typeof next.origin === 'string') b.origin = next.origin?.trim() && !notOrigin(next.origin) ? next.origin.trim().slice(0, 80) : (prev.origin ?? null)
  const hhmm = (x: unknown) => (typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.trim()) ? x.trim() : null)
  if (next.arriveAt !== undefined) b.arriveAt = hhmm(next.arriveAt) ?? (next.arriveAt === '' || next.arriveAt === null ? (prev.arriveAt ?? null) : null)
  if (next.leaveAt !== undefined) b.leaveAt = hhmm(next.leaveAt) ?? (next.leaveAt === '' || next.leaveAt === null ? (prev.leaveAt ?? null) : null)
  if (next.edgeDays === 'half' || next.edgeDays === 'full') b.edgeDays = next.edgeDays
  else b.edgeDays = prev.edgeDays ?? null
  if (Array.isArray(next.avoidPlaces))
    b.avoidPlaces = [...new Set(next.avoidPlaces.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 80)))].slice(0, 30)
  else b.avoidPlaces = prev.avoidPlaces ?? []
  if (Array.isArray(next.countries)) {
    const codes = next.countries.filter((x): x is string => typeof x === 'string').map((x) => x.toUpperCase()).filter((x) => getCountry(x))
    if (codes.length) b.countries = [...new Set(codes)].slice(0, 12)
  }
  for (const c of b.cities) if (c.countryCode && !(b.countries ?? []).includes(c.countryCode)) b.countries = [...(b.countries ?? []), c.countryCode]
  if (!b.countryCode && b.countries?.[0]) b.countryCode = b.countries[0]
  if (Array.isArray(next.months)) {
    const ms = next.months.filter((m): m is number => Number.isInteger(m) && m >= 1 && m <= 12)
    if (ms.length) b.months = [...new Set(ms)]
  }
  if (typeof next.budgetIncludesFlights === 'boolean') b.budgetIncludesFlights = next.budgetIncludesFlights
  if (next.flightOutDate !== undefined) b.flightOutDate = isoDate(next.flightOutDate) ?? prev.flightOutDate ?? null
  if (next.homeDate !== undefined) b.homeDate = isoDate(next.homeDate) ?? prev.homeDate ?? null
  if (typeof next.children === 'number' && next.children >= 0 && next.children <= 50) b.children = Math.round(next.children)
  if (next.diet === 'vegetarian' || next.diet === 'vegan' || next.diet === 'halal') b.diet = next.diet
  if (next.lessWalking === true) b.lessWalking = true
  if (Array.isArray(next.allergies)) {
    const add = next.allergies.filter((x): x is string => typeof x === 'string' && /^[a-z ]{3,20}$/i.test(x)).map((x) => x.toLowerCase())
    if (add.length) b.allergies = [...new Set([...(prev.allergies ?? []), ...add])]
  }
  if (next.mobility === 'wheelchair' || next.mobility === 'limited') b.mobility = next.mobility
  if (next.audience === 'young' || next.audience === 'family' || next.audience === 'seniors' || next.audience === 'couple') b.audience = next.audience
  if (Array.isArray(next.experiences)) {
    const seen = new Set<string>()
    const list: Experience[] = []
    for (const x of next.experiences) {
      if (!x || typeof x !== 'object' || typeof x.need !== 'string' || !x.need.trim()) continue
      const kind = (EXPERIENCE_KINDS as readonly string[]).includes(x.kind) ? x.kind : 'other'
      const need = x.need.trim().slice(0, 40)
      if (seen.has(need.toLowerCase())) continue
      // A must-do is a thing to do, not a city ("曼谷") or a whole sentence they wrote.
      const cityNames = [...(next.cities ?? []), ...(prev.cities ?? [])].map((c) => (typeof c === 'string' ? c : (c as { name?: string })?.name ?? '').toLowerCase())
      if (cityNames.includes(need.toLowerCase()) || /[，。！？,.!?]/.test(need) || need.length > 30) continue
      seen.add(need.toLowerCase())
      list.push({ need, kind, ...(x.top ? { top: true } : {}) })
    }
    // A model that forgets earlier wishes this turn does not erase them: they are kept unless replaced.
    const kept = (prev.experiences ?? []).filter((e) => !list.some((x) => x.kind === e.kind && x.kind !== 'other') && !seen.has(e.need.toLowerCase()))
    b.experiences = [...list, ...(list.length ? kept : prev.experiences ?? [])].slice(0, 12)
  }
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

/** "out" / "home" for a day that is only the flight out / home. */
function flightDayOf(d: PlanView['plan']['days'][number]): 'out' | 'home' | null {
  const it = d.items.find((i) => i.kind === 'transfer' && (i as { flightDay?: boolean }).flightDay) as { edge?: string } | undefined
  return it ? (it.edge === 'arrive' ? 'out' : 'home') : null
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
    transfer: d.transfer ? { from: d.transfer.fromName, to: d.transfer.toName, mode: d.transfer.mode, minutes: d.transfer.minutes, km: d.transfer.km, ...(d.transfer.rail !== undefined ? { rail: d.transfer.rail } : {}) } : null,
    daylight: daylightOf(d.sun),
    ...(d.extras?.length ? { extras: d.extras.map((x) => x.need) } : {}),
    ...(d.aurora ? { aurora: true } : {}),
    ...(flightDayOf(d) ? { flight: flightDayOf(d)! } : {}),
    ...(d.holiday ? { holiday: true } : {}),
  }))
  return { type: 'plan', planId: view.id, title: T[lang].planTitle(view.input.destination.name, days.length), days, warnings: [...view.plan.warnings] }
}

function toSuggestion(c: { name: string; nameEn?: string | null; displayName: string; countryCode: string | null; latlng: [number, number]; radiusKm: number; osmUrl: string | null; wikidataId: string | null }, population: number | null): CitySuggestion {
  return { ...c, population, climate: null, reason: null }
}

const radiusForPopulation = (p: number | null) => (p === null ? 8 : p > 3_000_000 ? 12 : p > 500_000 ? 8 : 5)

/**
 * The English (or local Latin-script) names of places written in Chinese ("萨里塞尔卡" → "Saariselkä"),
 * from the model, for a lookup on the map; only what the model returns as {chinese: english}.
 */
async function englishPlaceNames(ctx: AppContext, names: string[], countries: string[]): Promise<Record<string, string>> {
  const out = await completeJson<{ names?: Array<{ zh?: string; en?: string }> }>(
    ctx.fetcher,
    ctx.env,
    [
      { role: 'system', content: 'Give the usual English or local Latin-script name of each place, as used on maps (e.g. 萨里塞尔卡 → Saariselkä, 特罗姆瑟 → Tromsø). Only places you are sure of; leave the others out.' },
      { role: 'user', content: `Countries: ${countries.join(', ') || 'unknown'}\nPlaces: ${names.join(', ')}` },
    ],
    200,
    placeNamesSchema,
  )
  const res: Record<string, string> = {}
  for (const x of out.names ?? []) if (typeof x.zh === 'string' && typeof x.en === 'string' && names.includes(x.zh) && x.en.trim()) res[x.zh] = x.en.trim().slice(0, 80)
  return res
}

/** "Portland, Maine": the name with its state or province when the model gave one. */
const withRegion = (st: Pick<CityStop, 'name' | 'region'>) => (st.region ? `${st.name}, ${st.region}` : st.name)

/** Where to look a city up: its own country, else every country of the trip, else (no country known) anywhere. */
export function cityScope(st: Pick<CityStop, 'countryCode'>, b: Pick<Brief, 'countries' | 'countryCode'>): string | null {
  if (st.countryCode) return st.countryCode
  const all = [...new Set([...(b.countries ?? []), ...(b.countryCode ? [b.countryCode] : [])])]
  return all.length ? all.join(',') : null
}

/**
 * A city on the map. `countryCode` may be one country or several ("AU,NZ"): a name found in more than one
 * of them (Queenstown) is the best-known one. Without a country the whole world is searched — only used
 * when the trip has no country at all, since "Sydney" or "Cairns" alone can be anywhere.
 */
export async function resolveCity(ctx: AppContext, name: string, countryCode: string | null, lang: Lang, known: CitySuggestion[]): Promise<CitySuggestion | null> {
  const norm = (x: string) => x.toLowerCase().replace(/[\s\-'’.]/g, '')
  const allowed = countryCode ? countryCode.toUpperCase().split(',').filter(Boolean) : []
  // Hong Kong and Macau are filed under China in the map data and Wikidata: the same for this check.
  const inTrip = (cc: string | null) => !allowed.length || (!!cc && (allowed.includes(cc) || (cc === 'CN' && allowed.some((a) => a === 'HK' || a === 'MO'))))
  const hit = known.find((k) => inTrip(k.countryCode) && (norm(k.name) === norm(name) || norm(k.nameEn ?? '') === norm(name) || norm(k.displayName).startsWith(norm(name))))
  if (hit) return hit
  // Not a place name at all ("Asia/Tokyo timezone" once became a city 507 minutes from Sapporo).
  if (/[/\\@#]|timezone|time zone|时区|\bUTC\b|^\d+$/i.test(name)) return null
  // A Chinese name Malaysians use for their own place (乔治敦, 亚庇) means that place when no country is set.
  const alias = ZH_ALIASES[name.trim()] ?? ZH_ALIASES[name.trim().toUpperCase()]
  if (!allowed.length && alias?.length) allowed.push(alias[0]!.cc)
  // The map data files Hong Kong and Macau under China: searched there too.
  const searchIn = allowed.some((a) => a === 'HK' || a === 'MO') && !allowed.includes('CN') ? [...allowed, 'CN'] : allowed
  const scope = searchIn.length ? { country: searchIn.join(',') } : {}
  let results = (await searchCities(ctx.fetcher, name, lang, scope)).filter((x) => inTrip(x.countryCode))
  // Not a town by that name: a state, island or region ("槟城" is the state of Penang) — searched too, and
  // its capital (which the search adds right after it) is where the trip is based.
  if (!results.some((x) => namesMatch(x, name))) results = (await searchCities(ctx.fetcher, name, lang, { ...scope, broad: true })).filter((x) => inTrip(x.countryCode))
  // Only a place whose own name is what the traveller said: "玻璃桥" is never a forestry bureau in Jilin.
  // A hamlet or village nobody writes about is not where a traveller means ("玻璃桥" is a bridge, not the
  // village of that name near Guilin).
  const tiny = new Set(['hamlet', 'village', 'isolated_dwelling', 'locality', 'neighbourhood', 'quarter', 'farm', 'allotments', 'city_block'])
  const matching = results.filter((x) => namesMatch(x, name) && !(tiny.has(x.placeType) && (x.fame ?? 0) < 20))
  if (!matching.length) return null
  const cityLike = new Set(['city', 'town', 'village', 'municipality', 'suburb', 'borough', 'quarter'])
  // The search ranks the place named so and best known first (北京市 before Pekin, Illinois); a country is
  // not a base (its cities are chosen instead).
  let r = matching[0]!
  // A city that is a country (Singapore) or a territory planned like a city (Hong Kong, Macau) is the base.
  const cityCountry = r.placeType === 'country' && (CITY_STATES.has((r.countryCode ?? '').toUpperCase()) || ((r.areaKm2 ?? Infinity) < 2_500) || allowed.some((a) => a === 'HK' || a === 'MO'))
  if (r.placeType === 'country' && !cityCountry) return null
  if (cityCountry) r = { ...r, placeType: 'city', radiusKm: Math.max(r.radiusKm, 12) }
  // Planned under its own code (HK / MO), as the trip is.
  if (r.countryCode === 'CN' && allowed.length && !allowed.includes('CN')) {
    const own = allowed.find((a) => a === 'HK' || a === 'MO')
    if (own) r = { ...r, countryCode: own }
  }
  let region = false
  // A Chinese prefecture-level city (长沙市, 张家界市) is filed as a region in the map data: it is the city
  // itself, not its seat (岳麓区) or its biggest district.
  if (/^(state|province|region|prefecture)$/.test(r.placeType) && /[市]$/.test(r.name) && r.countryCode === 'CN') r = { ...r, placeType: 'city', radiusKm: Math.min(r.radiusKm, 15) }
  // A big island or a region (Hokkaido, Sabah) is planned from its main town, said so.
  // (An island of any size beyond a small one — Langkawi, Phuket, Bali — too: its middle is jungle or hills.)
  if ((r.placeType === 'island' && (r.areaKm2 ?? 0) > 200) || (/^(province|region|prefecture)$/.test(r.placeType) && (r.fame ?? 0) < 150)) {
    const main = r.wikidataId ? await mainTownOf(ctx.fetcher, r.wikidataId, lang).catch(() => null) : null
    if (main && inTrip(main.countryCode ?? r.countryCode)) {
      r = { ...main, countryCode: main.countryCode ?? r.countryCode }
      region = true
    } else {
      // The prefecture of the same name and its capital, which the search lists after it (北海道 → 札幌市).
      const st = results.find((x) => x !== r && /^(state|province)$/.test(x.placeType) && namesMatch(x, name))
      const cap = st ? results[results.indexOf(st) + 1] : undefined
      if (cap && /^(city|town|municipality)$/.test(cap.placeType) && !namesMatch(cap, name)) {
        r = cap
        region = true
      }
    }
  }
  // A city that is its own province (北京市, 上海市, 东京都, 河内) is the base itself, not its seat (通州区).
  // (Not Texas: its capital, which the search lists after it, is hundreds of km from its middle.)
  const seat = results[results.indexOf(r) + 1]
  const cityState = /^(state|province)$/.test(r.placeType) && (r.fame ?? 0) >= 150 && (!seat || seat.placeType === r.placeType || haversineKm(seat.latlng, r.latlng) <= 40)
  if (!region && !cityState && /^(state|province|region|prefecture)$/.test(r.placeType)) {
    const cap = results[results.indexOf(r) + 1]
    if (cap && cityLike.has(cap.placeType) && !namesMatch(cap, name)) {
      r = cap
      region = true
    }
  }
  // Planned from a state's capital rather than a town of that name: the reply says so.
  const mark = (s: CitySuggestion) => {
    if (region) fromRegion.add(s)
    return s
  }
  // Plan around the city centre Wikidata records when the map's point for the area is well away from it.
  if (r.wikidataId) {
    try {
      const centre = await itemCoordinate(ctx.fetcher, r.wikidataId)
      const d = centre ? haversineKm(centre, r.latlng) : 0
      if (centre && d > 2 && d < 40) return mark(toSuggestion({ ...r, latlng: centre }, null))
    } catch {
      // keep the map's point
    }
  }
  return mark(toSuggestion(r, null))
}

/**
 * The well-known places of one name in different countries (by Wikipedia articles: the second has at least
 * 45 % of the first's), as "西班牙的科尔多瓦" labels — empty when one place is clearly meant.
 */
async function placeChoices(ctx: AppContext, name: string, lang: Lang): Promise<PlaceOption[]> {
  const hits = (await wikidataPlaces(ctx.fetcher, name, lang)).filter((h) => (h.fame ?? 0) >= 40 && !h.aliasOnly)
  if (hits.length < 2) return []
  const top = hits[0]!.fame ?? 0
  const out: PlaceOption[] = []
  const seen = new Set<string>()
  for (const h of hits) {
    if ((h.fame ?? 0) < top * 0.45) continue
    const key = `${h.countryCode}|${h.placeType}`
    if (seen.has(key)) continue
    seen.add(key)
    const country = h.countryCode ? getCountry(h.countryCode) : null
    const where = country ? (lang === 'zh' ? country.name.zh : country.name.en) : ''
    const kind = h.placeType === 'country' ? (lang === 'zh' ? '（国家）' : ' (the country)') : ''
    const label = lang === 'zh' ? (h.placeType === 'country' ? `${h.name}${kind}` : `${where}的${h.name}`) : h.placeType === 'country' ? `${h.name}${kind}` : `${h.name}, ${where}`
    if (!out.some((o) => o.label === label)) out.push({ label, name: h.name, nameEn: h.nameEn ?? null, countryCode: h.countryCode, placeType: h.placeType })
  }
  return new Set(hits.filter((h) => (h.fame ?? 0) >= top * 0.45).map((h) => h.countryCode ?? h.placeType)).size >= 2 ? out.slice(0, 3) : []
}

/**
 * Which offered place the answer picks: "the country", "美国的州", "西班牙", "第二个", "Argentina".
 * Null when it does not say.
 */
export function pickPlaceOption(text: string, options: PlaceOption[]): PlaceOption | null {
  const t = text.toLowerCase()
  const ord = /第一|first|\b1\b|①/.test(t) ? 0 : /第二|second|\b2\b|②/.test(t) ? 1 : /第三|third|\b3\b|③/.test(t) ? 2 : -1
  if (ord >= 0 && options[ord]) return options[ord]!
  const scored = options.map((o) => {
    const c = o.countryCode ? getCountry(o.countryCode) : null
    let v = 0
    if (c && [c.name.zh, c.name.en].some((n) => n && t.includes(n.toLowerCase()))) v += 2
    if (o.countryCode === 'US' && /美国|\bus\b|\busa\b|america/.test(t)) v += 2
    if (o.placeType === 'country' && /国家|country|nation|格鲁吉亚国|欧洲|caucasus|高加索/.test(t)) v += 3
    if (o.placeType !== 'country' && /州|state|city|城市/.test(t)) v += 1
    if (t.includes(o.label.toLowerCase())) v += 4
    return { o, v }
  })
  const best = scored.sort((a, b) => b.v - a.v)
  return best[0] && best[0].v > 0 && (best.length < 2 || best[0].v > best[1]!.v) ? best[0].o : null
}

function placeChoiceLabels(opts: PlaceOption[]): string[] {
  return opts.map((o) => o.label)
}

/**
 * Today's date where the app runs (the traveller's own computer): the UTC date is yesterday's until 08:00
 * in Malaysia, which made "明天" one day off.
 */
export function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Countries and territories that are one city: planned as that city. */
const CITY_STATES = new Set(['SG', 'HK', 'MO', 'MC', 'VA', 'SM', 'BH', 'LI', 'AD', 'MT'])

const ALLERGY_ZH: Record<string, string> = { peanut: '花生', 'tree nut': '坚果', shellfish: '甲壳类海鲜', fish: '鱼', egg: '鸡蛋', milk: '奶制品', gluten: '麸质', soy: '大豆', sesame: '芝麻' }

/** Whether a search result is the place named: its own name (or Wikidata label / alias) is what was said. */
function namesMatch(r: { name: string; nameEn?: string | null; displayName?: string; exact?: boolean }, said: string): boolean {
  if (r.exact) return true
  const f = (x: string) =>
    x
      .normalize('NFKC')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[\s·・.,，'’-]/g, '')
      .replace(/(市|州|省|県|县|区|岛|島|city|island|prefecture|province|state)$/, '')
  const want = f(said.split(/[,，]/)[0]!)
  if (want.length < 2) return false
  return [r.name, r.nameEn ?? '', ...r.name.split('/')].some((n) => {
    const g = f(n)
    return !!g && (g === want || (g.length >= 2 && (g.startsWith(want) || want.startsWith(g)) && Math.abs(g.length - want.length) <= 2))
  })
}

/** Cities found as the capital of the state / island the traveller named (槟城 → George Town). */
const fromRegion = new WeakSet<CitySuggestion>()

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
    return { name: c.name, countryCode: c.countryCode ?? known?.countryCode ?? null, days: c.days ?? known?.days ?? null, ...(known?.said ? { said: known.said } : {}) }
  })
}

export { splitDays } from './timeCheck.js'

async function buildPlan(
  ctx: AppContext,
  state: ConversationState,
  chosen: NonNullable<Understanding['chosen_cities']>,
  lang: Lang,
  history: LlmMessage[],
  userId?: string,
  pre: { notes: TimeNote[]; assumptions: string[]; userText?: string; onProgress?: (p: Omit<Progress, 'at'>) => void } = { notes: [], assumptions: [] },
): Promise<{ text: string; card: Card | null; cards?: Card[] }> {
  const b = state.brief
  if (!b.countryCode && b.cities.length === 0 && chosen.length === 0 && !(b.countries ?? []).length) return { text: T[lang].needPlace, card: null }
  if (!b.startDate || !b.endDate) return { text: T[lang].needDates, card: null }
  const dates = datesBetween(b.startDate, b.endDate)

  // Which cities: the ones named, else the bases chosen for the wishes, else the current suggestions, else
  // fresh suggestions. A city the traveller asked for is never dropped quietly.
  const stops = pickStops(b.cities, toStops(chosen))
  const named: Array<{ city: CitySuggestion; days: number | null }> = []
  const routeSaid = pre.userText ? routeInText(pre.userText) : null
  for (const st of stops) {
    // A city without its own country is looked for in the trip's countries (worldwide only without any).
    const c = await resolveCity(ctx, withRegion(st), cityScope(st, b), lang, state.suggestions)
    // With a written route, a name not found here is looked for again below, stop by stop.
    if (!c && routeSaid && routeSaid.stops.length >= 2) continue
    // A "city" the traveller never wrote and the map does not know (the model's "Asia/Tokyo timezone",
    // "Qiaolibo") is left out, not asked about; one they wrote is asked about.
    if (!c && stops.length > 1 && !(pre.userText ?? '').toLowerCase().includes((st.said ?? st.name).toLowerCase())) continue
    if (!c) return { text: T[lang].cityNotFound(st.said ?? st.name), card: null }
    named.push({ city: c, days: st.days })
  }
  if (stops.length) b.cities = stops
  // A route the traveller wrote with arrows is the city list, in that order — whatever the model kept
  // (it once dropped 萨里塞尔卡). Each stop is matched to a city found above, else looked up itself
  // (by its Chinese name, then its Wikidata English name) in the trip's countries.
  const route = routeSaid
  let routeFixed: typeof named | null = null
  if (route && route.stops.length >= 2) {
    const scope = cityScope({ countryCode: null }, b)
    const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-'’.]/g, '')
    const same = (a: CitySuggestion, c: CitySuggestion) => a === c || (!!c.wikidataId && a.wikidataId === c.wikidataId) || haversineKm(a.latlng, c.latlng) < 3
    const found: Array<CitySuggestion | null> = []
    for (const stop of route.stops) {
      let c: CitySuggestion | null = named.find((n) => [n.city.name, n.city.nameEn ?? ''].some((x) => x && norm(x) === norm(stop)))?.city ?? null
      if (!c) c = await resolveCity(ctx, stop, scope, lang, state.suggestions)
      if (!c && CJK.test(stop)) {
        const en = await placeNameIn(ctx.fetcher, stop, 'en', scope).catch(() => null)
        if (en) c = named.find((n) => norm(n.city.nameEn ?? n.city.name) === norm(en))?.city ?? (await resolveCity(ctx, en, scope, lang, state.suggestions))
      }
      found.push(c)
    }
    // Chinese spellings of small places vary ("萨里塞尔卡" / Wikidata "萨里塞尔凯丘陵"): a stop still not found
    // takes, in order, a city of the model's list that no other stop matched...
    // (only when the counts agree, so a city the model added on its own is never put on the route)
    const spare = named.map((n) => n.city).filter((c) => !found.some((f) => f && same(f, c)))
    if (spare.length === found.filter((f) => !f).length) for (let i = 0; i < found.length; i++) if (!found[i]) found[i] = spare.shift()!
    // ...else the model gives its English name, which is then looked up on the map.
    const missing = route.stops.filter((_, i) => !found[i])
    if (missing.length) {
      const en = await englishPlaceNames(ctx, missing, briefCountries(b)).catch(() => ({}) as Record<string, string>)
      for (let i = 0; i < found.length; i++) {
        const name = !found[i] ? en[route.stops[i]!] : undefined
        if (name) found[i] = await resolveCity(ctx, name, scope, lang, state.suggestions)
      }
    }
    const list: typeof named = []
    for (let i = 0; i < found.length; i++) {
      const c = found[i]
      if (!c) return { text: T[lang].cityNotFound(route.stops[i]!), card: null }
      if (!list.some((x) => same(x.city, c))) list.push({ city: c, days: named.find((n) => n.city === c)?.days ?? null })
    }
    routeFixed = list
    b.cities = list.map((x) => ({ name: x.city.nameEn ?? x.city.name, countryCode: x.city.countryCode, days: x.days }))
  }
  // With wishes to plan around, only the cities the traveller actually wrote are fixed: a city the model
  // added on its own ("Tromsø" for whales) is left to the bases step, which can choose several per country.
  let fixed = routeFixed ?? named
  if (!routeFixed && (b.experiences ?? []).length && named.length && pre.userText) {
    let names = new Map<string, { zh: string | null; en: string | null }>()
    try {
      names = await itemNames(ctx.fetcher, named.map((n) => n.city.wikidataId).filter((x): x is string => !!x))
    } catch {
      // compare the names as found
    }
    const said = pre.userText.toLowerCase()
    const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    // Cities found from the words the traveller wrote ("槟城" → George Town) are theirs too.
    const fromWords = new Set(b.cities.filter((c) => c.said).map((c) => foldName(c.name)))
    fixed = named.filter((n) => {
      const alt = n.city.wikidataId ? names.get(n.city.wikidataId) : undefined
      if ([n.city.name, n.city.nameEn ?? ''].some((x) => x && fromWords.has(foldName(x)))) return true
      return [n.city.name, n.city.nameEn, alt?.zh, alt?.en]
        .filter((x): x is string => !!x)
        .flatMap((x) => [x, bare(x)])
        .some((x) => x.length >= 2 && (said.includes(x.toLowerCase()) || norm(said).includes(norm(x))))
    })
    if (fixed.length < named.length) b.cities = b.cities.filter((_, i) => fixed.includes(named[i]!))
  }
  pre.onProgress?.({ stage: 'bases' })
  const check = await checkTrip(ctx, b, dates, lang, {
    travelDays: { out: !!b.flightOutDate && b.flightOutDate === b.startDate && !b.arriveAt, home: !!b.homeDate && b.homeDate === b.endDate && !b.leaveAt },
    route: !!routeFixed && routeFixed.length >= 2,
    resolve: (name, cc) => resolveCity(ctx, name, cc ?? cityScope({ countryCode: null }, b), lang, state.suggestions),
    fixed,
    notes: pre.notes,
    assumptions: pre.assumptions,
  })
  let cities: CitySuggestion[] = check.cities ?? fixed.map((n) => n.city)
  let lengths: number[] | null = check.lengths
  // A city they wrote is never dropped quietly ("长沙和张家界" once became only 张家界): put back while the days
  // allow, else said.
  const keptOut: string[] = []
  const sameCity = (a: CitySuggestion, c: CitySuggestion) => (!!a.wikidataId && a.wikidataId === c.wikidataId) || foldName(a.nameEn ?? a.name) === foldName(c.nameEn ?? c.name) || foldName(a.name) === foldName(c.name)
  for (const n of fixed) {
    if (cities.some((c) => sameCity(c, n.city))) continue
    if (cities.length < Math.min(dates.length, MAX_PLAN_CITIES)) {
      cities = [n.city, ...cities]
      lengths = null
    } else keptOut.push(n.city.name)
  }
  // Every country they named gets a stop while the days allow ("法国、瑞士、意大利 14 天" once had no
  // French city): a city suggested for it, else its capital.
  const namedCountries = (b.countries ?? []).map((c) => c.toUpperCase())
  if (namedCountries.length >= 2 && !routeFixed) {
    for (const cc of namedCountries) {
      if (cities.some((c) => (c.countryCode ?? '').toUpperCase() === cc)) continue
      if (cities.length >= Math.min(MAX_PLAN_CITIES, Math.floor(dates.length / 2))) break
      const pick = state.suggestions.find((x) => (x.countryCode ?? '').toUpperCase() === cc) ?? (await (async () => {
        const capital = getCountry(cc)?.capital?.[0]
        return capital ? await resolveCity(ctx, capital, cc, lang, state.suggestions).catch(() => null) : null
      })())
      if (pick) {
        cities = [...cities, pick]
        lengths = null
      }
    }
    if (lengths === null) cities = [...cities].sort((x, y) => namedCountries.indexOf((x.countryCode ?? '').toUpperCase()) - namedCountries.indexOf((y.countryCode ?? '').toUpperCase()))
  }
  if (lengths === null && !routeFixed) {
    const at = (c: CitySuggestion) => {
      const i = fixed.findIndex((n) => sameCity(n.city, c))
      return i < 0 ? fixed.length : i
    }
    cities = [...cities].sort((a, b) => at(a) - at(b))
  }
  if (cities.length === 0) {
    if (state.suggestions.length === 0) await suggestCities(ctx, state, [], lang, history)
    cities = state.suggestions.slice(0, cityCount(dates.length))
  }
  if (cities.length === 0) return { text: T[lang].noCities, card: null }
  if (cities.length > dates.length) return { text: T[lang].tooManyCities(cities.length, dates.length), card: null }
  cities = cities.slice(0, MAX_PLAN_CITIES)
  const before = cities.map((c) => c.name)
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
  renameInCheck(check.card, new Map(before.map((n, i) => [n, cities[i]!.name])))

  // Split the days across the cities, in order: the trip check's arrangement, else what the traveller asked
  // for each, the rest shared out.
  if (!lengths || lengths.length !== cities.length) lengths = splitDays(dates.length, cities.map((_, i) => (stops.length === cities.length ? stops[i].days : null)))
  let cursor = 0
  const segments = cities.map((c, i) => {
    const n = lengths![i]!
    const seg = {
      destination: { name: c.name, nameEn: c.nameEn ?? null, displayName: c.displayName, countryCode: c.countryCode, latlng: c.latlng, radiusKm: c.radiusKm, osmUrl: c.osmUrl, wikidataId: c.wikidataId },
      startDate: dates[cursor],
      endDate: dates[cursor + n - 1],
    }
    cursor += n
    return seg
  })
  // Must-dos as slots on a day of their base (to book locally), aurora evenings in the dark bases.
  // A must-do that is only the place itself ("新加坡", "槟城") is not one: it is the trip.
  const placeNames = [...b.cities.flatMap((c) => [c.name, c.said ?? '']), ...(b.countries ?? []).flatMap((cc) => [getCountry(cc)?.name.zh ?? '', getCountry(cc)?.name.en ?? ''])].filter(Boolean).map(foldName)
  const avoidNames = (b.avoidPlaces ?? []).map(foldName).filter(Boolean)
  const wishes = (b.experiences ?? []).filter((w) => !placeNames.includes(foldName(w.need.replace(/^(去|玩|游|逛|看)|(玩|游|一下|走走)$/g, ''))) && !avoidNames.some((a) => foldName(w.need).includes(a)) && !countriesInText(w.need).some((cc) => foldName(w.need) === foldName(getCountry(cc)?.name.zh ?? '') || foldName(w.need) === foldName(getCountry(cc)?.name.en ?? '')))
  // Sights they named ("想去长城和故宫", "看兵马俑"): put in the plan like any must-do, and checked after.
  const placeWords = [...b.cities.flatMap((c) => [c.name, c.said ?? '']), ...(b.countries ?? []).flatMap((cc) => [getCountry(cc)?.name.zh ?? '', getCountry(cc)?.name.en ?? ''])].filter(Boolean).map(foldName)
  const sights = sightsInText(pre.userText ?? '').filter((x) => !isKindWish(x) && !(b.avoidPlaces ?? []).some((a) => foldName(a) === foldName(x)) && !placeWords.some((p) => p === foldName(x)) && !countriesInText(x).length && !placeWordsInText(x).length)
  const extras = check.covers.flatMap((cov, seg) => cov.map((i) => wishes[i]).filter((w) => w && SLOT_KINDS.has(w.kind)).map((w) => ({ segment: seg, need: w!.need, kind: w!.kind })))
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
    // With children or little walking, a relaxed pace unless they asked for another.
    pace: b.pace ?? (b.children || b.lessWalking || b.mobility ? 'relaxed' : 'moderate'),
    avoid: b.avoid,
    popularity: b.popularity ?? undefined,
    segments: segments.length > 1 ? segments : undefined,
    origin: b.origin,
    arriveAt: b.arriveAt,
    leaveAt: b.leaveAt,
    edgeDays: b.edgeDays ?? 'half',
    ...(b.diet ? { diet: b.diet } : {}),
    ...(b.lessWalking ? { lessWalking: true } : {}),
    ...(b.allergies?.length ? { allergies: b.allergies } : {}),
    ...(b.noFoods?.length ? { noFoods: b.noFoods } : {}),
    ...(b.mobility ? { mobility: b.mobility } : {}),
    ...(b.children ? { children: b.children } : {}),
    ...(b.transport === 'train' ? { transport: 'train' as const } : {}),
    // A day spent flying only when they did not give a landing (or take-off) time that day: "1月8日上午10点到"
    // is a morning arrival, not a day in the air.
    flightDayFirst: !!b.flightOutDate && b.flightOutDate === b.startDate && !b.arriveAt,
    flightDayLast: !!b.homeDate && b.homeDate === b.endDate && !b.leaveAt,
    avoidPlaces: b.avoidPlaces,
    ...(b.avoidKinds?.length ? { avoidKinds: b.avoidKinds } : {}),
    via: 'assistant',
    stays: b.stays || undefined,
    extras: extras.length ? extras : undefined,
    ...(wishes.length || sights.length ? { wishes: [...wishes.map((w) => w.need), ...sights] } : {}),
    auroraSegments: check.aurora.length && check.cities ? check.aurora : undefined,
  }

  const wishText = [wishes.length ? `must-dos: ${wishes.map((w) => w.need).join(', ')} (pick a place for each that does it)` : null, b.notes, b.keywords.join(', '), b.popularity, b.foodFocus ? 'food' : null, b.audience ? `for ${b.audience} travellers` : null].filter(Boolean).join('; ')
  const view = await createPlan(ctx.db, ctx.fetcher, input, {
    userId,
    lang,
    onStage: (stage, city) => pre.onProgress?.({ stage, ...(city ? { city: city.name, i: city.i, n: city.n } : {}) }),
    selectBoost: wishText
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
              { role: 'user', content: `Wishes: ${wishText}. Pick at most ${max}.\n${list}` },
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
        ? ` [travel day: ${d.transfer.from} → ${d.transfer.to}, ${
            d.transfer.mode === 'flight'
              ? `about ${d.transfer.km} km, by air${d.transfer.rail === true ? ' (a train also exists)' : d.transfer.rail === false ? ' (no railway between them)' : ''} — never say ferry`
              : d.transfer.mode === 'train'
                ? 'by train (timetable not checked; never give a drive time)'
                : `about ${Math.round(d.transfer.minutes / 6) / 10} h by car, ${d.transfer.km} km`
          }]`
        : d.flight === 'out'
          ? ' [flight day out: only the journey, no sightseeing]'
          : d.flight === 'home'
            ? ' [flight home: only the journey, no sightseeing]'
            : ''
      const light = d.daylight === 'polar_night' ? ' (polar night)' : d.daylight && typeof d.daylight === 'object' ? ` (only ${d.daylight.hours} h of daylight)` : ''
      const extra = d.extras?.length ? `; must-do to book locally: ${d.extras.join(', ')}` : ''
      return `Day ${i + 1} ${d.date}${d.city ? ` ${d.city}` : ''}${tr}${light}${d.rainy ? ' (rain forecast)' : ''}: ${d.places.join(', ') || '-'}${d.meals.length ? `; meals near: ${d.meals.join(', ')}` : ''}${extra}${d.aurora ? '; evening kept for the aurora' : ''}`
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
    hotShape(view),
  ].filter(Boolean)
  // What the check found that the traveller must hear first (a wish that cannot be done, a date problem).
  // A named must-do the plan does not do is never a highlight: the traveller hears it plainly.
  const missed0 = wishesMissed(wishes.map((w) => w.need), view.plan.days, Object.values(view.places), sights).filter((w) => !check.card.unmet.some((x) => x.need === w))
  // "看兵马俑" and "兵马俑" are one wish.
  const missed = missed0.filter((w, i) => !missed0.some((o, j) => j !== i && o.length < w.length && w.includes(o)))
  // Nyepi (Bali's Day of Silence): the airport closes for 24 hours and no one may go out.
  const inBali = view.plan.days.length > 0 && segments.some((sg) => /bali|巴厘|denpasar|登巴萨|ubud|乌布|kuta|库塔|seminyak|canggu|nusa dua|努沙杜瓦|sanur|jimbaran/i.test(`${sg.destination.name} ${sg.destination.nameEn ?? ''} ${sg.destination.displayName}`))
  const silence = !inBali ? [] : check.card.time.flatMap((t) => (t.kind === 'holiday' ? t.dates.filter((_, k) => /nyepi|silence|saka/i.test(t.names[k] ?? '')) : []))
  const problems = [
    ...silence.map((d) => `${d} is Nyepi (Day of Silence): Bali's airport is closed for 24 hours and everyone must stay in — no flight or sightseeing that day`),
    ...missed.map((w) => `"${w}" is NOT in the plan (no place for it was found in the map data) — never call it a highlight`),
    ...check.card.unmet.map((x) => `"${x.need}" cannot be done on this trip${x.why ? `: ${x.why}` : ''}`),
    ...check.card.time.flatMap((t) =>
      t.kind === 'event_misplaced' ? [`"${t.need}" falls on ${t.date} but the traveller is in ${t.base} then`] : t.kind === 'transfer_holiday' ? [`a move between cities on ${t.date} is a public holiday (${t.holiday})`] : [],
    ),
  ]
  pre.onProgress?.({ stage: 'writing' })
  const msgs: LlmMessage[] = [
    { role: 'system', content: summaryPrompt(lang) },
    {
      role: 'user',
      content: `Wishes: ${JSON.stringify(b)}${b.diet ? `\nThe traveller eats ${b.diet}: never name a dish with meat, fish or seafood (no sushi, ramen, takoyaki, kushikatsu…); name only ${b.diet} food, or none.` : ''}\nPlan:\n${compact}\nHow the days are shaped: ${shape.join('; ') || 'normal'}\nCaveats: ${[...view.plan.warnings, ...budgetNote, 'opening hours not verified', 'visit lengths are estimates'].join('; ')}${
        problems.length ? `\nProblems the app found — say these FIRST, plainly, with what to do instead, before any highlight: ${problems.join('; ')}` : ''
      }`,
    },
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
  // Vegetarian / vegan / halal: a sentence that still names a dish they do not eat is left out.
  const diet = b.diet
  if (reply && diet && diet !== 'halal') reply = reply.split(/(?<=[。！？!?\n]|\. )/).filter((x) => !namesMeatDish(x)).join('').trim()
  // Allergies: no sentence naming a dish that usually has the allergen. Mobility: no "accessible" claim.
  if (reply && (b.allergies?.length || b.noFoods?.length)) reply = reply.split(/(?<=[。！？!?\n]|\. )/).filter((x) => freeOfAllergens(x, [...(b.allergies ?? []), ...(b.noFoods ?? [])])).join('').trim()
  if (b.noFoods?.length) reply = `${reply}\n\n${T[lang].noFoodNote(b.noFoods)}`.trim()
  if (reply && b.mobility) reply = reply.split(/(?<=[。！？!?\n]|\. )/).filter((x) => !/无障碍|accessible|wheelchair[- ]friendly|barrier[- ]free/i.test(x)).join('').trim()
  if (!inLanguage(reply, lang)) {
    const card0 = card as Extract<Card, { type: 'plan' }>
    const highlights = card0.days.flatMap((d) => d.places).slice(0, 3)
    reply = T[lang].planFallback(card0.days.length, highlights)
  }
  // Said in the app's own words too, whatever the summary wrote.
  // A sentence that names a must-do the plan does not do (as a highlight or as done) is dropped: the
  // app's own line below says it plainly.
  if (missed.length) reply = reply.split(/(?<=[。！？!?\n]|\. )/).filter((x) => !missed.some((w) => x.includes(w.replace(/^(想去|想看|去看|看|去)/, '')))).join('').trim()
  if (missed.length) {
    // Found but not fitted (far out, short days) is said as such, with the place's name; not found as not found.
    const all = Object.values(view.places)
    const found = missed.map((w) => ({ w, c: (placesForWish(w, all) ?? []).sort((a, b) => b.sitelinks - a.sitelinks)[0] }))
    const noRoom = found.filter((x) => x.c).map((x) => ({ w: x.w, name: placeName(x.c!, lang) }))
    const notFound = found.filter((x) => !x.c).map((x) => x.w)
    if (noRoom.length) reply = `${reply}\n\n${T[lang].wishNoRoom(noRoom)}`.trim()
    if (notFound.length) reply = `${reply}\n\n${T[lang].wishesMissed(notFound)}`.trim()
  }
  if (keptOut.length) reply = `${reply}\n\n${T[lang].cityKeptOut(keptOut)}`.trim()
  // A must-do met only by little-known places (a village museum for "博物馆"): said, so it is not a surprise.
  {
    const visitsAll = view.plan.days.flatMap((d) => d.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => view.places[i.candidateId])).filter((c): c is Candidate => !!c)
    const weak = wishes
      .map((w) => w.need)
      .filter((w) => !missed.includes(w) && /博物馆|美术馆|museum|galler/i.test(w))
      .flatMap((w) => {
        const h = placesForWish(w, visitsAll)
        return h && h.length && h.every((c) => c.sitelinks < 15) ? [{ w, name: placeName(h[0]!, lang) }] : []
      })
    if (weak.length) reply = `${reply}\n\n${T[lang].wishWeak(weak)}`.trim()
  }
  // Said once, in the app's words.
  if (silence.length) reply = reply.split(/(?<=[。！？!?\n]|\. )/).filter((x) => !/安宁日|静居日|nyepi|day of silence/i.test(x)).join('').trim()
  for (const d of silence) reply = `${T[lang].nyepi(d)}\n\n${reply}`.trim()
  // Moves between bases, from the plan's own transfers (road route or distance), with any holiday that day.
  const holidayOn = (date: string) => {
    const n = check.card.time.find((x): x is Extract<TimeNote, { kind: 'holiday' }> => x.kind === 'holiday' && x.dates.includes(date))
    return n ? n.names[n.dates.indexOf(date)]! : null
  }
  check.card.route = view.plan.days.flatMap((d) =>
    d.transfer
      ? [{ from: d.transfer.fromName, to: d.transfer.toName, date: d.date, mode: d.transfer.mode, km: d.transfer.km, minutes: d.transfer.minutes, holiday: holidayOn(d.date), ...(d.transfer.long ? { long: true } : {}), ...(d.transfer.rail !== undefined ? { rail: d.transfer.rail } : {}) }]
      : [],
  )
  const showCheck = check.card.bases.length > 1 || check.card.time.length > 0 || check.card.unmet.length > 0 || check.card.assumptions.length > 0 || check.card.food.length > 0
  return { text: reply.slice(0, 1500), card, cards: showCheck ? [check.card, card] : [card] }
}

/** The check was written before Chinese names were looked up: use the plan's names everywhere. */
function renameInCheck(card: CheckCard, names: Map<string, string>) {
  const n = (x: string) => names.get(x) ?? x
  card.bases = card.bases.map((x) => ({ ...x, name: n(x.name) }))
  card.food = card.food.map((f) => ({ ...f, city: n(f.city) }))
  card.time = card.time.map((t) => ('city' in t ? { ...t, city: n(t.city) } : t.kind === 'event_misplaced' ? { ...t, base: n(t.base) } : t.kind === 'long_haul' ? { ...t, to: n(t.to) } : t))
  if (card.flex) card.flex = { ...card.flex, base: n(card.flex.base) }
}

/** "人少一点", "避开人潮", "不要太挤", "less crowded", "avoid the crowds", "quieter places". */
export function wantsFewerCrowds(text: string): boolean {
  return /人少|人不多|人少一点|避开人(潮|群)|不要太挤|别太挤|不挤|冷门|小众|less crowded|fewer (crowds|people|tourists)|avoid(ing)? (the )?crowds|not (too )?crowded|quiet(er)? (places|spots)|off the beaten/i.test(text)
}

/** Hot weather only where it is: "hot weather in Ho Chi Minh City (days 7–10)", never the whole trip. */
function hotShape(view: { input: { destination: { name: string }; segments?: Array<{ destination: { name: string } }> }; plan: { days: Array<{ hot?: boolean; segment?: number }> } }): string | null {
  const hot = view.plan.days.map((d, i) => ({ d, i })).filter(({ d }) => d.hot)
  if (!hot.length) return null
  const where = [...new Set(hot.map(({ d }) => (d.segment !== undefined ? view.input.segments?.[d.segment]?.destination.name : view.input.destination.name) ?? view.input.destination.name))]
  const days = hot.map(({ i }) => i + 1)
  const span = days.length > 1 ? `days ${days[0]}–${days[days.length - 1]}` : `day ${days[0]}`
  return `hot weather ONLY in ${where.join(', ')} (${span}): outdoor places there kept to mornings and evenings — do not call the other cities hot`
}

/** "住宿也帮我安排", "帮我找酒店", "推荐住宿", "book / find / suggest hotels". */
export function wantsStays(text: string): boolean {
  return /(安排|帮我找|帮忙找|推荐|找|订|选)[^。！？\n]{0,8}(住宿|酒店|旅馆|民宿|住的地方)|(住宿|酒店|住的地方)[^。！？\n]{0,8}(安排|推荐|帮我|也要|一起)|(book|find|suggest|recommend|arrange|sort out|pick)[^.!?\n]{0,25}(hotels?|accommodation|places? to stay|stays?)\b/i.test(text)
}

/** What the reply may say about flight times: only what the plan actually knows. */
function flightShape(input: { edgeDays?: string; arriveAt?: string | null; leaveAt?: string | null; tripStart?: boolean; tripEnd?: boolean }): string | null {
  if (input.edgeDays === 'full') return null
  const a = input.arriveAt
  const l = input.leaveAt
  if (a && l) return `flight times known and used: day 1 starts after landing at ${a} (plus getting into the city), the last day ends in time for the ${l} flight home — do NOT ask for flight times`
  if (a) return `landing time known (${a}) and used for day 1; the flight home time is unknown, so the last day is planned as leaving around noon`
  if (l) return `flight home time known (${l}) and used for the last day; the landing time is unknown, so day 1 is planned as arriving around noon`
  return 'flight times unknown: first day planned as arriving around noon (afternoon only), last day as leaving around noon'
}

/** "您可以随时补充航班时间" / "share your flight times": asking for flight times. */
export function asksForFlightTimes(text: string): boolean {
  return /(航班|起飞|落地|抵达)时间[^。！？\n]{0,12}(补充|告诉|提供|分享|发|给)|(补充|告诉|提供|分享|发|给)[^。！？\n]{0,12}(航班|起飞|落地)时间|flight (times?|details)[^.!?\n]{0,40}(share|let me know|tell|send|provide)|(share|let me know|tell|send|provide)[^.!?\n]{0,40}flight (times?|details)/i.test(text)
}

const CJK = /[\u3400-\u9fff]/
/** "东京都" / "首尔特别市" / "Tokyo Metropolis" as people write them: "东京" / "首尔" / "Tokyo". */
const bare = (n: string) => n.replace(/(特别市|广域市|特別市|自治市|都|市|府|县|縣)$/u, '').replace(/\s+(metropolis|city|special city|prefecture)$/i, '')
/** "Tromsø" = "Tromso", "Reykjavík" = "reykjavik". */
const foldName = (x: string) => x.toLowerCase().replace(/ø/g, 'o').replace(/æ/g, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-'’.]/g, '')
/** Chinese replies must contain Chinese; English ones must not be mostly Chinese. */
function inLanguage(text: string, lang: Lang): boolean {
  if (!text.trim()) return false
  const cjk = (text.match(/[\u3400-\u9fff]/g) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  return lang === 'zh' ? cjk >= 10 || cjk > latin : cjk < latin
}

/** The conversation's language follows what the traveller writes (Chinese text → Chinese), else the interface. */
export function conversationLang(text: string, ui: Lang, earlier: string[] = []): Lang {
  return conversationLangOf(text, ui, earlier)
}

/**
 * "What is worth doing in Seoul and Tokyo in July?": real places per city right away (no plan yet), the
 * past-years weather of those months, and seasonal events as general knowledge. Never repeats places.
 */
async function recommendPlaces(ctx: AppContext, state: ConversationState, u: Understanding, lang: Lang, notes: TimeNote[], previous: PlacesCard | null): Promise<{ text: string; card: Card | null; cards?: Card[] }> {
  const b = state.brief
  const stops = b.cities.length ? b.cities : toStops((u.consider_cities ?? []).slice(0, 3), null).filter((c) => !c.countryCode || !(b.countries ?? []).length || (b.countries ?? []).includes(c.countryCode))
  if (!stops.length) {
    if (b.countryCode) return suggestCities(ctx, state, [], lang, [])
    return { text: T[lang].needPlace, card: null }
  }
  const cities: CitySuggestion[] = []
  for (const st of stops.slice(0, 3)) {
    try {
      // A city is looked for in its own country; without one, in all the trip's countries at once (the
      // best-known of the same-name places wins: Queenstown NZ, not Tasmania); never worldwide when the
      // trip's countries are known — "Sydney" alone also matches a town in Canada.
      const c = await resolveCity(ctx, withRegion(st), cityScope(st, b), lang, state.suggestions)
      if (c && !cities.some((x) => x.wikidataId && x.wikidataId === c!.wikidataId)) cities.push(c)
    } catch {
      // skip
    }
  }
  if (!cities.length) return { text: T[lang].cityNotFound(stops[0]!.name), card: null }
  const shown = new Set(state.shown ?? [])
  const r = await recommendFor(ctx, b, cities, lang, { shown, deeper: !!u.deeper, previous, today: localToday() })
  state.shown = [...shown, ...r.ids].slice(-300)
  if (!r.card.cities.some((c) => c.picks.length)) return { text: T[lang].noPlaces, card: null }
  const cards: Card[] = []
  if (notes.length) cards.push({ type: 'check', assumptions: [], bases: [], unmet: [], route: [], time: notes, flex: null, food: [], season: [] })
  cards.push(r.card)
  // One city: never "each city".
  const lead = r.card.cities.length === 1 ? T[lang].placesLeadOne(r.card.cities[0]!.name) : T[lang].placesLead
  return { text: r.reply || lead, card: r.card, cards }
}

/** What a trip-wide change in the brief means, in one line ("人数改为 3 人（含 1 名儿童）"). */
export function tripWideChanges(before: Brief, after: Brief, lang: Lang): string[] {
  const zh = lang === 'zh'
  const out: string[] = []
  if ((after.travellers ?? null) !== (before.travellers ?? null) || (after.children ?? null) !== (before.children ?? null)) {
    if (after.travellers) out.push(zh ? `人数改为 ${after.travellers} 人${after.children ? `（含 ${after.children} 名儿童）` : ''}` : `${after.travellers} travellers${after.children ? ` (${after.children} ${after.children === 1 ? 'child' : 'children'})` : ''}`)
  }
  const DIET = { vegetarian: ['素食', 'vegetarian'], vegan: ['全素', 'vegan'], halal: ['清真', 'halal'] } as const
  if (after.diet && after.diet !== before.diet) out.push(zh ? `饮食：${DIET[after.diet][0]}` : `Diet: ${DIET[after.diet][1]}`)
  const PACE = { relaxed: ['轻松', 'relaxed'], moderate: ['适中', 'moderate'], intensive: ['紧凑', 'packed'] } as const
  if (after.pace && after.pace !== before.pace) out.push(zh ? `节奏改为${PACE[after.pace][0]}` : `Pace: ${PACE[after.pace][1]}`)
  if (after.lessWalking && !before.lessWalking) out.push(zh ? '少走路：只排市内的地方，不去城外远处' : 'Less walking: only places in town, nothing far out')
  if (after.startDate !== before.startDate || after.endDate !== before.endDate) if (after.startDate && after.endDate) out.push(zh ? `日期改为 ${after.startDate} 至 ${after.endDate}` : `Dates: ${after.startDate} to ${after.endDate}`)
  const names = (b: Brief) => b.cities.map((c) => c.name.toLowerCase()).join('|')
  if (names(after) !== names(before) && after.cities.length) out.push(zh ? `城市改为 ${after.cities.map((c) => c.name).join('、')}` : `Cities: ${after.cities.map((c) => c.name).join(', ')}`)
  const prefs = (b: Brief) => [b.interests.join(','), b.avoid.join(','), b.keywords.join(','), b.popularity ?? '', b.foodFocus].join('|')
  if (prefs(after) !== prefs(before)) out.push(zh ? '偏好已更新' : 'Preferences updated')
  return out
}

/** Words for a kind of place, matched against names (any language) and Wikidata families. */
const KIND_MATCH: Array<{ words: RegExp; name: RegExp; family?: string }> = [
  { words: /temple|shrine|寺|庙|神社/i, name: /temple|shrine|寺|庙|宫|神社|jinja|dera|-ji\b|taisha/i, family: 'worship' },
  { words: /church|cathedral|教堂/i, name: /church|cathedral|chapel|教堂/i, family: 'worship' },
  { words: /museum|gallery|博物馆|美术馆/i, name: /museum|gallery|博物馆|美术馆|museo|musée/i, family: 'museum' },
  { words: /park|garden|公园|花园|庭园/i, name: /park|garden|公园|花园|庭园|苑|gyoen/i, family: 'green' },
  { words: /castle|palace|城|宫殿/i, name: /castle|palace|城|宫/i, family: 'palace' },
  { words: /market|shopping|市场|购物|商店街/i, name: /market|市场|shotengai|商店街|mall/i, family: 'shopping' },
]

/**
 * Places of the asked kind ("temple") for one day: real candidates of that day's city, not in the plan and
 * not ones the traveller dropped, the ones nearest the day's route first.
 */
export function placesToAdd(view: PlanView, candidates: Candidate[], dayIndex: number, keywords: string[], count: number, avoidNames: string[]): Candidate[] {
  const day = view.plan.days[dayIndex]
  if (!day) return []
  const used = new Set(view.plan.days.flatMap((d) => d.items.filter((i) => i.kind === 'visit').map((i) => (i as { candidateId: string }).candidateId)))
  const kw = keywords.join(' ')
  const kinds = KIND_MATCH.filter((k) => k.words.test(kw))
  const words = keywords.map((k) => k.toLowerCase()).filter((k) => k.length >= 3)
  const dropped = avoidNames.map((n) => n.toLowerCase())
  const here = day.items.filter((i) => i.kind === 'visit').map((i) => view.places[(i as { candidateId: string }).candidateId]?.latlng).filter((x): x is [number, number] => !!x)
  const centre: [number, number] = here.length ? [here.reduce((a, p) => a + p[0], 0) / here.length, here.reduce((a, p) => a + p[1], 0) / here.length] : view.input.destination.latlng
  const fits = (c: Candidate) => {
    const name = `${c.name.en ?? ''} ${c.name.zh ?? ''}`
    if (kinds.length) return kinds.some((k) => k.name.test(name) || (!!k.family && familyOf(c) === k.family && k.family !== 'worship'))
    return words.some((w) => name.toLowerCase().includes(w) || c.categories.some((cat) => cat.includes(w)))
  }
  return candidates
    .filter((c) => !c.mealOnly && !used.has(c.id) && (day.segment === undefined || c.segment === undefined || c.segment === day.segment))
    .filter((c) => !dropped.some((d) => d && [c.name.zh, c.name.en].some((n) => n && n.toLowerCase().includes(d))))
    .filter(fits)
    .sort((a, b) => haversineKm(centre, a.latlng) - haversineKm(centre, b.latlng) || b.sitelinks - a.sitelinks)
    .slice(0, count)
}

/** Candidates whose name is the one the traveller said ("黑风洞" → Batu Caves 黑风洞), best known first. */
export function namedCandidates(cands: Candidate[], said: string): Candidate[] {
  const t = said.toLowerCase().replace(/\s+/g, '')
  if (t.length < 2) return []
  return cands
    .filter((c) => !c.mealOnly && [c.name.zh, c.name.en].some((n) => {
      const x = n?.toLowerCase().replace(/\s+/g, '')
      return !!x && x.length >= 2 && (x.includes(t) || t.includes(x))
    }))
    .sort((a, b) => b.sitelinks - a.sitelinks)
}

/**
 * Put one named place into a day: where it fits in time; else in place of the day's least-known place.
 * The line says what really happened (✓ only when it is in the day).
 */
async function putNamedPlace(ctx: AppContext, view: PlanView, di: number, said: string, lang: Lang): Promise<{ view: PlanView; ok: boolean; line: string }> {
  const zh = lang === 'zh'
  const day = view.plan.days[di]
  const lists = (v: PlanView) => v.plan.days.map((d) => d.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId))
  const cands = planCandidates(ctx.db, view.id).filter((c) => day?.segment === undefined || c.segment === undefined || c.segment === day.segment)
  const hit = namedCandidates(cands, said)[0]
  if (!hit) return { view, ok: false, line: zh ? `第 ${di + 1} 天加「${said}」：这座城市的地点数据里没有找到它，可以告诉我更完整的名字` : `Day ${di + 1}, add “${said}”: not found among this city's places — try its full name` }
  const name = placeName(hit, lang)
  const ls = lists(view)
  if (ls[di]!.includes(hit.id)) return { view, ok: true, line: zh ? `第 ${di + 1} 天已经有「${name}」` : `Day ${di + 1} already has “${name}”` }
  // Off any other day first (one visit per place).
  const from = ls.findIndex((l) => l.includes(hit.id))
  if (from >= 0) ls[from] = ls[from]!.filter((x) => x !== hit.id)
  let fit = fitIntoDay(ctx.db, view.id, ls, di, [hit.id])
  let dropped: string | null = null
  if (!fit.placed.length && ls[di]!.length) {
    const weakest = [...ls[di]!].sort((a, b) => (view.places[a]?.sitelinks ?? 0) - (view.places[b]?.sitelinks ?? 0))[0]!
    const trial = ls.map((l, i) => (i === di ? l.filter((x) => x !== weakest) : l))
    fit = fitIntoDay(ctx.db, view.id, trial, di, [hit.id])
    if (fit.placed.length) {
      dropped = view.places[weakest] ? placeName(view.places[weakest]!, lang) : null
      ls[di] = trial[di]!
    }
  }
  if (!fit.placed.length) return { view, ok: false, line: zh ? `第 ${di + 1} 天加「${name}」：按开放时间这一天排不下，可以换到别的日子` : `Day ${di + 1}, add “${name}”: it does not fit that day's opening hours — try another day` }
  ls[di] = fit.order
  const next = await editPlan(ctx.db, ctx.fetcher, view.id, ls)
  const ok = lists(next)[di]!.includes(hit.id)
  if (!ok) return { view: next, ok: false, line: zh ? `第 ${di + 1} 天加「${name}」：没有排进去` : `Day ${di + 1}, add “${name}”: could not be placed` }
  return { view: next, ok: true, line: zh ? `第 ${di + 1} 天加了「${name}」${dropped ? `，换掉了「${dropped}」` : ''}${from >= 0 && from !== di ? `（从第 ${from + 1} 天移过来）` : ''}` : `Day ${di + 1}: added “${name}”${dropped ? ` in place of “${dropped}”` : ''}${from >= 0 && from !== di ? ` (moved from day ${from + 1})` : ''}` }
}

/**
 * Change a plan the way the traveller asked — every change in the message, not just the first — and say
 * plainly which were done and which were not (and why). The text is the app's, never the model's guess.
 */
async function modifyPlan(ctx: AppContext, state: ConversationState, u: Understanding, lang: Lang, history: LlmMessage[], userId: string | undefined, before: Brief): Promise<{ text: string; card: Card | null; cards?: Card[] }> {
  const zh = lang === 'zh'
  const listed = (u.changes ?? []).filter((c) => c && typeof c.op === 'string' && c.op)
  const changes: PlanChange[] = listed.length ? listed : u.modify?.op ? [u.modify as PlanChange] : []
  const wide = tripWideChanges(before, state.brief, lang)
  if (!state.planId) {
    const r = await buildPlan(ctx, state, u.chosen_cities ?? [], lang, history, userId)
    return { text: `${T[lang].noPlanYet}\n\n${r.text}`, card: r.card }
  }
  const done: string[] = []
  const notDone: string[] = []
  const removals = changes.filter((c) => c.op === 'remove_place' && c.place).map((c) => c.place!.trim())
  let card: Card | null = null
  let check: Card | null = null
  // People, diet, pace, walking, dates or cities changed: the whole plan is made again (places they dropped
  // stay out of it), then the day-level changes are made on the new plan.
  if (wide.length || changes.some((c) => c.op === 'replan')) {
    state.brief = { ...state.brief, avoidPlaces: [...new Set([...(state.brief.avoidPlaces ?? []), ...removals])] }
    const r = await buildPlan(ctx, state, u.chosen_cities ?? [], lang, history, userId)
    if (!r.card || r.card.type !== 'plan') return { text: r.text, card: r.card }
    card = r.card
    check = (r as { cards?: Card[] }).cards?.find((x) => x.type === 'check') ?? null
    done.push(...(wide.length ? wide : [zh ? '整个行程已重新安排' : 'The whole plan was made again']))
  }
  let view = getPlan(ctx.db, state.planId!)
  const nm = (id: string) => (view.places[id] ? placeName(view.places[id], lang) : id)
  const lists = () => view.plan.days.map((d) => d.items.filter((i) => i.kind === 'visit').map((i) => (i as { candidateId: string }).candidateId))
  const matches = (id: string, target: string) => {
    const p = view.places[id]
    const t = target.toLowerCase()
    return !!t && !!p && [p.name.zh, p.name.en].some((n) => n && (n.toLowerCase().includes(t) || t.includes(n.toLowerCase())))
  }
  for (const c of changes) {
    if (c.op === 'remove_place' && c.place) {
      const ls = lists()
      let removed: string | null = null
      ls.forEach((l, di) => {
        if (removed || (c.day && di !== c.day - 1)) return
        const idx = l.findIndex((id) => matches(id, c.place!))
        if (idx >= 0) {
          removed = nm(l[idx]!)
          l.splice(idx, 1)
        }
      })
      if (removed) {
        view = await editPlan(ctx.db, ctx.fetcher, view.id, ls)
        done.push(zh ? `去掉了「${removed}」` : `Removed “${removed}”`)
      } else if (card) done.push(zh ? `「${c.place}」不在新行程里` : `“${c.place}” is not in the new plan`)
      else notDone.push(zh ? `「${c.place}」：行程里没有找到这个地方` : `“${c.place}”: not found in the plan`)
    } else if (c.op === 'add_places' && c.place?.trim()) {
      // One place they named ("第 2 天换成黑风洞"): into that day, room made if needed, and checked.
      const di = Math.min(Math.max(1, c.day ?? 1), view.plan.days.length) - 1
      const r = await putNamedPlace(ctx, view, di, c.place.trim(), lang)
      view = r.view
      ;(r.ok ? done : notDone).push(r.line)
    } else if (c.op === 'add_places') {
      const di = Math.min(Math.max(1, c.day ?? 1), view.plan.days.length) - 1
      const want = Math.min(4, Math.max(1, c.count ?? 1))
      const kw = (c.keywords ?? []).filter((k) => typeof k === 'string')
      const kindWord = kw.join('、') || (zh ? '地方' : 'places')
      const found = placesToAdd(view, planCandidates(ctx.db, view.id), di, kw, want, state.brief.avoidPlaces ?? [])
      if (!found.length) {
        notDone.push(zh ? `第 ${di + 1} 天加「${kindWord}」：这座城市的候选里没有找到合适的` : `Day ${di + 1}, add ${kindWord}: none found among this city's places`)
        continue
      }
      const ls = lists()
      // Into the day where each is open at its time (a temple is not visited at 19:55), the route kept short.
      const fit = fitIntoDay(ctx.db, view.id, ls, di, found.map((f) => f.id))
      if (fit.placed.length) {
        ls[di] = fit.order
        view = await editPlan(ctx.db, ctx.fetcher, view.id, ls)
      }
      // Check what really made it into the day.
      const inDay = new Set(lists()[di])
      const added = found.filter((f) => inDay.has(f.id)).map((f) => placeName(f, lang))
      const late = found.filter((f) => fit.left.includes(f.id)).map((f) => placeName(f, lang))
      if (added.length) done.push(zh ? `第 ${di + 1} 天加了：${added.join('、')}${added.length < want ? `（只找到 ${added.length} 个合适的）` : ''}` : `Day ${di + 1}: added ${added.join(', ')}${added.length < want ? ` (only ${added.length} found)` : ''}`)
      if (late.length)
        notDone.push(
          zh
            ? `第 ${di + 1} 天再加「${late.join('、')}」就只能排到傍晚以后（这类地方通常傍晚前关门），所以没有加；可以换到别的日子，或去掉这天的一个地方`
            : `Day ${di + 1}: ${late.join(', ')} would only fit in the evening, after places like this usually close — not added; try another day or drop a place that day`,
        )
      else if (!added.length) notDone.push(zh ? `第 ${di + 1} 天加「${kindWord}」：这一天排不下了` : `Day ${di + 1}, add ${kindWord}: the day is full`)
    } else if (c.op === 'regenerate_day') {
      const di = Math.min(Math.max(1, c.day ?? 1), view.plan.days.length) - 1
      view = await regenerateDay(ctx.db, ctx.fetcher, view.id, di, (Date.now() % 97) + 1, {
        ...(c.interests?.length ? { preferences: c.interests.filter(isCategory) } : {}),
        ...(c.keywords?.length ? { keywords: c.keywords.filter((k) => typeof k === 'string').slice(0, 10) } : {}),
        ...(c.avoid?.length ? { avoid: c.avoid.filter(isCategory) } : {}),
        ...(c.popularity ? { popularity: c.popularity } : {}),
      })
      // A place they named among the keywords must really be in the new day.
      const cands = planCandidates(ctx.db, view.id)
      for (const k of (c.keywords ?? []).filter((x) => typeof x === 'string' && x.trim().length >= 2)) {
        if (!namedCandidates(cands, k).length || lists()[di]!.some((id) => matches(id, k))) continue
        const r = await putNamedPlace(ctx, view, di, k, lang)
        view = r.view
        if (!r.ok) notDone.push(r.line)
      }
      const places = lists()[di]!.map(nm)
      done.push(T[lang].regenerated(di + 1, places.join(' → ')))
    }
  }
  // A diet the data cannot serve is said, not hidden.
  if (state.brief.diet && (wide.length || card)) {
    const meals = view.plan.days.flatMap((d) => d.items.filter((i) => i.kind === 'meal' && (i as { suggestionId?: string | null }).suggestionId))
    const label = zh ? { vegetarian: '素食', vegan: '全素', halal: '清真' }[state.brief.diet] : state.brief.diet
    if (!meals.length) notDone.push(zh ? `${label}餐厅：OpenStreetMap 里附近没有标明「${label}」的餐厅，所以没有推荐餐厅，请到当地确认` : `${label} places to eat: none nearby is marked ${label} in OpenStreetMap, so none is suggested — check locally`)
    else done.push(zh ? `餐厅只选了标明「${label}」的地方（${meals.length} 餐）` : `Only places marked ${label} are suggested (${meals.length} meals)`)
  }
  if (!done.length && !notDone.length) return { text: zh ? '这次没有看出要改什么：可以说具体一点吗？比如「第 2 天去掉 X」。' : 'I could not tell what to change — could you say it more exactly, e.g. “remove X from day 2”?', card: null }
  const lines = [...done.map((x) => `✓ ${x}`), ...notDone.map((x) => `✗ ${x}`)]
  const planNow = planCard(view, lang)
  return { text: lines.join('\n'), card: planNow, ...(check ? { cards: [check, planNow] } : {}) }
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

/**
 * Countries the traveller named in their latest message that the trip did not have: they are the trip's
 * destination now. Cities of other countries are dropped; the old suggestions, places and plan too.
 */
export function applySaidCountries(state: ConversationState, said: string[]): boolean {
  const b = state.brief
  const have = briefCountries(b)
  if (!said.length || said.every((c) => have.includes(c))) return false
  state.brief = { ...b, countries: said, countryCode: said[0]!, cities: b.cities.filter((c) => !!c.countryCode && said.includes(c.countryCode)) }
  state.suggestions = []
  state.shown = []
  state.planId = null
  return true
}

export async function sendMessage(ctx: AppContext, id: string, text: string, uiLang: Lang): Promise<Conversation> {
  const conv = getConversation(ctx, id)
  // Reply in the language the traveller writes — and keep to it: a message of place names only does not
  // switch a Chinese conversation to English.
  const lang = conversationLang(text, uiLang, conv.messages.filter((m) => m.role === 'user').map((m) => m.text))
  const userMsg: ChatMessage = { id: randomUUID(), role: 'user', text: text.slice(0, 2000), createdAt: now() }
  conv.messages.push(userMsg)
  if (conv.messages.filter((m) => m.role === 'user').length === 1) conv.title = text.trim().slice(0, 40)
  // Stored at once: someone who leaves while the reply is made sees their message (and the progress) on return.
  conv.updatedAt = now()
  saveConversation(ctx, conv)

  const history: LlmMessage[] = conv.messages
    .slice(-9, -1)
    .filter((m) => !m.error)
    .map((m) => ({ role: m.role, content: m.text.slice(0, 500) }))
  let reply: ChatMessage
  setProgress(id, { stage: 'understand' })
  try {
    const plan = conv.state.planId ? safePlan(ctx, conv.state.planId) : null
    if (conv.state.planId && !plan) conv.state.planId = null
    // "我问的是澳洲" / "不对": the last answer was wrong — read the latest message again, admit it first.
    const correcting = isCorrection(userMsg.text)
    const placesBefore = briefCountries(conv.state.brief)
    const briefBefore: Brief = JSON.parse(JSON.stringify(conv.state.brief))
    const context = `Current brief: ${JSON.stringify(conv.state.brief)}\nLast city suggestions: ${conv.state.suggestions.map((s) => s.name).join(', ') || 'none'}\nCurrent plan:\n${planContext(plan, lang)}\nReply language: ${replyLanguage(lang)}${
      correcting ? '\nThe traveller says your last answer was WRONG. Take the destination, dates and wishes from their LATEST message (it wins over the brief and earlier turns); do not repeat the last answer.' : ''
    }`
    const u = await completeJson<Understanding>(ctx.fetcher, ctx.env, [
      { role: 'system', content: understandPrompt(localToday()) },
      { role: 'system', content: context },
      ...history,
      { role: 'user', content: userMsg.text },
    ], 1200, understandSchema)
    conv.state.brief = mergeBrief(conv.state.brief, u.brief)
    // Countries named in this very message are where the traveller wants to go now, whatever the model
    // kept from before ("先问首尔，再问七八月的澳洲和新西兰").
    applySaidCountries(conv.state, countriesInText(userMsg.text))
    // Singapore, Hong Kong, Macau: the country is the city — planned as one, never "place not found".
    for (const cc of conv.state.brief.countries ?? []) {
      if (!CITY_STATES.has(cc.toUpperCase()) || conv.state.brief.cities.some((c) => c.countryCode === cc)) continue
      const country = getCountry(cc)
      if (country) conv.state.brief = { ...conv.state.brief, cities: [...conv.state.brief.cities, { name: country.name.en, countryCode: cc, days: null, said: lang === 'zh' ? country.name.zh : country.name.en }] }
    }
    // "北京 3 天，想去长城和故宫": 长城 is a sight in Beijing, not a second city. A place named after a wish
    // word is dropped from the cities when another city they named remains ("想去东京和大阪" keeps both).
    {
      const sightWords = sightsInText(userMsg.text).map(foldName)
      const isSight = (n: string) => sightWords.includes(foldName(n))
      const saidList = (u.places_said ?? []).filter((p): p is string => typeof p === 'string')
      if (saidList.some((p) => !isSight(p)) && saidList.some(isSight)) u.places_said = saidList.filter((p) => !isSight(p))
      const cs = conv.state.brief.cities
      if (cs.some((c) => !isSight(c.said ?? c.name)) && cs.some((c) => isSight(c.said ?? c.name))) conv.state.brief = { ...conv.state.brief, cities: cs.filter((c) => !isSight(c.said ?? c.name)) }
    }
    // The answer to "which one do you mean?": that place, whatever the model made of a reply like "the country".
    let chosePlace = false
    if (conv.state.pendingPlace) {
      const pick = pickPlaceOption(userMsg.text, conv.state.pendingPlace.options)
      if (pick) {
        chosePlace = true
        const cc = pick.countryCode
        if (pick.placeType === 'country' && cc) conv.state.brief = { ...conv.state.brief, countryCode: cc, countries: [cc], cities: [] }
        else conv.state.brief = { ...conv.state.brief, ...(cc ? { countryCode: cc, countries: [cc] } : {}), cities: [{ name: pick.nameEn ?? pick.name, countryCode: cc, days: null, said: conv.state.pendingPlace.said }] }
        if (!['recommend', 'plan', 'suggest_cities'].includes(u.action)) u.action = 'recommend'
        u.places_said = []
      }
      conv.state.pendingPlace = null
    }
    // A new destination: the places recommended and the plan for the old one no longer apply.
    const placesAfter = briefCountries(conv.state.brief)
    if (placesBefore.length && placesAfter.length && !placesAfter.some((c) => placesBefore.includes(c))) {
      conv.state.suggestions = []
      conv.state.shown = []
      conv.state.planId = null
    }
    // What the traveller wrote plainly (dates, days, people, budget) is never lost to a model that skipped it.
    conv.state.brief = fillFromText(conv.state.brief, conv.messages.filter((m) => m.role === 'user').map((m) => m.text).reverse().join('\n'), localToday())
    // The model sometimes fills in today's date when the traveller never said when. Without any word
    // about dates in what they wrote, the start date stays unknown and the app asks for it.
    const userText = conv.messages.filter((m) => m.role === 'user').map((m) => m.text).join(' ')
    // Only wishes the traveller wrote in THIS conversation: what the season suggests is not theirs.
    if (conv.state.brief.experiences?.length) conv.state.brief = { ...conv.state.brief, experiences: ownWishes(conv.state.brief.experiences, userText) }
    if (/本地特色|当地特色|本地菜|当地菜|地道|当地美食|本地美食|local (food|dishes|cuisine)/i.test(userText) && !conv.state.brief.foodFocus) conv.state.brief = { ...conv.state.brief, foodFocus: true }
    // Said plainly in this message, it holds whatever the model kept: "我们是 3 个人" / "2大1小", "吃素",
    // "不想走太多路" (gentle days, nothing far out).
    {
      const said = peopleInText(userMsg.text)
      if (said) conv.state.brief = { ...conv.state.brief, travellers: said.total, ...(said.children !== null ? { children: said.children } : {}) }
      const diet = dietInText(userMsg.text)
      if (diet) conv.state.brief = { ...conv.state.brief, diet }
      if (lessWalkingInText(userMsg.text)) conv.state.brief = { ...conv.state.brief, lessWalking: true, pace: 'relaxed' }
      // "父亲对花生严重过敏", "坐轮椅": kept as facts the plan must respect.
      const noFoods = noFoodsInText(userMsg.text)
      if (noFoods.length) conv.state.brief = { ...conv.state.brief, noFoods: [...new Set([...(conv.state.brief.noFoods ?? []), ...noFoods])] }
      const allergies = allergiesInText(userMsg.text)
      if (allergies.length) conv.state.brief = { ...conv.state.brief, allergies: [...new Set([...(conv.state.brief.allergies ?? []), ...allergies])] }
      const mobility = mobilityInText(userMsg.text)
      if (mobility) conv.state.brief = { ...conv.state.brief, mobility }
      if (conv.state.brief.mobility) conv.state.brief = { ...conv.state.brief, lessWalking: true, pace: 'relaxed' }
      // "不要寺庙" / "不要去橘子洲": kept out of the plan, whatever the model wrote.
      const noKinds = avoidKindsInText(userMsg.text)
      if (noKinds.length) conv.state.brief = { ...conv.state.brief, avoidKinds: [...new Set([...(conv.state.brief.avoidKinds ?? []), ...noKinds])] }
      const noPlaces = avoidPlacesInText(userMsg.text)
      if (noPlaces.length) conv.state.brief = { ...conv.state.brief, avoidPlaces: [...new Set([...(conv.state.brief.avoidPlaces ?? []), ...noPlaces])] }
      // "坐火车去", "by train": between cities by rail, never a drive time.
      if (trainInText(userMsg.text)) conv.state.brief = { ...conv.state.brief, transport: 'train' }
      // "RM3000" is ringgit whatever the destination's currency ("bajet RM2000" too).
      const money = moneyInText(userMsg.text)
      if (money) conv.state.brief = { ...conv.state.brief, budget: money.amount, currency: money.currency }
      // "10:00 到、20:00 飞、含机票、从吉隆坡出发": the flights as they wrote them.
      const fl = flightsInText(userMsg.text)
      conv.state.brief = {
        ...conv.state.brief,
        ...(fl.arriveAt ? { arriveAt: fl.arriveAt } : {}),
        ...(fl.leaveAt ? { leaveAt: fl.leaveAt } : {}),
        ...(fl.origin && !conv.state.brief.origin ? { origin: fl.origin } : {}),
        ...(fl.withFlights !== undefined ? { budgetIncludesFlights: fl.withFlights } : {}),
      }
      const pace = paceInText(userMsg.text)
      if (pace) conv.state.brief = { ...conv.state.brief, pace }
      // "明天出发": tomorrow is counted from today here, not guessed.
      const rel = relativeDayInText(userMsg.text, localToday())
      if (rel && /出发|走|去|leave|go|start|berangkat/i.test(userMsg.text)) {
        const days = conv.state.brief.days ?? (conv.state.brief.startDate && conv.state.brief.endDate ? datesBetween(conv.state.brief.startDate, conv.state.brief.endDate).length : null)
        conv.state.brief = { ...conv.state.brief, startDate: rel, endDate: days ? addDays(rel, days - 1) : null }
      }
      if (conv.state.brief.children && !conv.state.brief.audience) conv.state.brief = { ...conv.state.brief, audience: 'family' }
    }
    // "吉隆坡 → … → 吉隆坡": home is where the route starts and ends.
    const route = routeInText(userMsg.text)
    if (route?.origin && !conv.state.brief.origin) conv.state.brief = { ...conv.state.brief, origin: route.origin }
    // "人少一点" / "avoid crowds" is a wish for quieter places even when the model leaves it out.
    if (!conv.state.brief.popularity && wantsFewerCrowds(userMsg.text)) conv.state.brief = { ...conv.state.brief, popularity: 'offbeat' }
    // "住宿也帮我安排" / "find us hotels": suggest a real place to stay per city.
    if (wantsStays(userMsg.text)) conv.state.brief = { ...conv.state.brief, stays: true }
    // Cities written in the message but missing from the model's brief.
    if ((conv.state.brief.countries ?? []).length && ['recommend', 'plan', 'suggest_cities', 'ask'].includes(u.action)) {
      const have = conv.state.brief.cities
      const named = (await namedCitiesInText(ctx, conv.state.brief.countries ?? [], userMsg.text)).filter(
        (n) => !have.some((h) => foldName(h.name) === foldName(n.name)),
      )
      if (named.length) {
        // Keep the traveller's order: the model's cities first only when it already had some.
        conv.state.brief = { ...conv.state.brief, cities: [...have, ...named].slice(0, MAX_PLAN_CITIES) }
        if (u.action === 'suggest_cities') u.action = 'recommend'
      }
    }
    // A place the traveller wrote is never swapped for another: "槟城" with no city in the brief once became
    // Melaka. Each place they named (as the model lists them) is looked up — a state or island is planned
    // from its capital, said so — and one not found is asked about instead of choosing for them.
    let placeNotFound: string | null = null
    const placeNotes: string[] = []
    // Said up front, before any lookup: more cities (or countries) than days cannot be planned
    // ("1 天玩东京、巴黎、纽约" once took 412 seconds to say so).
    let tooMany: string | null = null
    {
      const b0 = conv.state.brief
      const days = b0.days ?? (b0.startDate && b0.endDate ? datesBetween(b0.startDate, b0.endDate).length : null)
      const places = Math.max(b0.cities.length, (b0.countries ?? []).length, (u.places_said ?? []).length)
      if (days && places > days && ['recommend', 'plan', 'suggest_cities'].includes(u.action)) tooMany = T[lang].tooManyPlaces(days, places)
    }
    if (!tooMany && !chosePlace && ['recommend', 'plan', 'suggest_cities'].includes(u.action) && conv.state.brief.cities.length === 0) {
      const fromModel = (u.places_said ?? []).filter((p): p is string => typeof p === 'string' && p.trim().length >= 2).map((p) => p.trim())
      // The model does not always list them: what the message itself reads as a place is tried too (but only
      // a place the model named is asked about when it cannot be found — the words are only a guess).
      const fromWords = placeWordsInText(userMsg.text)
      const avoidWords = (conv.state.brief.avoidPlaces ?? []).map(foldName)
      const all = [...new Set([...fromModel, ...fromWords])]
      // "Paris, Texas" is one place: "Texas" (or "Paris") written inside it is not another stop.
      const inside = (p: string) => all.some((q) => q !== p && /[,，]/.test(q) && foldName(q).includes(foldName(p)))
      const said = all.filter((p) => !countriesInText(p).length && !inside(p) && !avoidWords.some((a) => a && (foldName(p).includes(a) || a.includes(foldName(p))))).slice(0, 4)
      const found: CityStop[] = []
      const regionStops = new Set<CityStop>()
      const regionNotes = new Map<CityStop, string>()
      for (const p of said) {
        let c = await resolveCity(ctx, p, cityScope({ countryCode: null }, conv.state.brief), lang, conv.state.suggestions).catch(() => null)
        // "沙巴亚庇" written as one word: the city at its end (亚庇), else at its start.
        if (!c && /^[\u4e00-\u9fff]{4,}$/.test(p)) {
          const known = [...Array(p.length - 3).keys()].map((k) => p.slice(k + 2)).find((tail) => ZH_ALIASES[tail])
          const tries = [...new Set([known, p.slice(-2), p.slice(-3), p.slice(0, 2), p.slice(0, 3)].filter((x): x is string => !!x && x.length >= 2))]
          for (const part of tries) {
            c = await resolveCity(ctx, part, cityScope({ countryCode: null }, conv.state.brief), lang, conv.state.suggestions).catch(() => null)
            if (c) break
          }
        }
        if (!c) {
          if (fromModel.includes(p)) placeNotFound ??= p
          continue
        }
        if (found.some((f) => foldName(f.name) === foldName(c.nameEn ?? c.name))) continue
        const stop: CityStop = { name: c.nameEn ?? c.name, countryCode: c.countryCode, days: null, said: p }
        found.push(stop)
        if (fromRegion.has(c)) {
          regionStops.add(stop)
          regionNotes.set(stop, T[lang].placeAs(p, c.name))
        }
      }
      // "沙巴亚庇": a city named inside the region is the base; the region itself is not another stop.
      const byRegion = new Set(found.filter((f) => regionStops.has(f)))
      const kept = found.filter((f) => !byRegion.has(f) || !found.some((g) => g !== f && !byRegion.has(g) && g.countryCode === f.countryCode))
      found.splice(0, found.length, ...kept)
      for (const f of found) if (regionNotes.has(f)) placeNotes.push(regionNotes.get(f)!)
      if (found.length && !placeNotFound) {
        conv.state.brief = { ...conv.state.brief, cities: found }
        if (u.action === 'suggest_cities') u.action = 'recommend'
      }
    }
    // A name two well-known places share (Córdoba in Spain and Argentina, Georgia the country and the US
    // state) and no country said: asked, not guessed.
    let whichPlace: string | null = null
    // "Georgia" with nothing else to tell: the country or the US state — asked, whatever the country list says.
    if (!chosePlace && /\bgeorgia\b/i.test(userMsg.text) && !/tbilisi|batumi|kakheti|atlanta|savannah|\bcountry\b|\bstate\b|\bus\b|\busa\b|美国|格鲁吉亚|佐治亚|第比利斯|亚特兰大/i.test(userMsg.text) && !briefBefore.cities.length && !conv.state.planId) {
      const opts: PlaceOption[] = [
        { label: lang === 'zh' ? '格鲁吉亚（高加索的国家）' : 'Georgia, the country', name: 'Georgia', nameEn: 'Georgia', countryCode: 'GE', placeType: 'country' },
        { label: lang === 'zh' ? '美国佐治亚州' : 'Georgia, the US state', name: 'Georgia', nameEn: 'Georgia', countryCode: 'US', placeType: 'state' },
      ]
      whichPlace = T[lang].whichPlace('Georgia', opts.map((o) => o.label))
      conv.state.pendingPlace = { said: 'Georgia', options: opts }
      conv.state.brief = { ...conv.state.brief, countries: (conv.state.brief.countries ?? []).filter((c) => c !== 'GE'), countryCode: conv.state.brief.countryCode === 'GE' ? null : conv.state.brief.countryCode, cities: [] }
    }
    if (!whichPlace && !chosePlace && ['recommend', 'plan', 'suggest_cities'].includes(u.action) && !(briefBefore.countries ?? []).length && !briefBefore.cities.length && !countriesInText(userMsg.text).length) {
      const said = [...new Set([...(u.places_said ?? []), ...placeWordsInText(userMsg.text)])].filter((p): p is string => typeof p === 'string' && p.trim().length >= 2 && !/[,，]/.test(p)).slice(0, 3)
      for (const p of said) {
        // A name with a known meaning here (乔治敦 → George Town, Penang) is not asked about.
        if (ZH_ALIASES[p.trim()]) continue
        const opts = await placeChoices(ctx, p, lang).catch(() => [] as PlaceOption[])
        // "沙巴亚庇": another place they named is in one of the countries — that is the one.
        const others = conv.state.brief.cities.filter((c) => c.said !== p)
        if (others.some((c) => opts.some((o) => o.countryCode && o.countryCode === c.countryCode))) continue
        if (opts.length >= 2) {
          whichPlace = T[lang].whichPlace(p, placeChoiceLabels(opts))
          conv.state.pendingPlace = { said: p, options: opts }
          break
        }
      }
    }
    const today = localToday()
    // Dates the app assumed earlier are not the model's guess.
    const guessedDates = Boolean(conv.state.brief.startDate) && conv.state.brief.startDate !== conv.state.assumedStart && !mentionsDate(userText)
    if (guessedDates) conv.state.brief = { ...conv.state.brief, startDate: null, endDate: null }
    const rawLead = typeof u.reply === 'string' ? u.reply.trim().slice(0, 1600) : ''
    // A lead-in in the wrong language is dropped (the action's own text, in the right language, follows).
    let lead = rawLead && (inLanguage(rawLead, lang) || u.action === 'ask' || u.action === 'answer') ? rawLead : ''
    const asked = new Set<FollowUp>(conv.state.asked ?? (conv.state.askedLogistics ? ['flights', 'pace'] : []))
    const hasPlace = (b: Brief) => Boolean(b.countryCode || b.cities.length || (b.countries ?? []).length)
    // Give first, ask later: with a destination known, a turn is never only questions.
    if (u.action === 'ask' && hasPlace(conv.state.brief) && !conv.state.planId) {
      u.action = 'recommend'
      lead = ''
    }
    const notes: TimeNote[] = []
    const assumptions: string[] = [...placeNotes]
    let pastYear: { said: string; assumed: string } | null = null
    // A date already past: plan the next time it comes round, say so at the top, and ask once.
    const b1 = conv.state.brief
    if (b1.startDate && b1.startDate < today) {
      const start = nextOccurrence(b1.startDate, today)
      const shift = datesBetween(b1.startDate, start).length - 1
      pastYear = { said: b1.startDate, assumed: start }
      notes.push({ kind: 'date_past', said: b1.startDate, assumed: start })
      conv.state.brief = { ...b1, startDate: start, endDate: b1.endDate ? addDays(b1.endDate, shift) : null }
      if (conv.state.assumedStart === b1.startDate) conv.state.assumedStart = start
    }
    // "12/20 是航班日、1/3 是回国日": both days stay in the trip, without sightseeing; the days left to
    // see things are counted again and a shortfall is said first.
    {
      const b3 = conv.state.brief
      const said = travelDaysInText(conv.messages.filter((m) => m.role === 'user').map((m) => m.text).reverse().join('\n'), b3.startDate, today)
      const out = said.out ?? b3.flightOutDate ?? null
      const home = said.home ?? b3.homeDate ?? null
      if (out || home) {
        if (conv.state.wantDays == null && b3.days) conv.state.wantDays = b3.days
        const start = out ?? b3.startDate
        const end = home ?? b3.endDate ?? (start && b3.days ? addDays(start, b3.days - 1) : null)
        if (start && end && end > start) {
          conv.state.brief = { ...b3, flightOutDate: out, homeDate: home, startDate: start, endDate: end, days: datesBetween(start, end).length }
          if (conv.state.assumedStart && conv.state.assumedStart !== start) conv.state.assumedStart = null
        }
      }
    }
    // Planning without dates: assume them and say so (asked once; never blocks the plan).
    let datesAssumed = false
    if (u.action === 'plan' && hasPlace(conv.state.brief) && (!conv.state.brief.startDate || !conv.state.brief.endDate)) {
      const b2 = conv.state.brief
      const start = b2.startDate ?? assumedStart(b2.months ?? [], today, userText)
      const perCity = b2.cities.reduce((n, c) => n + (c.days ?? 0), 0)
      const days = b2.days ?? (perCity || Math.max(3, 3 * Math.max(1, b2.cities.length, (b2.countries ?? []).length)))
      conv.state.brief = { ...b2, startDate: start, endDate: addDays(start, days - 1), days }
      conv.state.assumedStart = start
      datesAssumed = true
      assumptions.push(T[lang].assumedDates(start, days))
    } else if (u.action === 'plan' && conv.state.assumedStart && conv.state.brief.startDate === conv.state.assumedStart) {
      assumptions.push(T[lang].assumedDates(conv.state.assumedStart, conv.state.brief.days ?? 0))
      datesAssumed = true
    }
    const b0 = conv.state.brief
    if (u.action === 'plan' && b0.startDate && b0.endDate && (b0.flightOutDate || b0.homeDate)) {
      const all = datesBetween(b0.startDate, b0.endDate)
      const play = all.filter((d) => d !== b0.flightOutDate && d !== b0.homeDate)
      notes.push({ kind: 'travel_days', out: b0.flightOutDate ?? null, home: b0.homeDate ?? null })
      const want = conv.state.wantDays ?? null
      if (want && play.length && want > play.length) notes.push({ kind: 'days_short', want, have: play.length, from: play[0]!, to: play[play.length - 1]! })
    }
    if (u.action === 'plan') {
      if (b0.budget && b0.budgetIncludesFlights == null) assumptions.push(T[lang].assumedNoFlights)
      if (!b0.travellers) assumptions.push(T[lang].assumedTravellers)
      if (!b0.arriveAt && !b0.leaveAt && !b0.edgeDays) assumptions.push(T[lang].assumedHalfDays)
      if (!b0.pace) assumptions.push(T[lang].assumedPace)
    }
    // A change to one day of the plan there is ("第2天换成黑风洞") is a change, not a new plan or a chat.
    if (conv.state.planId && dayPlaceEditsInText(userMsg.text).length && ['plan', 'recommend', 'answer', 'ask'].includes(u.action)) u.action = 'modify'
    let result: { text: string; card: Card | null; cards?: Card[] } = { text: '', card: null }
    if (tooMany) {
      result = { text: tooMany, card: null }
      lead = ''
    } else if (whichPlace) {
      // Asking which one comes before "not found" (Georgia, the country, is not a city).
      result = { text: whichPlace, card: null }
      lead = ''
    } else if (placeNotFound) {
      result = { text: T[lang].cityNotFound(placeNotFound), card: null }
      lead = ''
    } else if (u.action === 'suggest_cities') result = await suggestCities(ctx, conv.state, toStops(u.consider_cities ?? []).map((c) => c.name), lang, history)
    else if (u.action === 'recommend') {
      setProgress(id, { stage: 'places' })
      result = await recommendPlaces(ctx, conv.state, u, lang, notes, lastPlaces(conv))
    }
    else if (u.action === 'plan') result = await buildPlan(ctx, conv.state, u.chosen_cities ?? [], lang, history, ownerOf(ctx, conv.id), { notes, assumptions, userText, onProgress: (p) => setProgress(id, p) })
    else if (u.action === 'modify') {
      // "第2天换成黑风洞": that place into that day, whatever the model made of it.
      const named = dayPlaceEditsInText(userMsg.text)
      if (named.length) {
        const same = (c: PlanChange, n: { day: number; place: string }) => (c.day ?? 0) === n.day && (c.op === 'add_places' || c.op === 'regenerate_day')
        const rest = (u.changes ?? []).filter((c) => !named.some((n) => same(c, n)))
        u.changes = [...rest, ...named.map((n) => ({ op: 'add_places', day: n.day, place: n.place }) as PlanChange)]
      }
      result = await modifyPlan(ctx, conv.state, u, lang, history, ownerOf(ctx, conv.id), briefBefore)
    }
    // Planning and changes speak for themselves: the model's lead-in was written before the app tried, so it
    // could promise a plan that then failed ("正在为您生成…" above "没有找到…"). Only the app's own text is shown.
    // "萨里塞尔卡去了哪里": a question about the plan is answered before the plan is shown again.
    const asksAboutPlan = (u.action === 'plan' || u.action === 'modify') && /[?？]|为什么|怎么|哪里|去哪|没有了|不见了|\bwhy\b|\bwhere\b|how come/i.test(userMsg.text)
    let body = (u.action === 'plan' || u.action === 'modify' || u.action === 'recommend' ? [asksAboutPlan ? lead : '', result.text || lead] : [lead, result.text])
      .filter(Boolean)
      .filter((x, i, a) => a.indexOf(x) === i)
      .join('\n\n')
    if (correcting && body) body = `${T[lang].sorry}\n\n${body}`
    // Safety, written by the app (not the model) and kept whatever the model wrote: the official advisory
    // for a dangerous country, the allergy, and that nothing here is checked for wheelchair access.
    if (body && ['recommend', 'plan', 'modify', 'suggest_cities'].includes(u.action)) {
      const b2 = conv.state.brief
      const split = (x: string) => x.split(/(?<=[。！？!?\n]|\. )/)
      if (b2.allergies?.length || b2.noFoods?.length) body = split(body).filter((x) => freeOfAllergens(x, [...(b2.allergies ?? []), ...(b2.noFoods ?? [])])).join('').trim()
      if (b2.mobility) body = split(body).filter((x) => !/无障碍|accessible|wheelchair[- ]friendly|barrier[- ]free/i.test(x)).join('').trim()
      const head: string[] = []
      const codes = [...new Set([...(b2.countries ?? []), b2.countryCode ?? '', ...b2.cities.map((c) => c.countryCode ?? '')].filter((x) => /^[A-Z]{2}$/.test(x)))]
      if (codes.length) {
        try {
          for (const a of await seriousAdvisories(ctx.fetcher, codes)) head.push(T[lang].advisory(a.country, a.level, a.url))
        } catch {
          // the source is down: nothing is said rather than something unchecked
        }
      }
      const tail: string[] = []
      if (b2.allergies?.length) tail.push(T[lang].allergyNote(b2.allergies))
      if (b2.mobility) tail.push(T[lang].mobilityNote(b2.mobility))
      body = [...head, body, ...tail].filter(Boolean).join('\n\n')
    }
    // At most one question, after the results, never one asked before.
    const worked = Boolean(result.card || result.cards?.length)
    if (body && (worked || u.action === 'recommend')) {
      const next = nextFollowUp(u.action, conv.state.brief, asked, { pastYear: !!pastYear, datesAssumed })
      if (next) {
        body += `\n\n${followUpText(next, lang, pastYear, conv.state.brief)}`
        asked.add(next)
      }
    }
    conv.state.asked = [...asked]
    const cards = result.cards ?? (result.card ? [result.card] : undefined)
    reply = body
      ? { id: randomUUID(), role: 'assistant', text: body, createdAt: now(), cards }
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
  progress.delete(id)
  conv.messages.push(reply)
  conv.updatedAt = now()
  saveConversation(ctx, conv)
  return conv
}

function lastPlaces(conv: Conversation): PlacesCard | null {
  for (const m of [...conv.messages].reverse()) {
    const c = m.cards?.find((x): x is PlacesCard => x.type === 'places')
    if (c) return c
  }
  return null
}

const ZH_NUM: Record<string, number> = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }
const num = (x: string) => (/^\d+$/.test(x) ? Number(x) : (ZH_NUM[x] ?? NaN))
const CURRENCY_WORDS: Array<[RegExp, string]> = [
  [/马币|令吉|林吉特|\bMYR\b|\bRM\b|ringgit/i, 'MYR'],
  [/人民币|\bCNY\b|\bRMB\b/i, 'CNY'],
  [/美元|美金|\bUSD\b|dollars?/i, 'USD'],
  [/日元|日币|円|\bJPY\b|\byen\b/i, 'JPY'],
  [/韩元|\bKRW\b|\bwon\b/i, 'KRW'],
  [/欧元|\bEUR\b|euros?/i, 'EUR'],
  [/新币|新加坡元|\bSGD\b/i, 'SGD'],
  [/港币|\bHKD\b/i, 'HKD'],
  [/泰铢|\bTHB\b|baht/i, 'THB'],
]
const MONTHS_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * The basics the traveller wrote plainly, read from their own words when the model left them out:
 * the start date ("12月20日", "20 December"), the length ("各7天" across two countries = 14, "玩5天"),
 * how many people ("3个人"), and the budget ("预算每人12000马币"). Only fills what is still unknown.
 */
export function fillFromText(b: Brief, text: string, today: string): Brief {
  const out: Brief = { ...b }
  if (!out.startDate) {
    const zh = text.match(/(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/)
    const en = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i)
    const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
    let y: number | null = null, m: number | null = null, d: number | null = null
    if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    else if (zh) [y, m, d] = [zh[1] ? Number(zh[1]) : null, Number(zh[2]), Number(zh[3])]
    else if (en) [m, d] = en[1] ? [MONTHS_EN.indexOf(en[2]!.toLowerCase()) + 1, Number(en[1])] : [MONTHS_EN.indexOf(en[3]!.toLowerCase()) + 1, Number(en[4])]
    if (m && d && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const md = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      // No year said: the next time it comes — unless it was only just now (then the app asks about the year).
      const thisYear = `${today.slice(0, 4)}-${md}`
      const recent = thisYear < today && datesBetween(thisYear, today).length <= 60
      const date = y ? `${y}-${md}` : recent ? thisYear : nextOccurrence(thisYear, today)
      if (isoDate(date)) out.startDate = date
    }
  }
  if (!out.months?.length && !out.startDate) {
    const zhm = text.match(/(十[一二]?|[一二三四五六七八九]{1,3})\s*月(?!\s*[\d一二三四五六七八九十]+\s*[日号])/)
    const dm = text.match(/(\d{1,2})\s*(?:[、,和到至~-]\s*(\d{1,2})\s*)?月(?!\s*\d)/)
    let ms: number[] = []
    if (zhm) ms = zhm[1]!.startsWith('十') ? [zhm[1] === '十' ? 10 : zhm[1] === '十一' ? 11 : 12] : [...zhm[1]!].map((c) => ZH_NUM[c]!).filter(Boolean)
    else if (dm) ms = [Number(dm[1]), ...(dm[2] ? [Number(dm[2])] : [])]
    ms = ms.filter((x) => x >= 1 && x <= 12)
    if (ms.length) out.months = [...new Set(ms)]
  }
  if (!out.days) {
    const places = Math.max(out.cities.length, (out.countries ?? []).length, 1)
    const each = text.match(/各\s*(\d+|[一两二三四五六七八九十])\s*天/)
    const total = text.match(/(?:玩|待|去|共|一共|行程)?\s*(\d+|[一两二三四五六七八九十])\s*天/) ?? text.match(/\b(\d+)\s*(?:days?|nights?)\b/i)
    const n = each ? num(each[1]!) * places : total ? num(total[1]!) : NaN
    if (n >= 1 && n <= MAX_PLAN_DAYS) out.days = n
  }
  if (!out.travellers) {
    const t = text.match(/(?<![每人均])(\d+|[两二三四五六七八九十])\s*(?:个|位)?\s*(?:人|大人|成人)(?!民)/) ?? text.match(/\b(\d+)\s*(?:people|persons|adults|travellers|travelers|of us)\b/i)
    const n = t ? num(t[1]!) : NaN
    if (n >= 1 && n <= 100) out.travellers = n
  }
  if (!out.budget) {
    const m = text.match(/(?:预算|budget)[^\d\n]{0,12}(\d[\d,，]*(?:\.\d+)?)\s*(万|k\b)?/i)
    if (m) {
      const amount = Number(m[1]!.replace(/[,，]/g, '')) * (m[2] === '万' ? 10000 : m[2] ? 1000 : 1)
      if (amount > 0) {
        out.budget = amount
        const near = text.slice(Math.max(0, m.index! - 12), m.index! + m[0].length + 16)
        if (!out.budgetBasis) out.budgetBasis = /每人|每个人|一个人|人均|each|per person|a head/i.test(near) ? 'per_person' : /一共|总共|总预算|in total|altogether/i.test(near) ? 'total' : null
        if (!out.currency) out.currency = CURRENCY_WORDS.find(([re]) => re.test(near))?.[1] ?? null
      }
    }
  }
  if (out.startDate && out.days && (!out.endDate || out.endDate < out.startDate)) out.endDate = addDays(out.startDate, out.days - 1)
  return out
}

/**
 * Cities the traveller wrote ("首尔和东京") when the model left "cities" empty: the country's most
 * populous cities on Wikidata whose Chinese or English name appears in their own words, in that order.
 */
export async function namedCitiesInText(ctx: AppContext, countries: string[], text: string): Promise<CityStop[]> {
  const found: Array<{ at: number; stop: CityStop }> = []
  const lower = text.toLowerCase()
  for (const cc of countries.slice(0, 4)) {
    let list: Awaited<ReturnType<typeof getPopularCities>>['cities'] = []
    try {
      list = (await getPopularCities(ctx.fetcher, cc, 40)).cities
    } catch {
      continue
    }
    for (const c of list) {
      // "东京都" / "首尔特别市" / "Tokyo Metropolis" are written "东京" / "首尔" / "Tokyo".
      const names = [c.name.zh, c.name.en].filter((n): n is string => !!n).flatMap((n) => [n, bare(n)]).filter((n) => n.length >= 2)
      const hits = names.map((n) => lower.indexOf(n.toLowerCase())).filter((i) => i >= 0)
      if (hits.length && !found.some((f) => f.stop.name === (c.name.en ?? c.name.zh))) found.push({ at: Math.min(...hits), stop: { name: (c.name.en ?? c.name.zh)!, countryCode: cc, days: null } })
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.stop).slice(0, MAX_PLAN_CITIES)
}

/** A start date to assume: the 1st of the first month they named (next time it comes), else a month from today. */
export function assumedStart(months: number[], today: string, text = ''): string {
  // "6月中" / "mid-June" → the 15th, "月底" / "下旬" / "end of" → the 21st, else the 1st.
  const day = /月中|中旬|\bmid[- ]/i.test(text) ? '15' : /月底|下旬|月末|\b(end|late) (of )?[a-z]/i.test(text) ? '21' : '01'
  if (months.length) return nextOccurrence(`${today.slice(0, 4)}-${String(months[0]).padStart(2, '0')}-${day}`, today)
  return addDays(today, 30)
}

/**
 * The one question after a turn's results, most important first: a past date's year, the dates when they
 * were assumed, whether the budget includes flights, flight times, pace. Never one asked before.
 */
export function nextFollowUp(action: Understanding['action'], b: Brief, asked: Set<FollowUp>, f: { pastYear: boolean; datesAssumed: boolean }): FollowUp | null {
  const order: Array<[FollowUp, boolean]> = [
    ['year', f.pastYear],
    ['dates', f.datesAssumed || (action === 'recommend' && !b.startDate)],
    ['flights_in_budget', action === 'plan' && !!b.budget && b.budgetIncludesFlights == null],
    ['flights', action === 'plan' && !b.origin && !b.arriveAt && !b.leaveAt && !b.edgeDays],
    ['pace', action === 'plan' && !b.pace],
  ]
  return order.find(([k, due]) => due && !asked.has(k))?.[0] ?? null
}

function followUpText(k: FollowUp, lang: Lang, past: { said: string; assumed: string } | null, b?: Brief): string {
  const t = T[lang]
  if (k === 'year' && past) return t.qYear(past.said, past.assumed)
  // The length is known ("首尔 2–3 天"): only ask when.
  if (k === 'dates') return b?.days ? t.qWhen : t.qDates
  if (k === 'flights_in_budget') return t.qFlightsInBudget
  if (k === 'flights') return t.qFlights
  return t.qPace
}

/** Whether the traveller said anything about when (a date, a month, "next week", a holiday …). */
export function mentionsDate(text: string): boolean {
  return /\d{1,2}\s*(月|号|日)|\d{4}[-/年]\d{1,2}|\b\d{1,2}[/.]\d{1,2}\b|[一二三四五六七八九十]{1,2}月|今天|明天|后天|大后天|下周|下星期|下个?月|这周|本周|这个?月|周末|星期|礼拜|过年|春节|新年|元旦|圣诞|开斋|国庆|假期|寒假|暑假|今年|明年|\b(today|tomorrow|tonight|weekend|next|this (week|month)|christmas|new year|holiday|vacation|summer|winter|spring|autumn|fall)\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b|\b\d{1,2}(st|nd|rd|th)\b|\b(mac|mei|ogos|okt|oktober|dis|disember|julai|januari|februari|esok|lusa|minggu depan|bulan depan|cuti)\b|\b20\d\d\b/i.test(text)
}

function safePlan(ctx: AppContext, id: string): PlanView | null {
  try {
    return getPlan(ctx.db, id)
  } catch {
    return null
  }
}
