import { randomUUID } from 'node:crypto'
import type { DB } from '../db/index.js'
import { AppError, ProviderError } from '../lib/errors.js'
import type { ProviderFetcher } from '../providers/fetcher.js'
import { createActivity, createTrip, deleteTrip, MAX_TRIP_DAYS, updateDayNotes } from '../repos/trips.js'
import type { ActivityInput } from '../repos/trips.js'
import { datesBetween, dayStartMin, daylightOrder, engines, ruleEngine, scoreCandidate } from './ruleEngine.js'
import type { Candidate, DayWarning, MealItem, Plan, PlanDay, PlanInput, PlanItem, Transfer, TravelLookup, VisitItem, Weather } from './types.js'
import { haversineKm } from './geo.js'
import { forecastFor } from './weather.js'
import { attachImages, fetchCandidates } from './wikidataSource.js'
import { fetchFoodCandidates, fetchFoodNearDays } from './geoapifyFood.js'
import { routeBetween, routeMatrix } from '../services/routing.js'
import { orderDay } from './ruleEngine.js'

type Row = { id: string; engine: string; input: string; candidates: string; plan: string; trip_id: string | null; created_at: string; updated_at: string }

/** How many not-yet-used places are offered for manual adding. */
const ALTERNATIVES = 30

export type PlanView = {
  id: string
  engine: { id: string; version: number; kind: 'rule-based' }
  input: PlanInput
  plan: Plan
  /** Places used in the plan plus the best unused ones, keyed by Wikidata QID. */
  places: Record<string, Candidate>
  alternatives: string[]
  candidateCount: number
  tripId: string | null
  createdAt: string
  updatedAt: string
}

function usedIds(plan: Plan): Set<string> {
  const s = new Set<string>()
  for (const d of plan.days)
    for (const i of d.items) {
      if (i.kind === 'visit') s.add(i.candidateId)
      if (i.kind === 'meal' && i.suggestionId) s.add(i.suggestionId)
    }
  return s
}

function alternativesOf(input: PlanInput, candidates: Candidate[], plan: Plan): string[] {
  const used = usedIds(plan)
  return candidates
    .filter((c) => !c.mealOnly && !used.has(c.id))
    .sort((a, b) => scoreCandidate(b, input) - scoreCandidate(a, input))
    .slice(0, ALTERNATIVES)
    .map((c) => c.id)
}

