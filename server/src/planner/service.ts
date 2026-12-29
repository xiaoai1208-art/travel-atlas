import { randomUUID } from 'node:crypto'
import { wishPicks } from './wishes.js'
import type { DB } from '../db/index.js'
import { AppError, ProviderError } from '../lib/errors.js'
import type { ProviderFetcher } from '../providers/fetcher.js'
import { createActivity, createTrip, deleteTrip, MAX_TRIP_DAYS, setTripNotesAlt, updateDayNotes, getTripDetail } from '../repos/trips.js'
import type { ActivityInput } from '../repos/trips.js'
import { arrangeDay, datesBetween, dayStartOf, engines, hoursOk, legTravel, limitsOf, FAR_PIN_MIN, farPinsFirst, MAX_LEG_MIN, PACE_RULES, ruleEngine, scoreCandidate } from './ruleEngine.js'
import type { Candidate, DayWarning, MealItem, Plan, PlanDay, PlanInput, PlanItem, StaySuggestion, Transfer, TravelLookup, VisitItem, Weather } from './types.js'
import { haversineKm } from './geo.js'
import { forecastFor } from './weather.js'
import { attachImages, fetchCandidates } from './wikidataSource.js'
import { attachSightHours, fetchFoodCandidates, fetchFoodNearDays } from './geoapifyFood.js'
import { placesNear } from '../services/geoapify.js'
import { pastClimate } from './climate.js'
import { capNames, checksForTrip, planChecks } from './checks.js'
import type { PlanCheck } from './checks.js'
import type { PastClimate } from './climate.js'
import { publicHolidays } from '../services/holidays.js'
import { routeBetween, routeMatrix } from '../services/routing.js'
import { searchIds } from '../services/landmarks.js'
import { orderDay } from './ruleEngine.js'
import { closesEarly, servesFood } from './categories.js'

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
  /** "Before you go" check of this plan (see planChecks). */
  checks: PlanCheck[]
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
    checks: capNames(planChecks(input, candidates, plan)),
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
  /** Language of names in stay suggestions. */
  lang?: 'zh' | 'en'
  /** Lets the AI assistant pick "must include" places from the real candidates of each city. */
  selectBoost?: (segment: PlanInput, candidates: Candidate[]) => Promise<string[]>
  /** The person the plan belongs to. */
  userId?: string
  /** Told what the planner is doing right now (the assistant shows it while the traveller waits). */
  onStage?: (stage: PlanStage, city?: { name: string; i: number; n: number }) => void
}

/** What the planner is busy with: real places, weather and climate, the day order and travel, food, photos. */
export type PlanStage = 'places' | 'weather' | 'route' | 'food' | 'photos'

/** Longest plan the planner builds, and most cities in one plan (a long trip through many places). */
export const MAX_PLAN_DAYS = 60
export const MAX_PLAN_CITIES = 20

/** Runs the jobs at most `limit` at a time, results in the jobs' order. */
function inBatches<T>(jobs: Array<() => Promise<T>>, limit: number): Array<Promise<T>> {
  let active = 0
  const waiting: Array<() => void> = []
  const slot = () => (active < limit ? (active++, Promise.resolve()) : new Promise<void>((r) => waiting.push(r)))
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
  return jobs.map(async (job) => {
    await slot()
    try {
      return await job()
    } finally {
      release()
    }
  })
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

/** One city's part of the trip. Only the first city starts the trip and only the last one ends it. */
function subInput(input: PlanInput, seg: ReturnType<typeof segmentsOf>[number], index = 0, count = 1): PlanInput {
  return { ...input, destination: seg.destination, startDate: seg.startDate, endDate: seg.endDate, segments: undefined, tripStart: index === 0, tripEnd: index === count - 1 }
}

/**
 * Where a city's sights really are. A map's centre of a city can be the middle of its whole boundary —
 * George Town's covers all of Penang Island, so its "centre" is 8–9 km from the old town — and then the
 * light days (arrival, departure), which only look 4 km around the centre, come out empty. The middle
 * (median) of the best-known sights is used instead when it is clearly elsewhere.
 */
export function sightsCentre(candidates: Pick<Candidate, 'mealOnly' | 'sitelinks' | 'latlng'>[], centre: [number, number], radiusKm: number): [number, number] | null {
  const top = candidates
    .filter((c) => !c.mealOnly)
    .sort((a, b) => b.sitelinks - a.sitelinks)
    .slice(0, 15)
  if (top.length < 6) return null
  const median = (xs: number[]) => {
    const v = [...xs].sort((a, b) => a - b)
    return v.length % 2 ? v[(v.length - 1) / 2]! : (v[v.length / 2 - 1]! + v[v.length / 2]!) / 2
  }
  const mid: [number, number] = [median(top.map((c) => c.latlng[0])), median(top.map((c) => c.latlng[1]))]
  const d = haversineKm(centre, mid)
  return d > 2.5 && d < radiusKm * 1.5 + 5 ? mid : null
}

/** A city with this many notable places is big enough to have a real public-transport network. */
const TRANSIT_CITY_SIGHTS = 60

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
    const keep: DayWarning[] = before.warnings.filter((w) => w === 'trimmed' || w === 'city_transfer' || w === 'after_dark' || w === 'empty_city' || w === 'too_far')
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
  const tooFar = new Set<number>()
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
      const day = plan.days[i]!
      // A must-do far out stays first in its day (real routes would otherwise put the Great Wall last, too late).
      order[i] = farPinsFirst(input, arrangeDay(orderDay(stops, start, cost), dayStartOf(day, input.pace), plan.bufferMin, limitsOf(day, input), day.date), start).map((c) => c.id)
      // A stop more than an hour and a quarter (real route) from the one before is not a day out from this city.
      const travelOf: TravelLookup = (a, b) => table.get(`${a}>${b}`) ?? null
      const kept: string[] = []
      for (const id of order[i]) {
        const prev = kept.length ? byId.get(kept[kept.length - 1]!) : undefined
        const c = byId.get(id)
        if (prev && c && legTravel(prev, c, travelOf, limitsOf(day, input).transit).min > (input.pinIds?.includes(c.id) || input.pinIds?.includes(prev.id) ? FAR_PIN_MIN : MAX_LEG_MIN)) {
          tooFar.add(i)
          continue
        }
        kept.push(id)
      }
      order[i] = kept
    }
  }
  if (table.size === 0) return plan
  const travel: TravelLookup = (a, b) => table.get(`${a}>${b}`) ?? null
  const sub: Plan = { ...plan, days: idx.map((i) => plan.days[i]) }
  const redone = ruleEngine.reschedule(input, candidates, sub, idx.map((i) => order[i]), travel)
  const days = [...plan.days]
  idx.forEach((orig, k) => {
    const before = plan.days[orig]
    const keep: DayWarning[] = before.warnings.filter((w) => w === 'trimmed' || w === 'city_transfer' || w === 'after_dark' || w === 'empty_city' || w === 'too_far')
    if (tooFar.has(orig) && !keep.includes('too_far')) keep.push('too_far')
    const d = redone.days[k]
    days[orig] = { ...d, segment: before.segment, warnings: [...keep, ...d.warnings.filter((w) => !keep.includes(w))] }
    if (!days[orig].transfer) delete days[orig].transfer
  })
  return { ...plan, days }
}