function toView(row: Row): PlanView {
  const input = JSON.parse(row.input) as PlanInput
  const candidates = JSON.parse(row.candidates) as Candidate[]
  const plan = JSON.parse(row.plan) as Plan
  const alternatives = alternativesOf(input, candidates, plan)
  const keep = new Set([...usedIds(plan), ...alternatives])
  return {
    id: row.id,
    engine: { id: plan.engine.id, version: plan.engine.version, kind: 'rule-based' },
    input,
    plan,
    places: Object.fromEntries(candidates.filter((c) => keep.has(c.id)).map((c) => [c.id, c])),
    alternatives,
    candidateCount: candidates.filter((c) => !c.mealOnly).length,
    tripId: row.trip_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function getRow(db: DB, id: string): Row {
  const r = db.prepare('SELECT * FROM planner_plans WHERE id = ?').get(id) as Row | undefined
  if (!r) throw new AppError(404, 'plan_not_found', 'Plan not found')
  return { ...r }
}

async function withImages(fetcher: ProviderFetcher, input: PlanInput, candidates: Candidate[], plan: Plan) {
  await attachImages(fetcher, candidates, [...usedIds(plan), ...alternativesOf(input, candidates, plan)])
}

function save(db: DB, row: Omit<Row, 'created_at' | 'updated_at'> & { created_at?: string }) {
  const t = new Date().toISOString()
  db.prepare(
    `INSERT INTO planner_plans (id, engine, input, candidates, plan, trip_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET input = excluded.input, candidates = excluded.candidates, plan = excluded.plan, trip_id = excluded.trip_id, updated_at = excluded.updated_at`,
  ).run(row.id, row.engine, row.input, row.candidates, row.plan, row.trip_id, row.created_at ?? t, t)
}

export type CreateOptions = {
  /** Lets the AI assistant pick "must include" places from the real candidates of each city. */
  selectBoost?: (segment: PlanInput, candidates: Candidate[]) => Promise<string[]>
  /** The person the plan belongs to. */
  userId?: string
}

async function candidatesFor(fetcher: ProviderFetcher, input: PlanInput): Promise<Candidate[]> {
  try {
    return await fetchCandidates(fetcher, input)
  } catch (e) {
    // Wikidata throttles bursts; one patient retry usually succeeds (finished searches are cached).
    if (!(e instanceof ProviderError && e.code === 'provider_rate_limited')) throw e
    await new Promise((r) => setTimeout(r, 15_000))
    return fetchCandidates(fetcher, input)
  }
}

function segmentsOf(input: PlanInput) {
  return input.segments?.length ? input.segments : [{ destination: input.destination, startDate: input.startDate, endDate: input.endDate }]
}

function subInput(input: PlanInput, seg: ReturnType<typeof segmentsOf>[number]): PlanInput {
  return { ...input, destination: seg.destination, startDate: seg.startDate, endDate: seg.endDate, segments: undefined }
}

/** Engine output for one city knows nothing about other cities: put back segment numbers and transfer warnings. */
function restoreSegments(before: Plan, after: Plan): Plan {
  return {
    ...after,
    days: after.days.map((d, i) => {
      const seg = before.days[i]?.segment
      if (seg === undefined) return d
      const first = i > 0 && before.days[i - 1]?.segment !== seg
      const warnings = first && !d.warnings.includes('city_transfer') ? ['city_transfer' as const, ...d.warnings] : d.warnings
      return { ...d, segment: seg, warnings }
    }),
  }
}

/**
 * Re-pick meals for some days once more restaurants are known (visits stay exactly as they are).
 * Warnings the engine set when it trimmed a day are kept.
 */
async function withLocalFood(fetcher: ProviderFetcher, input: PlanInput, candidates: Candidate[], plan: Plan, dayIndices?: number[]): Promise<Plan> {
  const extra = await fetchFoodNearDays(fetcher, plan, candidates, dayIndices)
  if (extra.length === 0) return plan
  candidates.push(...extra)
  const idx = dayIndices ?? plan.days.map((_, i) => i)
  const visits = (d: Plan['days'][number]) => d.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId)
  const sub: Plan = { ...plan, days: idx.map((i) => plan.days[i]) }
  const redone = ruleEngine.reschedule(input, candidates, sub, sub.days.map(visits))
  const days = [...plan.days]
  idx.forEach((orig, k) => {
    const before = plan.days[orig]
    const keep: DayWarning[] = before.warnings.filter((w) => w === 'trimmed' || w === 'city_transfer' || w === 'after_dark' || w === 'empty_city')
    const d = redone.days[k]
    days[orig] = { ...d, segment: before.segment, warnings: [...keep, ...d.warnings.filter((w) => !keep.includes(w))] }
    if (!days[orig].transfer) delete days[orig].transfer
  })
  return { ...plan, days }
}

/**
 * Use real road travel: for each day, one route matrix (Geoapify) between its stops; reorder the
 * stops by travel time (unless the user set the order) and reschedule with real leg times.
 * Optional — without a key or if the service fails, the straight-line estimate stays.
 */
async function withRealTravel(
  fetcher: ProviderFetcher,
  input: PlanInput,
  candidates: Candidate[],
  plan: Plan,
  opts: { dayIndices?: number[]; reorder: boolean },
): Promise<Plan> {
  const byId = new Map(candidates.map((c) => [c.id, c]))
  const table = new Map<string, { min: number; km: number }>()
  const idx = opts.dayIndices ?? plan.days.map((_, i) => i)
  const order: string[][] = plan.days.map((d) => d.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId))
  for (const i of idx) {
    const stops = order[i].map((id) => byId.get(id)).filter((c): c is Candidate => !!c)
    if (stops.length < 2) continue
    try {
      const m = await routeMatrix(fetcher, stops.map((c) => c.latlng))
      stops.forEach((a, x) => stops.forEach((b, y) => {
        const cell = m[x]?.[y]
        if (cell && x !== y) table.set(`${a.id}>${b.id}`, cell)
      }))
    } catch {
      return plan // optional extra: keep the estimate
    }
    if (opts.reorder) {
      const cost = (a: Candidate, b: Candidate) => table.get(`${a.id}>${b.id}`)?.min ?? Number.POSITIVE_INFINITY
      const centre = input.destination.latlng
      const seg = plan.days[i].segment
      const start = seg !== undefined && input.segments?.[seg] ? input.segments[seg].destination.latlng : centre
      const day = plan.days[i]
      order[i] = daylightOrder(orderDay(stops, start, cost), dayStartMin(input.pace, day.transfer), plan.bufferMin, day.sun).map((c) => c.id)
    }
  }
  if (table.size === 0) return plan
  const travel: TravelLookup = (a, b) => table.get(`${a}>${b}`) ?? null
  const sub: Plan = { ...plan, days: idx.map((i) => plan.days[i]) }
  const redone = ruleEngine.reschedule(input, candidates, sub, idx.map((i) => order[i]), travel)
  const days = [...plan.days]
  idx.forEach((orig, k) => {
    const before = plan.days[orig]
    const keep: DayWarning[] = before.warnings.filter((w) => w === 'trimmed' || w === 'city_transfer' || w === 'after_dark' || w === 'empty_city')
    const d = redone.days[k]
    days[orig] = { ...d, segment: before.segment, warnings: [...keep, ...d.warnings.filter((w) => !keep.includes(w))] }
    if (!days[orig].transfer) delete days[orig].transfer
  })
  return { ...plan, days }
}