const FLIGHT_KM = 900
/** Over this many Wikipedia language versions a sight is among the busiest of its city. */
const BUSY_SITELINKS = 40
/** Over this by road, a drive is not a sensible way between two cities: compare flights, night trains and buses. */
const LONG_GROUND_KM = 400

/**
 * The journey between two consecutive cities: a Geoapify road route when one exists, else a
 * distance-based estimate; very far apart (or no road, e.g. an island) counts as a flight.
 */
/** Towns without cars: reached by train (or cog railway), never by driving in. */
/** Time kept for a train journey (changes and getting to the station included): a reservation, not a timetable. */
export const trainReserveMin = (km: number) => Math.round((60 + (km * 1.3 / 60) * 60) / 15) * 15

const CAR_FREE = /zermatt|采尔马特|wengen|文根|m[üu]rren|米伦|saas[- ]fee|萨斯费|braunwald|riederalp|bettmeralp|belalp|rigi|venezia|venice|威尼斯/i

export async function transferBetween(fetcher: ProviderFetcher, from: PlanInput['destination'], to: PlanInput['destination'], prefer?: 'train'): Promise<Transfer> {
  const t = await transferByRoad(fetcher, from, to)
  // By train when asked (or into a car-free town): no drive time, a half day kept for it, timetable not checked.
  const carFree = [from, to].some((d) => CAR_FREE.test(`${d.name} ${d.nameEn ?? ''}`))
  if ((prefer === 'train' || carFree) && t.mode !== 'flight' && !t.long) {
    const rail = await bothHaveRail(fetcher, from.latlng, to.latlng)
    if (rail !== false) return { ...t, mode: 'train', source: 'estimated', minutes: trainReserveMin(haversineKm(from.latlng, to.latlng)), ...(rail ? { rail } : {}) }
  }
  // Long journeys: is a train possible at all? Only when both towns have a railway station.
  if (t.mode === 'flight' || t.long) {
    const rail = await bothHaveRail(fetcher, from.latlng, to.latlng)
    if (rail !== null) return { ...t, rail }
  }
  return t
}

/** A railway station (Wikidata Q55488) within 8 km of each place; null when Wikidata could not be asked. */
export async function bothHaveRail(fetcher: ProviderFetcher, a: [number, number], b: [number, number]): Promise<boolean | null> {
  try {
    for (const p of [a, b]) {
      const ids = await searchIds(fetcher, `nearcoord:8km,${p[0]},${p[1]} haswbstatement:P31=Q55488`, 1)
      if (!ids.length) return false
    }
    return true
  } catch {
    return null
  }
}

async function transferByRoad(fetcher: ProviderFetcher, from: PlanInput['destination'], to: PlanInput['destination']): Promise<Transfer> {
  const straight = haversineKm(from.latlng, to.latlng)
  const base = { fromName: from.name, toName: to.name }
  if (straight > FLIGHT_KM) return { ...base, mode: 'flight', minutes: 0, km: Math.round(straight), source: 'estimated' }
  try {
    const r = await routeBetween(fetcher, from.latlng, to.latlng, 'drive')
    if (!('unavailable' in r)) {
      const km = r.distanceM !== null ? Math.round(r.distanceM / 1000) : Math.round(straight * 1.3)
      const minutes = Math.round(r.timeS / 60)
      if (km > LONG_GROUND_KM) return { ...base, mode: 'flight', minutes, km, source: 'routed', long: true }
      return { ...base, mode: 'drive', minutes, km, source: 'routed' }
    }
    throw new Error('no road route')
  } catch {
    if (straight > 300) return { ...base, mode: 'flight', minutes: 0, km: Math.round(straight), source: 'estimated' }
    const km = straight * 1.3
    return { ...base, mode: 'drive', minutes: Math.round((km / 60) * 60), km: Math.round(km), source: 'estimated' }
  }
}