const FLIGHT_KM = 900

/**
 * The journey between two consecutive cities: a Geoapify road route when one exists, else a
 * distance-based estimate; very far apart (or no road, e.g. an island) counts as a flight.
 */
export async function transferBetween(fetcher: ProviderFetcher, from: PlanInput['destination'], to: PlanInput['destination']): Promise<Transfer> {
  const straight = haversineKm(from.latlng, to.latlng)
  const base = { fromName: from.name, toName: to.name }
  if (straight > FLIGHT_KM) return { ...base, mode: 'flight', minutes: 0, km: Math.round(straight), source: 'estimated' }
  try {
    const r = await routeBetween(fetcher, from.latlng, to.latlng, 'drive')
    if (!('unavailable' in r)) return { ...base, mode: 'drive', minutes: Math.round(r.timeS / 60), km: r.distanceM !== null ? Math.round(r.distanceM / 1000) : Math.round(straight * 1.3), source: 'routed' }
    throw new Error('no road route')
  } catch {
    if (straight > 300) return { ...base, mode: 'flight', minutes: 0, km: Math.round(straight), source: 'estimated' }
    const km = straight * 1.3
    return { ...base, mode: 'drive', minutes: Math.round((km / 60) * 60), km: Math.round(km), source: 'estimated' }
  }
}

export async function createPlan(db: DB, fetcher: ProviderFetcher, input: PlanInput, opts: CreateOptions = {}): Promise<PlanView> {
  if (input.endDate < input.startDate) throw new AppError(400, 'invalid_dates', 'The return date must be on or after the departure date.')
  if (datesBetween(input.startDate, input.endDate).length > Math.min(MAX_TRIP_DAYS, 30))
    throw new AppError(400, 'plan_too_long', 'The planner handles trips of up to 30 days.')
  const segs = segmentsOf(input)
  // Segments must cover the trip day by day, in order.
  const covered = segs.flatMap((sg) => datesBetween(sg.startDate, sg.endDate))
  const all = datesBetween(input.startDate, input.endDate)
  if (covered.length !== all.length || covered.some((d, i) => d !== all[i])) throw new AppError(400, 'invalid_segments', 'City date ranges must cover the trip exactly, in order.')

  const pool = new Map<string, Candidate>()
  const days: Plan['days'] = []
  const warnings = new Set<Plan['warnings'][number]>()
  let bufferMin = 0
  for (const [i, seg] of segs.entries()) {
    const sub = subInput(input, seg)
    if (i > 0) sub.transferIn = await transferBetween(fetcher, segs[i - 1]!.destination, seg.destination)
    const candidates = [...(await candidatesFor(fetcher, sub)), ...(await fetchFoodCandidates(fetcher, sub))].filter((c) => !pool.has(c.id))
    if (opts.selectBoost && candidates.length) {
      try {
        const picked = new Set(await opts.selectBoost(sub, candidates.filter((c) => c.source !== 'geoapify')))
        sub.boostIds = candidates.filter((c) => picked.has(c.id)).map((c) => c.id)
      } catch {
        // The plan still works without the assistant's picks.
      }
    }
    let weather: Weather = { byDate: {}, forecastUntil: null }
    try {
      weather = await forecastFor(fetcher, seg.destination.latlng)
    } catch {
      // Weather is optional: without it the plan says so (forecast_none).
    }
    const plan = ruleEngine.plan(sub, candidates, weather)
    bufferMin = plan.bufferMin
    plan.warnings.forEach((w) => warnings.add(w))
    // A city where no sights were found keeps its days empty, and says so (multi-city trips).
    const noSights = segs.length > 1 && !candidates.some((c) => !c.mealOnly && !c.categories.includes('food'))
    plan.days.forEach((d, j) => {
      if (segs.length > 1) d.segment = i
      if (i > 0 && j === 0) d.warnings.unshift('city_transfer')
      if (noSights) d.warnings.push('empty_city')
      days.push(d)
    })
    for (const c of candidates) {
      if (segs.length > 1) c.segment = i
      pool.set(c.id, c)
    }
    if (sub.boostIds?.length) input.boostIds = [...(input.boostIds ?? []), ...sub.boostIds]
  }
  const candidates = [...pool.values()]
  const withFood = await withLocalFood(fetcher, input, candidates, { engine: { id: ruleEngine.id, version: ruleEngine.version }, days, warnings: [...warnings], bufferMin })
  const plan: Plan = await withRealTravel(fetcher, input, candidates, withFood, { reorder: true })
  await withImages(fetcher, input, candidates, plan)
  const id = randomUUID()
  save(db, { id, engine: ruleEngine.id, input: JSON.stringify(input), candidates: JSON.stringify(candidates), plan: JSON.stringify(plan), trip_id: null })
  if (opts.userId) db.prepare('UPDATE planner_plans SET user_id = ? WHERE id = ?').run(opts.userId, id)
  return getPlan(db, id)
}

export function getPlan(db: DB, id: string): PlanView {
  return toView(getRow(db, id))
}

/** Whether the plan belongs to this person (plans are personal). Others get "not found". */
export function requirePlanOwner(db: DB, id: string, userId: string) {
  const r = db.prepare('SELECT user_id FROM planner_plans WHERE id = ?').get(id) as { user_id: string | null } | undefined
  if (!r || r.user_id !== userId) throw new AppError(404, 'plan_not_found', 'Plan not found')
}

export function listPlans(db: DB, userId?: string) {
  const rows = (
    userId
      ? db.prepare('SELECT id, input, trip_id, created_at, updated_at FROM planner_plans WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').all(userId)
      : db.prepare('SELECT id, input, trip_id, created_at, updated_at FROM planner_plans ORDER BY created_at DESC LIMIT 20').all()
  ) as Array<
    Pick<Row, 'id' | 'input' | 'trip_id' | 'created_at' | 'updated_at'>
  >
  return rows.map((r) => {
    const input = JSON.parse(r.input) as PlanInput
    return { id: r.id, destination: input.destination.name, startDate: input.startDate, endDate: input.endDate, pace: input.pace, tripId: r.trip_id, createdAt: r.created_at }
  })
}

export function deletePlan(db: DB, id: string) {
  getRow(db, id)
  db.prepare('DELETE FROM planner_plans WHERE id = ?').run(id)
}

function load(db: DB, id: string) {
  const row = getRow(db, id)
  const engine = engines[row.engine]
  if (!engine) throw new AppError(400, 'unknown_engine', `Plan was made by an engine that is not available: ${row.engine}`)
  return { row, engine, input: JSON.parse(row.input) as PlanInput, candidates: JSON.parse(row.candidates) as Candidate[], plan: JSON.parse(row.plan) as Plan }
}

export type DayOverrides = Partial<Pick<PlanInput, 'preferences' | 'keywords' | 'avoid' | 'popularity'>>