export async function createPlan(db: DB, fetcher: ProviderFetcher, input: PlanInput, opts: CreateOptions = {}): Promise<PlanView> {
  if (input.endDate < input.startDate) throw new AppError(400, 'invalid_dates', 'The return date must be on or after the departure date.')
  if (datesBetween(input.startDate, input.endDate).length > Math.min(MAX_TRIP_DAYS, MAX_PLAN_DAYS))
    throw new AppError(400, 'plan_too_long', `The planner handles trips of up to ${MAX_PLAN_DAYS} days.`)
  const segs = segmentsOf(input)
  // Segments must cover the trip day by day, in order.
  const covered = segs.flatMap((sg) => datesBetween(sg.startDate, sg.endDate))
  const all = datesBetween(input.startDate, input.endDate)
  if (covered.length !== all.length || covered.some((d, i) => d !== all[i])) throw new AppError(400, 'invalid_segments', 'City date ranges must cover the trip exactly, in order.')

  const pool = new Map<string, Candidate>()
  const days: Plan['days'] = []
  const warnings = new Set<Plan['warnings'][number]>()
  let bufferMin = 0
  // Long trips through many cities: look up the cities a few at a time instead of one after another.
  const lookups = inBatches(
    segs.map((seg, i) => async () => {
      const sub = subInput(input, seg, i, segs.length)
      const sights = await candidatesFor(fetcher, sub)
      await attachSightHours(fetcher, sub, sights)
      return [...sights, ...(await fetchFoodCandidates(fetcher, sub))]
    }),
    3,
  )
  lookups.forEach((p) => p.catch(() => undefined)) // awaited in order below; avoid unhandled rejections meanwhile
  const stage = (st: PlanStage, i?: number) => {
    try {
      opts.onStage?.(st, i === undefined ? undefined : { name: segs[i]!.destination.name, i, n: segs.length })
    } catch {
      // reporting never stops the plan
    }
  }
  let pins: string[][] | undefined
  for (const [i, seg] of segs.entries()) {
    stage('places', i)
    const sub = subInput(input, seg, i, segs.length)
    if (i > 0) sub.transferIn = await transferBetween(fetcher, segs[i - 1]!.destination, seg.destination, input.transport)
    const candidates = (await lookups[i]!).filter((c) => !pool.has(c.id))
    // Plan around where the sights are, not the middle of the city's boundary.
    const mid = sightsCentre(candidates, sub.destination.latlng, sub.destination.radiusKm)
    if (mid) {
      sub.destination = { ...sub.destination, latlng: mid }
      if (input.segments) input.segments[i] = { ...input.segments[i]!, destination: sub.destination }
      else input.destination = sub.destination
      for (const c of candidates) c.distanceFromCentreKm = Math.round(haversineKm(mid, c.latlng) * 10) / 10
    }
    sub.transit = candidates.filter((c) => !c.mealOnly).length >= TRANSIT_CITY_SIGHTS
    if (sub.transit) input.segments ? (input.segments[i] = { ...input.segments[i]!, transit: true }) : (input.transit = true)
    if (opts.selectBoost && candidates.length) {
      try {
        const picked = new Set(await opts.selectBoost(sub, candidates.filter((c) => c.source !== 'geoapify')))
        sub.boostIds = candidates.filter((c) => picked.has(c.id)).map((c) => c.id)
      } catch {
        // The plan still works without the assistant's picks.
      }
    }
    // A place that does each named must-do (orangutans → the wildlife centre) is always in the plan.
    if (input.wishes?.length) {
      pins ??= wishPicks(input.wishes, (await Promise.allSettled(lookups)).map((r) => (r.status === 'fulfilled' ? r.value.filter((c) => c.source !== 'geoapify' && !pool.has(c.id)) : [])))
      if (pins[i]!.length) {
        sub.boostIds = [...new Set([...pins[i]!, ...(sub.boostIds ?? [])])]
        sub.pinIds = pins[i]!
        // The whole trip's input too: later steps (real routes, edits) must not trim them either.
        input.pinIds = [...new Set([...(input.pinIds ?? []), ...pins[i]!])]
      }
    }
    stage('weather', i)
    let weather: Weather = { byDate: {}, forecastUntil: null }
    try {
      weather = await forecastFor(fetcher, seg.destination.latlng)
    } catch {
      weather = { byDate: {}, forecastUntil: null, failed: true }
      // Weather is optional: without it the plan says so (forecast_failed).
    }
    // What these dates were usually like here (recent years' observations): hot / cold days beyond the
    // forecast, and a packing note on the first day in the city.
    let climate: PastClimate | null = null
    try {
      climate = await pastClimate(fetcher, seg.destination.latlng, seg.startDate, seg.endDate)
    } catch {
      climate = null
    }
    if (datesBetween(seg.startDate, seg.endDate).some((d) => !weather.byDate[d])) weather.climateMaxC = climate?.avgMaxC ?? null
    // Public holidays in this country on these dates (Nager.Date): many places close or keep short hours.
    const cc = seg.destination.countryCode?.toUpperCase()
    if (cc) {
      const holidays: Record<string, string> = {}
      for (const year of new Set([seg.startDate.slice(0, 4), seg.endDate.slice(0, 4)])) {
        try {
          Object.assign(holidays, await publicHolidays(fetcher, cc, Number(year)))
        } catch {
          // optional: without it the days are planned as ordinary days
        }
      }
      const within = Object.fromEntries(Object.entries(holidays).filter(([d]) => d >= seg.startDate && d <= seg.endDate))
      if (Object.keys(within).length) sub.holidays = within
    }
    stage('route', i)
    const plan = ruleEngine.plan(sub, candidates, weather)
    if (climate && plan.days[0]) plan.days[0].climate = { minC: climate.avgMinC, maxC: climate.avgMaxC, wetDayShare: climate.wetDayShare, years: climate.years }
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
  stage('food')
  const withFood = await withLocalFood(fetcher, input, candidates, { engine: { id: ruleEngine.id, version: ruleEngine.version }, days, warnings: [...warnings], bufferMin })
  stage('route')
  const plan: Plan = await withRealTravel(fetcher, input, candidates, withFood, { reorder: true })
  placeExtras(input, plan)
  stage('photos')
  await withImages(fetcher, input, candidates, plan)
  if (input.stays) plan.stays = await staysFor(fetcher, segs, plan, opts.lang ?? 'zh')
  const id = randomUUID()
  save(db, { id, engine: ruleEngine.id, input: JSON.stringify(input), candidates: JSON.stringify(candidates), plan: JSON.stringify(plan), trip_id: null })
  if (opts.userId) db.prepare('UPDATE planner_plans SET user_id = ? WHERE id = ?').run(opts.userId, id)
  return getPlan(db, id)
}

/**
 * Must-do experiences on the days of their city: one a day, not on the day of arriving there, Christmas
 * on 24 December when the city has it; aurora evenings on every night in a dark city but the last day.
 */
export function placeExtras(input: Pick<PlanInput, 'extras' | 'auroraSegments' | 'segments'>, plan: Pick<Plan, 'days'>) {
  const segOf = (i: number) => plan.days[i]!.segment ?? 0
  const taken = new Set<number>()
  for (const x of input.extras ?? []) {
    const idx = plan.days.map((_, i) => i).filter((i) => segOf(i) === x.segment)
    if (!idx.length) continue
    const xmas = x.kind === 'christmas' ? idx.find((i) => plan.days[i]!.date.endsWith('-12-24')) : undefined
    // Not the arrival day in the city (travel), not the last day of the trip; else the least busy day.
    // Never on a day that is only a flight.
    const flying = (i: number) => (plan.days[i]!.items ?? []).some((it) => it.kind === 'transfer' && (it as { flightDay?: boolean }).flightDay)
    const free = idx.filter((i) => !flying(i)).filter((i) => i !== idx[0] || idx.length === 1).filter((i) => i !== plan.days.length - 1 || idx.length <= 2)
    const pick = xmas ?? free.find((i) => !taken.has(i)) ?? free[0] ?? idx[0]!
    taken.add(pick)
    const d = plan.days[pick]!
    d.extras = [...(d.extras ?? []), { need: x.need, kind: x.kind }]
  }
  // Aurora evenings: only in the cities picked for it, not on a day of moving there or a flight-only day.
  const dark = new Set(input.auroraSegments ?? [])
  plan.days.forEach((d, i) => {
    const moving = !!d.transfer || (d.items ?? []).some((it) => it.kind === 'transfer' && (it as { flightDay?: boolean }).flightDay)
    if (dark.has(segOf(i)) && i !== plan.days.length - 1 && !moving) d.aurora = true
  })
}

/**
 * One real place to stay per city (plus two to compare), near the centre: hotels with a website or
 * phone first, chains after independents (Geoapify's ranking). Nights: every day spent in the city,
 * except the trip's last day.
 */
async function staysFor(fetcher: ProviderFetcher, segs: ReturnType<typeof segmentsOf>, plan: Plan, lang: 'zh' | 'en'): Promise<StaySuggestion[]> {
  const out: StaySuggestion[] = []
  let dayIndex = 0
  for (const [i, seg] of segs.entries()) {
    const days = datesBetween(seg.startDate, seg.endDate).length
    const nights = days - (i === segs.length - 1 ? 1 : 0)
    const first = dayIndex
    dayIndex += days
    if (nights < 1 || !plan.days[first]) continue
    try {
      const found = (await placesNear(fetcher, seg.destination.latlng, 1.5, 'stay', lang, 40)).filter((p) => p.name)
      const hotels = found.filter((p) => p.categories.some((c) => c.startsWith('accommodation.hotel')))
      const ranked = [...(hotels.length ? hotels : found)].sort((a, b) => Number(!!(b.website || b.phone)) - Number(!!(a.website || a.phone)))
      const pick = ranked[0]
      if (!pick) continue
      out.push({
        dayIndex: first,
        nights,
        name: pick.name,
        latlng: pick.latlng,
        address: pick.address,
        phone: pick.phone,
        website: pick.website,
        stars: pick.stars,
        osmUrl: pick.osmUrl,
        alternatives: ranked.slice(1, 3).map((p) => ({ name: p.name, address: p.address, website: p.website })),
      })
    } catch {
      // no stay suggestion for this city (the plan says nothing about it)
    }
  }
  return out
}

export function getPlan(db: DB, id: string): PlanView {
  return toView(getRow(db, id))
}

/** Whether the plan belongs to this person (plans are personal). Others get "not found". */
/** The check of the plan a trip was made from (empty when the trip was not made by the planner). */
export function tripChecks(db: DB, tripId: string): { checks: PlanCheck[]; planUpdatedAt: string | null } {
  const row = db.prepare('SELECT * FROM planner_plans WHERE trip_id = ? ORDER BY updated_at DESC LIMIT 1').get(tripId) as Row | undefined
  if (!row) return { checks: [], planUpdatedAt: null }
  const v = toView(row)
  // Up to date with the trip: what the traveller has since dealt with is not printed again.
  const trip = getTripDetail(db, tripId)
  return { checks: checksForTrip(v.checks, trip.days), planUpdatedAt: v.updatedAt }
}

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

/** The places a plan was made from (all of them, used or not), for adding one to a day. */
export function planCandidates(db: DB, id: string): Candidate[] {
  return load(db, id).candidates
}

export async function regenerateDay(db: DB, fetcher: ProviderFetcher, id: string, dayIndex: number, variant: number, overrides: DayOverrides = {}): Promise<PlanView> {
  const { row, engine, input, candidates, plan } = load(db, id)
  if (dayIndex < 0 || dayIndex >= plan.days.length) throw new AppError(400, 'invalid_day', 'No such day in this plan')
  const segIndex = plan.days[dayIndex].segment
  const segs = segmentsOf(input)
  const sub = { ...subInput(input, segs[segIndex ?? 0]!, segIndex ?? 0, segs.length), transit: segs[segIndex ?? 0]?.transit ?? input.transit, ...overrides }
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

/**
 * Where in a day new places go so that each one is open at its time (a temple or museum ends by its usual
 * closing, a place with recorded hours inside them) and nothing ends late at night: among the positions
 * that work, the one that adds the least distance. Places that fit nowhere in that day are left out.
 */
export function fitIntoDay(db: DB, id: string, lists: string[][], dayIndex: number, newIds: string[]): { order: string[]; placed: string[]; left: string[] } {
  const { engine, input, candidates, plan } = load(db, id)
  const byId = new Map(candidates.map((c) => [c.id, c]))
  const date = plan.days[dayIndex]?.date
  const holiday = !!plan.days[dayIndex]?.holiday
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  const works = (order: string[], must: string[]) => {
    const p = engine.reschedule(input, candidates, plan, lists.map((l, i) => (i === dayIndex ? order : l)))
    const visits = (p.days[dayIndex]?.items ?? []).filter((x): x is VisitItem => x.kind === 'visit')
    if (!must.every((m) => visits.some((v) => v.candidateId === m))) return false
    // A relaxed day (or one with children) stays relaxed: not more places than the pace allows, done by early evening.
    const rule = PACE_RULES[input.pace]
    const gentle = input.pace === 'relaxed' || !!input.children
    if (gentle && visits.length > rule.perDay + 1) return false
    const lastEnd = gentle ? Math.max(rule.latestEnd, 18 * 60) + 30 : 21 * 60
    return visits.every((v) => {
      const c = byId.get(v.candidateId)
      if (!c || !must.includes(c.id)) return toMin(v.end) <= lastEnd
      return hoursOk(c, date, toMin(v.start), toMin(v.end), holiday) && toMin(v.end) <= 19 * 60
    })
  }
  const dist = (a?: string, b?: string) => {
    const pa = a ? byId.get(a)?.latlng : undefined
    const pb = b ? byId.get(b)?.latlng : undefined
    return pa && pb ? haversineKm(pa, pb) : 0
  }
  let order = (lists[dayIndex] ?? []).filter((x) => !newIds.includes(x))
  const placed: string[] = []
  const left: string[] = []
  for (const nid of newIds) {
    const options: Array<{ o: string[]; cost: number }> = []
    for (let k = 0; k <= order.length; k++) {
      const o = [...order.slice(0, k), nid, ...order.slice(k)]
      if (works(o, [...placed, nid])) options.push({ o, cost: dist(order[k - 1], nid) + dist(nid, order[k]) - dist(order[k - 1], order[k]) })
    }
    const best = options.sort((a, b) => a.cost - b.cost)[0]
    if (best) {
      order = best.o
      placed.push(nid)
    } else left.push(nid)
  }
  return { order, placed, left }
}

const ALLERGY_WORDS: Record<string, string> = { peanut: '花生', 'tree nut': '坚果', shellfish: '甲壳类海鲜', fish: '鱼', egg: '鸡蛋', milk: '奶制品', gluten: '麸质', soy: '大豆', sesame: '芝麻' }

/**
 * The traveller's needs, first in the trip notes (and so on the handbook's first pages): diet, allergies,
 * mobility, children. Null when there are none.
 */
function needsLine(input: PlanInput, lang: 'zh' | 'en'): string | null {
  const zh = lang === 'zh'
  const parts: string[] = []
  if (input.diet) parts.push(zh ? `饮食：${{ vegetarian: '素食', vegan: '全素', halal: '清真' }[input.diet]}` : `Diet: ${input.diet}`)
  if (input.noFoods?.length) parts.push(zh ? `不吃：${input.noFoods.map((f) => ({ beef: '牛肉', pork: '猪肉' })[f] ?? f).join('、')}` : `Does not eat: ${input.noFoods.join(', ')}`)
  if (input.allergies?.length) parts.push(zh ? `过敏：${input.allergies.map((a) => ALLERGY_WORDS[a] ?? a).join('、')}（点餐时每次说明）` : `Allergies: ${input.allergies.join(', ')} (say it every time you order)`)
  if (input.mobility) parts.push(zh ? `行动：${input.mobility === 'wheelchair' ? '轮椅' : '行动不便'}（景点无障碍情况未核实）` : `Mobility: ${input.mobility === 'wheelchair' ? 'wheelchair' : 'limited'} (accessibility not checked)`)
  if (input.children) parts.push(zh ? `同行儿童：${input.children} 名` : `Children: ${input.children}`)
  if (input.lessWalking && !input.mobility) parts.push(zh ? '少走路' : 'Little walking')
  if (!parts.length) return null
  return `${zh ? '出行需求' : 'Needs'} — ${parts.join(zh ? '；' : '; ')}`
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
    notes: (date: string, ai: boolean) =>
      `${ai ? `由 AI 助手（理解你的需求，决定去哪些城市、各待几天、偏好什么）和规则引擎（按真实数据挑景点、分配到每天、计算时间）于 ${date} 共同生成` : `由智能行程规划（规则引擎，没有用 AI）于 ${date} 生成`}。景点来自 Wikidata，营业时间与餐厅来自 OpenStreetMap（Geoapify），都是公开的社区数据，没有经过官方确认。停留时间与交通时间是估计，费用没有数据，出发前请向官方确认。`,
    lunch: '午餐',
    dinner: '晚餐',
    rest: '休息',
    lunchInside: '（在园区内用午餐）',
    lunchHere: '（在这里吃午餐）',
    hours: '开放时间：未核实（数据源没有提供），出发前请向景点确认。',
    hoursEarly: '开放时间：未核实。这类地方通常傍晚前关门，所以安排在 17:00 前结束，出发前请向景点确认。',
    hoursOsm: (h: string) => `开放时间（OpenStreetMap 记录，可能已变动）：${h}。出发前请确认。`,
    mealHours: '营业时间与价格未核实，出发前请确认。',
    mealOsm: (h: string) => `营业时间（OpenStreetMap 记录，可能已变动）：${h}。价格未核实，出发前请确认。`,
    noMeal: '附近没有可靠的餐厅数据，请自行选择用餐地点。',
    noMealDiet: (d: string) => `附近在 OpenStreetMap 里没有标明「${{ vegetarian: '素食', vegan: '全素', halal: '清真' }[d] ?? d}」的餐厅，所以没有推荐。到当地可以用 HappyCow（素食）或 Zabihah（清真）找，点餐时再说明一次。`,
    restNote: '规划器安排的休息时间。',
    km: (km: number) => `距离上一站直线约 ${km} km（不是交通时间）。`,
    travel: (mode: 'walk' | 'drive' | 'transit', min: number, routed: boolean) =>
      mode === 'transit'
        ? `从上一站坐地铁 / 公交约 ${min} 分钟（按距离粗估，含步行到站和等车；具体路线出发前用地图查）。`
        : `从上一站${mode === 'walk' ? '步行' : '打车 / 开车'}约 ${min} 分钟（${routed ? '按路网估算' : '按距离粗估'}，不含等车与拥堵）。`,
    transferTitle: (to: string) => `前往${to}`,
    transferDrive: (from: string, h: string, km: number, routed: boolean) =>
      `从${from}开车约 ${h}，约 ${km} km（${routed ? 'Geoapify 路线' : '按直线距离粗估'}，不含休息、加油和路况）。`,
    transferTrain: (from: string, h: string) => `从${from}坐火车过去。火车时刻没有查，先留出约 ${h}（含去车站和换乘）；请按当地铁路的时刻表调整。`,
    transferFlight: (from: string, km: number, rail?: boolean) =>
      `与${from}相距约 ${km} km，通常要搭飞机${rail ? '（两地都有火车站，也可以查火车 / 夜车）' : ''}。这一天按交通日安排：退房、去机场、值机安检、飞行、入境、到新住处，傍晚才排一两个住处附近的地方。请按你的机票调整时间。`,
    transferLong: (from: string, km: number, h: string, winter: boolean, rail?: boolean) =>
      `从${from}走公路约 ${km} km（开车约 ${h}，不含休息）。${
        rail === true ? '可选火车（含夜车）、飞机或长途巴士' : rail === false ? '两地之间没有铁路（其中一地附近没有火车站）：可选飞机（可能要转机）或长途巴士（班次可能是季节性的）' : '可选飞机或长途巴士；有没有火车请查当地铁路公司'
      }，请比较时间和价格后预订${winter ? '；冬季路面结冰、天黑得早，不建议自驾' : ''}。这一天按交通日安排，傍晚才排一两个住处附近的地方。`,
    winterDrive: '冬季路面可能结冰、天黑得早：自驾请确认冬季轮胎、白天出发，或改坐巴士 / 火车。',
    arriveTitle: (to: string) => `航班落地，前往${to}`,
    flightOutTitle: (from: string, to: string) => `航班日：${from ? `从${from}` : ''}飞往${to}`,
    flightHomeTitle: (from: string, to: string) => `回国日：从${from}飞回${to || '家'}`,
    flightDayNote: '这一天只算路上（你说的航班日），不排景点。起飞、落地时间告诉我后可以写上。',
    provisional: '（暂定：等确认航班时间）',
    arriveKnown: (from: string, landed: string, ready: string) => `${from ? `从${from}飞来，` : ''}${landed} 在机场落地；入境、取行李、进城到住处约 2 小时，约 ${ready} 之后才开始安排。`,
    arriveUnknown: (from: string) => `${from ? `从${from}出发，` : ''}还不知道航班时间：先按中午落地、下午开始安排（第一天只排一两个住处附近的地方）。知道航班后请调整。`,
    leaveTitle: (from: string) => `离开${from}，前往机场`,
    leaveKnown: (time: string) => `航班 ${time} 起飞：这个时间离开市区，提前约 3.5 小时去机场（交通、值机、安检）。`,
    leaveUnknown: '还不知道回程时间：先按中午出发去机场安排，早上只排一两个住处附近的地方。请按你的航班调整。',
    freeTitle: '自由活动',
    freeNote: '特意留出的空档：随意逛逛、购物、回住处休息，或补去想去的地方。',
    busy: (names: string) => `${names}是很热门的景点：想人少一点，开门时就到，或傍晚再去。`,
    hot: '天气炎热：户外景点尽量排在早上和傍晚，中午安排室内，记得补水防晒。',
    duration: (min: number) => (min >= 60 ? `${Math.floor(min / 60)} 小时${min % 60 ? ` ${min % 60} 分钟` : ''}` : `${min} 分钟`),
    sun: (rise: string, set: string) => `日出 ${rise} · 日落 ${set}（按天文公式计算），户外景点已尽量排在白天。`,
    climate: (min: number, max: number, wet: number, years: number[]) =>
      `这几天往年的天气（${years[0]}–${years[years.length - 1]} 年实测，Open-Meteo，不是预报）：最低约 ${Math.round(min)}°C，最高约 ${Math.round(max)}°C，约 ${wet}% 的日子有${min > 2 ? '雨' : '雨雪'}。请按这个准备衣物。`,
    holiday: (_name: string) => '当地公共假期：很多商店、餐厅和景点关门或缩短营业，出发前请逐一确认。',
    polarNight: '极夜：这一天太阳不会升起（按天文公式计算），户外活动请注意照明与安全。',
    extraInfo: '你想做的事：在当地预订（运营商、时间和价格都还没查，旺季请尽早订，选可免费取消的）。',
    auroraTitle: '晚上：看极光（看预报再定）',
    auroraInfo: '这几晚留给极光：傍晚看当晚的极光（Kp）预报和云量预报，好就去城外没有灯光的地方，不好就早点休息。极光看不看得到取决于天气和太阳活动，不保证。',
    midnightSun: '极昼：这一天太阳整天不落（按天文公式计算）。',
    emptyCity: (city: string) => `${city}附近没有找到可靠的景点数据（Wikidata / OpenStreetMap），这一天先留空：可以在「景点」里自己添加，或当作休息 / 机动日。`,
  },
  en: {
    trip: (d: string) => `${d} trip`,
    notes: (date: string, ai: boolean) =>
      `${ai ? `Made on ${date} by the AI assistant (it read your request and chose the cities, days and priorities) together with the rule engine (it picks real places, assigns them to days and works out the times)` : `Made on ${date} by the itinerary planner (rule engine, no AI)`}. Sights from Wikidata, opening hours and restaurants from OpenStreetMap (Geoapify) — open community data, not confirmed by the places themselves. Visit and travel times are estimates and there is no price data: check with official sources before you go.`,
    lunch: 'Lunch',
    dinner: 'Dinner',
    rest: 'Break',
    lunchInside: ' (lunch inside the venue)',
    lunchHere: ' (lunch here)',
    hours: 'Opening hours: not verified (the data source does not provide them). Check before you go.',
    hoursEarly: 'Opening hours: not verified. Places like this usually close in the late afternoon, so the visit ends by 17:00 — check before you go.',
    hoursOsm: (h: string) => `Opening hours (OpenStreetMap record, may have changed): ${h}. Check before you go.`,
    mealHours: 'Opening hours and prices not verified. Check before you go.',
    mealOsm: (h: string) => `Opening hours (OpenStreetMap record, may have changed): ${h}. Prices not verified — check before you go.`,
    noMeal: 'No reliable restaurant data nearby — choose a place yourself.',
    noMealDiet: (d: string) => `No place nearby is marked ${d} in OpenStreetMap, so none is suggested. Locally, HappyCow (vegetarian) or Zabihah (halal) can help — and say it again when ordering.`,
    restNote: 'Break scheduled by the planner.',
    km: (km: number) => `About ${km} km in a straight line from the previous stop (not a travel time).`,
    travel: (mode: 'walk' | 'drive' | 'transit', min: number, routed: boolean) =>
      mode === 'transit'
        ? `About ${min} min by metro / bus from the previous stop (rough estimate from distance, including the walk to the station and waiting; check the route on a map).`
        : `About ${min} min ${mode === 'walk' ? 'on foot' : 'by taxi / car'} from the previous stop (${routed ? 'road-network estimate' : 'rough estimate from distance'}, no waiting or traffic).`,
    transferTitle: (to: string) => `To ${to}`,
    transferDrive: (from: string, h: string, km: number, routed: boolean) =>
      `About ${h} by car from ${from}, about ${km} km (${routed ? 'Geoapify route' : 'rough estimate from distance'}; no stops, fuel or traffic).`,
    transferTrain: (from: string, h: string) => `By train from ${from}. The timetable was not checked: about ${h} is kept for it (getting to the station and changes included) — adjust to the railway's timetable.`,
    transferFlight: (from: string, km: number, rail?: boolean) =>
      `About ${km} km from ${from} — usually a flight${rail ? ' (both towns have a railway station, so a train / night train is worth checking too)' : ''}. This is a travel day: check out, get to the airport, check in, fly, immigration, get to the new hotel; only one or two places near the hotel in the evening. Adjust the times to your tickets.`,
    transferLong: (from: string, km: number, h: string, winter: boolean, rail?: boolean) =>
      `About ${km} km by road from ${from} (about ${h} of driving, no stops). ${
        rail === true ? 'Options: train (including night trains), flight or long-distance bus' : rail === false ? 'No railway between them (one has no station nearby): fly (possibly with a change) or take a long-distance bus (may be seasonal)' : 'Options: flight or long-distance bus; check the rail operator for trains'
      } — compare times and prices before booking${winter ? '; in winter (icy roads, short days) driving is not advised' : ''}. This is a travel day, with only one or two places near the hotel in the evening.`,
    winterDrive: 'Winter roads can be icy and days are short: if you drive, make sure the car has winter tyres and travel in daylight — or take the bus / train.',
    arriveTitle: (to: string) => `Land and head into ${to}`,
    flightOutTitle: (from: string, to: string) => `Flight day: ${from ? `${from} to ` : 'fly to '}${to}`,
    flightHomeTitle: (from: string, to: string) => `Flight home: ${from} to ${to || 'home'}`,
    flightDayNote: 'This day is only the journey (the flight day you mentioned), with no sightseeing. Tell me the flight times to add them.',
    provisional: ' (provisional — pending flight times)',
    arriveKnown: (from: string, landed: string, ready: string) => `${from ? `Flying in from ${from}. ` : ''}Landing at the airport at ${landed}; about 2 hours for immigration, bags and getting to the hotel — sightseeing starts after about ${ready}.`,
    arriveUnknown: (from: string) => `${from ? `Coming from ${from}. ` : ''}Flight time not known yet: planned as landing around noon, with one or two places near the hotel in the afternoon. Adjust once you know your flight.`,
    leaveTitle: (from: string) => `Leave ${from} for the airport`,
    leaveKnown: (time: string) => `Flight at ${time}: leave the city at this time, about 3.5 hours before (getting there, check-in, security).`,
    leaveUnknown: 'Return time not known yet: planned as leaving for the airport around noon, with one or two places near the hotel in the morning. Adjust to your flight.',
    freeTitle: 'Free time',
    freeNote: 'Left open on purpose: wander, shop, rest at the hotel, or fit in something you missed.',
    busy: (names: string) => `${names}: very popular — to avoid the crowds, be there at opening time or go late in the day.`,
    hot: 'Hot weather: outdoor places are kept to the morning and evening, indoor ones around midday. Drink plenty and use sun protection.',
    duration: (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`),
    sun: (rise: string, set: string) => `Sunrise ${rise} · sunset ${set} (astronomical calculation); outdoor sights are kept in daylight where possible.`,
    climate: (min: number, max: number, wet: number, years: number[]) =>
      `What these days were like in ${years[0]}–${years[years.length - 1]} (observations via Open-Meteo, not a forecast): lows around ${Math.round(min)}°C, highs around ${Math.round(max)}°C, ${min > 2 ? 'rain' : 'rain or snow'} on about ${wet}% of days. Pack for that.`,
    holiday: (name: string) => `Public holiday (${name}): many shops, restaurants and sights are closed or keep short hours — check each one before you go.`,
    polarNight: 'Polar night: the sun does not rise on this day (astronomical calculation). Plan outdoor time with care.',
    extraInfo: 'One of your must-dos: book it locally (operator, time and price not checked yet; book early in high season, with free cancellation).',
    auroraTitle: 'Evening: aurora (decide from the forecast)',
    auroraInfo: 'These evenings are kept for the aurora: check the aurora (Kp) and cloud forecasts in the late afternoon; if they look good, go somewhere dark outside town, otherwise rest. Seeing it depends on the weather and the sun — never guaranteed.',
    midnightSun: 'Midnight sun: the sun does not set on this day (astronomical calculation).',
    emptyCity: (city: string) => `No reliable sights were found around ${city} (Wikidata / OpenStreetMap), so this day is left open — add places from Sights, or keep it as a rest / flexible day.`,
  },
}

const minutesBetween = (a: string, b: string) => Number(b.slice(0, 2)) * 60 + Number(b.slice(3)) - (Number(a.slice(0, 2)) * 60 + Number(a.slice(3)))

/** A suggested stay as a trip activity: check-in at 15:00, nights, the listing's details, not booked. */
function stayActivity(st: StaySuggestion, lang: 'zh' | 'en'): ActivityInput {
  const zh = lang === 'zh'
  const alt = st.alternatives.map((a) => `· ${a.name}${a.address ? `（${a.address}）` : ''}`).join('\n')
  return {
    startTime: '15:00',
    title: `${zh ? '住宿：' : 'Stay: '}${st.name}`,
    placeName: st.name,
    address: st.address,
    latlng: st.latlng,
    nights: st.nights,
    durationProvenance: 'unavailable',
    costProvenance: 'unavailable',
    info: [
      zh ? '规划器建议的住宿（市中心附近，OpenStreetMap 记录）：还没有预订，价格和空房都没有查，请自己比较后预订。' : 'Suggested stay (near the centre, OpenStreetMap listing): not booked; price and availability not checked — compare and book yourself.',
      st.phone ? `☎ ${st.phone}` : '',
      st.website ?? '',
      alt ? `${zh ? '附近也可以比较：' : 'Also nearby, to compare:'}\n${alt}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    notes: '',
    sourceProvider: 'geoapify',
    sourceUrl: st.osmUrl,
    externalId: null,
  }
}

function activityFor(item: PlanItem, byId: Map<string, Candidate>, lang: 'zh' | 'en', diet?: PlanInput['diet']): ActivityInput {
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
      title: nameOf(c) + (v.includesLunch ? (servesFood(c) ? tx.lunchHere : tx.lunchInside) : ''),
      description: descOf(c),
      durationMin: v.visitMin,
      durationProvenance: 'estimated',
      costProvenance: 'unavailable',
      notes: [
        c.openingHours ? tx.hoursOsm(c.openingHours) : closesEarly(c) ? tx.hoursEarly : tx.hours,
        v.travelMin != null && v.travelMode ? tx.travel(v.travelMode, v.travelMin, v.travelSource === 'routed') : v.legKm !== null ? tx.km(v.legKm) : '',
      ]
        .filter(Boolean)
        .join('\n'),
      ...(v.travelMode ? { transportMode: v.travelMode === 'walk' ? ('walk' as const) : v.travelMode === 'transit' ? ('transit' as const) : ('taxi' as const) } : {}),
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
      notes: c ? (c.openingHours ? tx.mealOsm(c.openingHours) : tx.mealHours) : diet ? tx.noMealDiet(diet) : tx.noMeal,
      ...(c ? {} : { sourceProvider: 'planner' }),
    }
  }
  if (item.kind === 'transfer' && item.edge && item.flightDay) {
    const out = item.edge === 'arrive'
    return {
      startTime: item.start,
      title: out ? tx.flightOutTitle(item.fromName, item.toName) : tx.flightHomeTitle(item.fromName, item.toName),
      transportMode: 'flight',
      notes: tx.flightDayNote,
      sourceProvider: 'planner',
    }
  }
  if (item.kind === 'transfer' && item.edge) {
    const arrive = item.edge === 'arrive'
    return {
      startTime: item.start,
      title: (arrive ? tx.arriveTitle(item.toName) : tx.leaveTitle(item.fromName)) + (item.timeKnown ? '' : tx.provisional),
      durationMin: minutesBetween(item.start, item.end),
      durationProvenance: 'estimated',
      transportMode: 'flight',
      notes: arrive ? (item.timeKnown ? tx.arriveKnown(item.fromName, item.start, item.end) : tx.arriveUnknown(item.fromName)) : item.timeKnown ? tx.leaveKnown(item.end) : tx.leaveUnknown,
      sourceProvider: 'planner',
    }
  }
  if (item.kind === 'transfer') {
    const routed = item.source === 'routed'
    return {
      startTime: item.start,
      title: tx.transferTitle(item.toName),
      durationMin: minutesBetween(item.start, item.end),
      durationProvenance: 'estimated',
      transportMode: item.long ? 'other' : item.mode === 'flight' ? 'flight' : item.mode === 'train' ? 'transit' : 'drive',
      notes: item.long
        ? tx.transferLong(item.fromName, item.km, tx.duration(item.minutes), !!item.winter, item.rail)
        : item.mode === 'flight'
          ? tx.transferFlight(item.fromName, item.km, item.rail)
          : item.mode === 'train'
            ? tx.transferTrain(item.fromName, tx.duration(item.minutes))
            : tx.transferDrive(item.fromName, tx.duration(item.minutes), item.km, routed) + (item.winter ? ` ${tx.winterDrive}` : ''),
      sourceProvider: routed ? 'geoapify' : 'planner',
    }
  }
  if (item.free) return { startTime: item.start, title: tx.freeTitle, durationMin: minutesBetween(item.start, item.end), durationProvenance: 'estimated', notes: tx.freeNote, sourceProvider: 'planner' }
  return { startTime: item.start, title: tx.rest, durationMin: minutesBetween(item.start, item.end), durationProvenance: 'estimated', notes: tx.restNote, sourceProvider: 'planner' }
}

/** Short daylight, polar days and cities without sights get a note on that day of the saved trip. */
export function dayNotes(d: PlanDay, input: PlanInput, tx: (typeof TEXT)['zh']): string {
  const lines: string[] = []
  const sun = d.sun
  if (sun === 'polar_night') lines.push(tx.polarNight)
  else if (sun === 'midnight_sun') lines.push(tx.midnightSun)
  else if (sun && minutesBetween(sun.rise, sun.set) < 10 * 60) lines.push(tx.sun(sun.rise, sun.set))
  if (d.climate) lines.push(tx.climate(d.climate.minC, d.climate.maxC, Math.round(d.climate.wetDayShare * 100), d.climate.years))
  if (d.holiday) lines.push(tx.holiday(d.holiday))
  if (d.hot) lines.push(tx.hot)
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
  // The app's text is also kept in the other language, so the handbook in English (or Chinese) is whole.
  const other: 'zh' | 'en' = opts.lang === 'zh' ? 'en' : 'zh'
  const ox = TEXT[other]
  const byId = new Map(candidates.map((c) => [c.id, c]))
  const trip = createTrip(db, {
    name: opts.name?.trim() || tx.trip(input.destination.name),
    destinationName: input.destination.name,
    countryCode: input.destination.countryCode,
    countryCodes: segmentsOf(input).map((s) => s.destination.countryCode).filter((c): c is string => Boolean(c)),
    cityName: input.destination.name,
    latlng: input.destination.latlng,
    startDate: input.startDate,
    endDate: input.endDate,
    travellers: input.travellers,
    budget: input.budget,
    currency: input.currency,
    notes: [needsLine(input, opts.lang), tx.notes(new Date().toISOString().slice(0, 10), input.via === 'assistant')].filter(Boolean).join('\n\n'),
  }, opts.userId)
  setTripNotesAlt(db, trip.id, { lang: other, notes: [needsLine(input, other), ox.notes(new Date().toISOString().slice(0, 10), input.via === 'assistant')].filter(Boolean).join('\n\n') })
  try {
    plan.days.forEach((d, i) => {
      const day = trip.days[i]
      // The planner's lines (hours, travel time, caveats) are app facts, apart from the traveller's notes.
      for (const item of d.items) {
        const a = activityFor(item, byId, opts.lang, input.diet)
        const o = activityFor(item, byId, other, input.diet)
        createActivity(db, trip.id, day.id, { ...a, info: a.notes ?? '', notes: '', alt: { lang: other, title: o.title, info: o.notes ?? '', placeName: o.placeName ?? null, description: o.description ?? '' } })
      }
      for (const st of (plan.stays ?? []).filter((x) => x.dayIndex === i)) {
        const a = stayActivity(st, opts.lang)
        const o = stayActivity(st, other)
        createActivity(db, trip.id, day.id, { ...a, alt: { lang: other, title: o.title, info: o.info ?? '' } })
      }
      // A must-do keeps the traveller's own words as its title; only the app's line is translated.
      for (const x of d.extras ?? []) createActivity(db, trip.id, day.id, { title: x.need, info: tx.extraInfo, notes: '', sourceProvider: 'planner', alt: { lang: other, title: x.need, info: ox.extraInfo } })
      if (d.aurora) createActivity(db, trip.id, day.id, { startTime: '21:00', title: tx.auroraTitle, info: tx.auroraInfo, notes: '', sourceProvider: 'planner', alt: { lang: other, title: ox.auroraTitle, info: ox.auroraInfo } })
      let notes = dayNotes(d, input, tx)
      let notesOther = dayNotes(d, input, ox)
      // Fewer crowds wanted, yet a very famous place is in the day: go early.
      if (input.popularity === 'offbeat') {
        const busy = d.items
          .filter((x): x is VisitItem => x.kind === 'visit')
          .map((v) => byId.get(v.candidateId))
          .filter((c): c is Candidate => !!c && c.sitelinks > BUSY_SITELINKS)
          .map((c) => (opts.lang === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.id)
        if (busy.length) {
          notes = [notes, tx.busy(busy.join(opts.lang === 'zh' ? '、' : ', '))].filter(Boolean).join('\n')
          const busyOther = d.items
            .filter((x): x is VisitItem => x.kind === 'visit')
            .map((v) => byId.get(v.candidateId))
            .filter((c): c is Candidate => !!c && c.sitelinks > BUSY_SITELINKS)
            .map((c) => (other === 'zh' ? (c.name.zh ?? c.name.en) : (c.name.en ?? c.name.zh)) ?? c.id)
          notesOther = [notesOther, ox.busy(busyOther.join(other === 'zh' ? '、' : ', '))].filter(Boolean).join('\n')
        }
      }
      if (notes) updateDayNotes(db, trip.id, day.id, notes, notesOther ? { lang: other, notes: notesOther } : null)
    })
  } catch (e) {
    deleteTrip(db, trip.id)
    throw e
  }
  save(db, { ...row, trip_id: trip.id })
  return { tripId: trip.id }
}