export async function regenerateDay(db: DB, fetcher: ProviderFetcher, id: string, dayIndex: number, variant: number, overrides: DayOverrides = {}): Promise<PlanView> {
  const { row, engine, input, candidates, plan } = load(db, id)
  if (dayIndex < 0 || dayIndex >= plan.days.length) throw new AppError(400, 'invalid_day', 'No such day in this plan')
  const segIndex = plan.days[dayIndex].segment
  const segs = segmentsOf(input)
  const sub = { ...subInput(input, segs[segIndex ?? 0]), ...overrides }
  // Only this city's places, and only this city's days, go to the engine.
  const dayIdx = plan.days.map((d, i) => (d.segment === segIndex ? i : -1)).filter((i) => i >= 0)
  const subPlan: Plan = { ...plan, days: dayIdx.map((i) => plan.days[i]) }
  const subCands = segIndex === undefined ? candidates : candidates.filter((c) => c.segment === segIndex)
  const next = engine.regenerateDay(sub, subCands, subPlan, dayIdx.indexOf(dayIndex), variant)
  const days = [...plan.days]
  dayIdx.forEach((orig, k) => (days[orig] = next.days[k]))
  const merged = await withRealTravel(
    fetcher,
    input,
    candidates,
    await withLocalFood(fetcher, input, candidates, restoreSegments(plan, { ...plan, days }), [dayIndex]),
    { dayIndices: [dayIndex], reorder: true },
  )
  await withImages(fetcher, input, candidates, merged)
  save(db, { ...row, candidates: JSON.stringify(candidates), plan: JSON.stringify(merged) })
  return getPlan(db, id)
}

export async function editPlan(db: DB, fetcher: ProviderFetcher, id: string, visitsByDay: string[][]): Promise<PlanView> {
  const { row, engine, input, candidates, plan } = load(db, id)
  if (visitsByDay.length !== plan.days.length) throw new AppError(400, 'invalid_days', 'One list of places per day is required')
  // The user set this order: keep it, only use real travel times.
  const next = await withRealTravel(
    fetcher,
    input,
    candidates,
    await withLocalFood(fetcher, input, candidates, restoreSegments(plan, engine.reschedule(input, candidates, plan, visitsByDay))),
    { reorder: false },
  )
  await withImages(fetcher, input, candidates, next)
  save(db, { ...row, candidates: JSON.stringify(candidates), plan: JSON.stringify(next) })
  return getPlan(db, id)
}

const TEXT = {
  zh: {
    // "槟城行程", but an all-English name is left as it is rather than mixed with Chinese.
    trip: (d: string) => (/[\u3400-\u9fff]/.test(d) ? `${d}行程` : d),
    notes: (date: string) => `由智能行程规划（规则引擎，非 AI）于 ${date} 生成，景点来自 Wikidata，餐厅来自 Wikidata 与 OpenStreetMap（Geoapify）。停留时间是按地点类型估计的，开放时间与费用未核实，出发前请确认。`,
    lunch: '午餐',
    dinner: '晚餐',
    rest: '休息',
    lunchInside: '（在园区内用午餐）',
    hours: '开放时间：未核实（数据源没有提供），出发前请向景点确认。',
    mealHours: '营业时间与价格未核实，出发前请确认。',
    mealOsm: (h: string) => `营业时间（OpenStreetMap 记录，可能已变动）：${h}。价格未核实，出发前请确认。`,
    noMeal: '附近没有可靠的餐厅数据，请自行选择用餐地点。',
    restNote: '规划器安排的休息时间。',
    km: (km: number) => `距离上一站直线约 ${km} km（不是交通时间）。`,
    travel: (mode: 'walk' | 'drive', min: number, routed: boolean) =>
      `从上一站${mode === 'walk' ? '步行' : '打车 / 开车'}约 ${min} 分钟（${routed ? '按路网估算' : '按距离粗估'}，不含等车与拥堵）。`,
    transferTitle: (to: string) => `前往${to}`,
    transferDrive: (from: string, h: string, km: number, routed: boolean) =>
      `从${from}开车约 ${h}，约 ${km} km（${routed ? 'Geoapify 路线' : '按直线距离粗估'}，不含休息、加油和路况）。`,
    transferFlight: (from: string, km: number) =>
      `与${from}相距约 ${km} km，通常要搭飞机或渡轮。这里先预留半天，请按你的机票 / 船票调整时间。`,
    duration: (min: number) => (min >= 60 ? `${Math.floor(min / 60)} 小时${min % 60 ? ` ${min % 60} 分钟` : ''}` : `${min} 分钟`),
    sun: (rise: string, set: string) => `日出 ${rise} · 日落 ${set}（按天文公式计算），户外景点已尽量排在白天。`,
    polarNight: '极夜：这一天太阳不会升起（按天文公式计算），户外活动请注意照明与安全。',
    midnightSun: '极昼：这一天太阳整天不落（按天文公式计算）。',
    emptyCity: (city: string) => `${city}附近没有找到可靠的景点数据（Wikidata / OpenStreetMap），这一天先留空：可以在「景点」里自己添加，或当作休息 / 机动日。`,
  },
  en: {
    trip: (d: string) => `${d} trip`,
    notes: (date: string) => `Generated by the itinerary planner (rule-based, not AI) on ${date}; sights from Wikidata, restaurants from Wikidata and OpenStreetMap (Geoapify). Visit lengths are estimates by type of place; opening hours and prices are not verified — check before you go.`,
    lunch: 'Lunch',
    dinner: 'Dinner',
    rest: 'Break',
    lunchInside: ' (lunch inside the venue)',
    hours: 'Opening hours: not verified (the data source does not provide them). Check before you go.',
    mealHours: 'Opening hours and prices not verified. Check before you go.',
    mealOsm: (h: string) => `Opening hours (OpenStreetMap record, may have changed): ${h}. Prices not verified — check before you go.`,
    noMeal: 'No reliable restaurant data nearby — choose a place yourself.',
    restNote: 'Break scheduled by the planner.',
    km: (km: number) => `About ${km} km in a straight line from the previous stop (not a travel time).`,
    travel: (mode: 'walk' | 'drive', min: number, routed: boolean) =>
      `About ${min} min ${mode === 'walk' ? 'on foot' : 'by taxi / car'} from the previous stop (${routed ? 'road-network estimate' : 'rough estimate from distance'}, no waiting or traffic).`,
    transferTitle: (to: string) => `To ${to}`,
    transferDrive: (from: string, h: string, km: number, routed: boolean) =>
      `About ${h} by car from ${from}, about ${km} km (${routed ? 'Geoapify route' : 'rough estimate from distance'}; no stops, fuel or traffic).`,
    transferFlight: (from: string, km: number) =>
      `About ${km} km from ${from} — usually a flight or ferry. Half a day is set aside; adjust it to your tickets.`,
    duration: (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`),
    sun: (rise: string, set: string) => `Sunrise ${rise} · sunset ${set} (astronomical calculation); outdoor sights are kept in daylight where possible.`,
    polarNight: 'Polar night: the sun does not rise on this day (astronomical calculation). Plan outdoor time with care.',
    midnightSun: 'Midnight sun: the sun does not set on this day (astronomical calculation).',
    emptyCity: (city: string) => `No reliable sights were found around ${city} (Wikidata / OpenStreetMap), so this day is left open — add places from Sights, or keep it as a rest / flexible day.`,
  },
}

const minutesBetween = (a: string, b: string) => Number(b.slice(0, 2)) * 60 + Number(b.slice(3)) - (Number(a.slice(0, 2)) * 60 + Number(a.slice(3)))

function activityFor(item: PlanItem, byId: Map<string, Candidate>, lang: 'zh' | 'en'): ActivityInput {
  const tx = TEXT[lang]
  const nameOf = (c: Candidate) => (lang === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.id
  // Only in the trip's language: a Chinese trip never gets an English sentence (and vice versa).
  const descOf = (c: Candidate) => (lang === 'zh' ? c.description.zh : c.description.en) ?? ''
  const fromPlace = (c: Candidate): Partial<ActivityInput> => ({
    placeName: nameOf(c),
    address: c.address,
    latlng: c.latlng,
    imageUrl: c.image?.url || null,
    imageAttribution: c.image ? [c.image.author, c.image.licence, 'Wikimedia Commons'].filter(Boolean).join(' · ') : null,
    sourceProvider: c.source === 'geoapify' ? 'geoapify' : 'wikidata',
    sourceUrl: c.sourceUrl,
    externalId: c.id,
  })
  if (item.kind === 'visit') {
    const c = byId.get(item.candidateId)!
    const v = item as VisitItem
    return {
      ...fromPlace(c),
      startTime: v.start,
      title: nameOf(c) + (v.includesLunch ? tx.lunchInside : ''),
      description: descOf(c),
      durationMin: v.visitMin,
      durationProvenance: 'estimated',
      costProvenance: 'unavailable',
      notes: [
        tx.hours,
        v.travelMin != null && v.travelMode ? tx.travel(v.travelMode, v.travelMin, v.travelSource === 'routed') : v.legKm !== null ? tx.km(v.legKm) : '',
      ]
        .filter(Boolean)
        .join('\n'),
      ...(v.travelMode ? { transportMode: v.travelMode === 'walk' ? ('walk' as const) : ('taxi' as const) } : {}),
    }
  }
  if (item.kind === 'meal') {
    const m = item as MealItem
    const c = m.suggestionId ? byId.get(m.suggestionId) : undefined
    const base = m.meal === 'lunch' ? tx.lunch : tx.dinner
    return {
      ...(c ? fromPlace(c) : {}),
      startTime: m.start,
      title: c ? `${base} · ${nameOf(c)}` : base,
      // OpenStreetMap cuisine tags are English words ("japanese, ramen"): only used on English trips.
      description: c ? descOf(c) || (lang === 'en' && c.cuisine?.length ? c.cuisine.map((x) => x.replace(/_/g, ' ')).join(', ') : '') : '',
      durationMin: minutesBetween(m.start, m.end),
      durationProvenance: 'estimated',
      costProvenance: 'unavailable',
      notes: c ? (c.openingHours ? tx.mealOsm(c.openingHours) : tx.mealHours) : tx.noMeal,
      ...(c ? {} : { sourceProvider: 'planner' }),
    }
  }
  if (item.kind === 'transfer') {
    const routed = item.source === 'routed'
    return {
      startTime: item.start,
      title: tx.transferTitle(item.toName),
      durationMin: minutesBetween(item.start, item.end),
      durationProvenance: 'estimated',
      transportMode: item.mode === 'flight' ? 'flight' : 'drive',
      notes: item.mode === 'flight' ? tx.transferFlight(item.fromName, item.km) : tx.transferDrive(item.fromName, tx.duration(item.minutes), item.km, routed),
      sourceProvider: routed ? 'geoapify' : 'planner',
    }
  }
  return { startTime: item.start, title: tx.rest, durationMin: minutesBetween(item.start, item.end), durationProvenance: 'estimated', notes: tx.restNote, sourceProvider: 'planner' }
}

/** Short daylight, polar days and cities without sights get a note on that day of the saved trip. */
export function dayNotes(d: PlanDay, input: PlanInput, tx: (typeof TEXT)['zh']): string {
  const lines: string[] = []
  const sun = d.sun
  if (sun === 'polar_night') lines.push(tx.polarNight)
  else if (sun === 'midnight_sun') lines.push(tx.midnightSun)
  else if (sun && minutesBetween(sun.rise, sun.set) < 10 * 60) lines.push(tx.sun(sun.rise, sun.set))
  if (d.warnings.includes('empty_city')) {
    const seg = d.segment !== undefined ? input.segments?.[d.segment] : undefined
    lines.push(tx.emptyCity((seg?.destination ?? input.destination).name))
  }
  return lines.join('\n')
}

/** Turn the plan into a normal trip (fully editable in My Trips). */
export function applyPlan(db: DB, id: string, opts: { lang: 'zh' | 'en'; name?: string; userId?: string }): { tripId: string } {
  const { row, input, candidates, plan } = load(db, id)
  const tx = TEXT[opts.lang]
  const byId = new Map(candidates.map((c) => [c.id, c]))
  const trip = createTrip(db, {
    name: opts.name?.trim() || tx.trip(input.destination.name),
    destinationName: input.destination.name,
    countryCode: input.destination.countryCode,
    cityName: input.destination.name,
    latlng: input.destination.latlng,
    startDate: input.startDate,
    endDate: input.endDate,
    travellers: input.travellers,
    budget: input.budget,
    currency: input.currency,
    notes: tx.notes(new Date().toISOString().slice(0, 10)),
  }, opts.userId)
  try {
    plan.days.forEach((d, i) => {
      const day = trip.days[i]
      for (const item of d.items) createActivity(db, trip.id, day.id, activityFor(item, byId, opts.lang))
      const notes = dayNotes(d, input, tx)
      if (notes) updateDayNotes(db, trip.id, day.id, notes)
    })
  } catch (e) {
    deleteTrip(db, trip.id)
    throw e
  }
  save(db, { ...row, trip_id: trip.id })
  return { tripId: trip.id }
}
