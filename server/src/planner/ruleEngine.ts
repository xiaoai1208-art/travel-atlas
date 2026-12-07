import { classify, TYPE_RULES } from './categories.js'

const TYPE_WEIGHT_KEYS = TYPE_RULES
import { isOpenDuring } from './openingHours.js'
import { haversineKm } from './geo.js'
import type { Candidate, DaySun, DayWarning, MealItem, Pace, PlanDay, PlanInput, PlanItem, PlanningEngine, PlanWarning, Transfer, VisitItem, Weather, TravelLookup } from './types.js'
import { localSun } from './sun.js'
import { isWet } from './weather.js'

/**
 * Rule-based itinerary engine. Deterministic: the same input gives the same plan.
 *
 * 1. Score real places: fame (Wikipedia editions) × match with the chosen preferences
 *    × keyword match × World Heritage × closeness to the centre.
 * 2. Take as many as the pace allows and group them geographically, one group per day
 *    (k-means with a per-day capacity), so a day stays in one part of the city.
 * 3. Give rainy forecast days the most indoor group.
 * 4. Order each day as a short path (nearest neighbour + 2-opt) and lay it out in time
 *    with lunch, dinner, rest breaks and a fixed margin between stops; drop what does
 *    not fit before the pace's latest finish.
 */

type PaceRule = { perDay: number; start: number; latestEnd: number; buffer: number; lunch: number; restAfter: number; rest: number; dinner: number }

export const PACE_RULES: Record<Pace, PaceRule> = {
  relaxed: { perDay: 3, start: 9 * 60 + 30, latestEnd: 18 * 60, buffer: 45, lunch: 90, restAfter: 150, rest: 30, dinner: 90 },
  moderate: { perDay: 4, start: 9 * 60, latestEnd: 19 * 60, buffer: 30, lunch: 60, restAfter: 210, rest: 20, dinner: 90 },
  intensive: { perDay: 5, start: 8 * 60 + 30, latestEnd: 20 * 60, buffer: 20, lunch: 45, restAfter: 0, rest: 0, dinner: 75 },
}

const LUNCH_FROM = 11 * 60 + 30
const DINNER_FROM = 18 * 60 + 30
const MUSEUM_LATE = 17 * 60
const LONG_LEG_KM = 8
const LONG_DAY_KM = 20
const LUNCH_RADIUS_KM = 1.5
const DINNER_RADIUS_KM = 2
const NIGHT_MARKET = 'Q1962840'
const RESTAURANT = 'Q11707'
/** Hawker centre, food hall, food court, marketplace, market hall. */
const LOCAL_FOOD = new Set(['Q863425', 'Q18355750', 'Q1192284', 'Q330284', 'Q2080521'])

export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`
const minutesOf = (s: string) => {
  const [h, m] = s.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

/** What bounds a day besides the pace: arriving from another city, and daylight for outdoor places. */
export type DayLimits = { transfer?: Transfer | null; sun?: DaySun | null }

/** Outdoor visits may finish this long after sunset (dusk is still usable). */
const DUSK_MIN = 20

export function sunFor(date: string, latlng: [number, number], weather: Weather): DaySun | null {
  const s = localSun(date, latlng, weather.utcOffsetSec)
  if (s === null) return null
  if (typeof s === 'string') return s
  return { rise: hhmm(Math.max(0, s.rise)), set: hhmm(Math.min(24 * 60 - 1, s.set)) }
}
/** Parks, nature, zoos, viewpoints and open-air ruins need daylight; buildings (churches, museums) do not. */
const DAYLIGHT_TYPES = new Set(['Q43501', 'Q22698', 'Q1107656', 'Q167346', 'Q6017969', 'Q40080', 'Q2143825', 'Q839954', 'Q109607'])
export function needsDaylight(c: Pick<Candidate, 'indoor' | 'categories' | 'typeIds'>): boolean {
  return !c.indoor && (c.categories.includes('nature') || c.typeIds.some((t) => DAYLIGHT_TYPES.has(t)))
}

/**
 * When daylight is short, put buildings (museums, churches) before sunrise and after sunset and
 * keep parks / nature in between. Unchanged when every daylight place already fits in daylight.
 */
export function daylightOrder<T extends Pick<Candidate, 'indoor' | 'categories' | 'typeIds' | 'visitMin'>>(visits: T[], startMin: number, bufferMin: number, sun: DaySun | null | undefined): T[] {
  if (!sun || typeof sun !== 'object') return visits
  const rise = minutesOf(sun.rise) - DUSK_MIN
  const set = minutesOf(sun.set) + DUSK_MIN
  let t = startMin
  let fits = true
  for (const c of visits) {
    if (needsDaylight(c) && (t < rise || t + c.visitMin > set)) fits = false
    t += c.visitMin + bufferMin
  }
  if (fits) return visits
  const outdoor = visits.filter(needsDaylight)
  const indoor = visits.filter((c) => !needsDaylight(c))
  const morning: T[] = []
  let m = startMin
  while (indoor.length && outdoor.length && m + indoor[0]!.visitMin <= rise + 30) {
    const c = indoor.shift()!
    morning.push(c)
    m += c.visitMin + bufferMin
  }
  return [...morning, ...outdoor, ...indoor]
}

/** When the first visit of a day can start: the pace's start, or after the journey from the previous city. */
export function dayStartMin(pace: Pace, transfer: Transfer | null | undefined): number {
  const rule = PACE_RULES[pace]
  if (!transfer) return rule.start
  return rule.start + (transfer.mode === 'flight' ? FLIGHT_DAY_MIN : transfer.minutes) + rule.buffer
}

const limitsOf = (day: Pick<PlanDay, 'sun' | 'transfer'>): DayLimits => ({ sun: day.sun ?? null, transfer: day.transfer ?? null })

export function datesBetween(start: string, end: string): string[] {
  const out: string[] = []
  const d = new Date(`${start}T00:00:00Z`)
  const last = new Date(`${end}T00:00:00Z`)
  while (d <= last && out.length < 366) {
    out.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

/** Long visits take up more of a day. */
const slots = (c: Candidate, perDay: number) => (c.visitMin >= 240 ? Math.max(1, perDay - 1) : c.visitMin >= 150 ? 2 : 1)

export function scoreCandidate(c: Candidate, input: PlanInput): number {
  const prefs = input.preferences
  const matches = c.categories.filter((x) => prefs.includes(x)).length
  let s = Math.log2(2 + c.sitelinks)
  // Lesser-known on request: still notable (has Wikipedia articles), but the most famous sights weigh less.
  if (input.popularity === 'offbeat') s *= c.sitelinks > 40 ? 0.55 : c.sitelinks > 15 ? 0.8 : c.sitelinks >= 1 ? 1.2 : 0.9
  else if (input.popularity === 'balanced') s = Math.log2(2 + Math.min(c.sitelinks, 40))
  const avoid = input.avoid ?? []
  if (avoid.length && c.categories.length) {
    const hit = c.categories.filter((x) => avoid.includes(x)).length
    if (hit === c.categories.length) s *= 0.15
    else if (hit > 0) s *= 0.6
  }
  if (input.boostIds?.includes(c.id)) s *= 2.5
  // Signature sights stay in the running even when they do not match the chosen interests.
  s *= prefs.length === 0 ? 1 : matches > 0 ? 1 + 0.5 * Math.min(matches, 2) : 0.65
  // Generic places (city parks, malls…) rank low unless the traveller asked for that kind of place.
  const weight = classify(c.typeIds).weight
  s *= matches > 0 ? Math.sqrt(weight) : weight
  if (c.whs) s *= 1.2
  const text = [c.name.zh, c.name.en, c.description.zh, c.description.en].filter(Boolean).join(' ').toLowerCase()
  if (input.keywords.some((k) => k.trim() && text.includes(k.trim().toLowerCase()))) s *= 1.6
  s *= 1 - 0.35 * Math.min(c.distanceFromCentreKm / Math.max(1, input.destination.radiusKm), 1)
  return s
}

function ranked(candidates: Candidate[], input: PlanInput): Candidate[] {
  const scores = new Map(candidates.map((c) => [c.id, scoreCandidate(c, input)]))
  return candidates.filter((c) => !c.mealOnly).sort((a, b) => scores.get(b.id)! - scores.get(a.id)! || a.id.localeCompare(b.id))
}

function centroid(cs: Candidate[]): [number, number] {
  return [cs.reduce((s, c) => s + c.latlng[0], 0) / cs.length, cs.reduce((s, c) => s + c.latlng[1], 0) / cs.length]
}

/** Capacity-limited k-means: k groups of at most `cap` slots each. Input must be sorted best-first. */
export function clusterize(items: Candidate[], k: number, cap: number, perDay: number): Candidate[][] {
  if (k <= 0 || items.length === 0) return []
  // Farthest-point initialisation starting from the best place.
  const centres: Array<[number, number]> = [items[0].latlng]
  while (centres.length < k) {
    let best = items[0]
    let bestD = -1
    for (const c of items) {
      const d = Math.min(...centres.map((x) => haversineKm(x, c.latlng)))
      if (d > bestD) {
        bestD = d
        best = c
      }
    }
    centres.push(best.latlng)
  }
  let groups: Candidate[][] = []
  for (let iter = 0; iter < 8; iter++) {
    groups = centres.map(() => [])
    const load = centres.map(() => 0)
    const pairs: Array<{ c: Candidate; g: number; d: number }> = []
    for (const c of items) centres.forEach((x, g) => pairs.push({ c, g, d: haversineKm(x, c.latlng) }))
    pairs.sort((a, b) => a.d - b.d)
    const placed = new Set<string>()
    for (const p of pairs) {
      if (placed.has(p.c.id)) continue
      const w = slots(p.c, perDay)
      if (load[p.g] + w > cap) continue
      groups[p.g].push(p.c)
      load[p.g] += w
      placed.add(p.c.id)
    }
    // Anything that did not fit goes to the least-loaded group.
    for (const c of items) {
      if (placed.has(c.id)) continue
      const g = load.indexOf(Math.min(...load))
      groups[g].push(c)
      load[g] += slots(c, perDay)
    }
    const next = groups.map((g, i) => (g.length ? centroid(g) : centres[i]))
    const moved = next.some((x, i) => haversineKm(x, centres[i]) > 0.05)
    next.forEach((x, i) => (centres[i] = x))
    if (!moved) break
  }
  return balanceGroups(groups.filter((g) => g.length > 0), perDay)
}

/** How spread out a day is: total distance of its places from their centre. */
function spread(g: Candidate[]): number {
  if (g.length < 2) return 0
  const c = centroid(g)
  return g.reduce((s, x) => s + haversineKm(c, x.latlng), 0)
}

/**
 * Swap places between days when that makes both days more compact (capacity-limited k-means can
 * leave one far-away place in a day, e.g. a beach paired with an old-town day). Only swaps places of
 * equal size, so day capacities are unchanged.
 */
export function balanceGroups(groups: Candidate[][], perDay: number): Candidate[][] {
  const gs = groups.map((g) => [...g])
  for (let pass = 0; pass < 4; pass++) {
    let improved = false
    for (let i = 0; i < gs.length; i++) {
      for (let j = i + 1; j < gs.length; j++) {
        for (let a = 0; a < gs[i].length; a++) {
          for (let b = 0; b < gs[j].length; b++) {
            const x = gs[i][a]
            const y = gs[j][b]
            if (slots(x, perDay) !== slots(y, perDay)) continue
            const before = spread(gs[i]) + spread(gs[j])
            const gi = gs[i].map((c, k) => (k === a ? y : c))
            const gj = gs[j].map((c, k) => (k === b ? x : c))
            if (spread(gi) + spread(gj) < before - 0.5) {
              gs[i] = gi
              gs[j] = gj
              improved = true
            }
          }
        }
      }
    }
    if (!improved) break
  }
  return gs
}


/** Short open path: start nearest the centre, nearest neighbour, then 2-opt. */
export function orderDay(cs: Candidate[], start: [number, number], cost?: (a: Candidate, b: Candidate) => number): Candidate[] {
  if (cs.length <= 2 && !cost) return [...cs].sort((a, b) => haversineKm(start, a.latlng) - haversineKm(start, b.latlng))
  const step = cost ?? ((a: Candidate, b: Candidate) => haversineKm(a.latlng, b.latlng))
  const pathCost = (p: Candidate[]) => p.slice(1).reduce((s, c, i) => s + step(p[i], c), 0)
  const rest = [...cs]
  rest.sort((a, b) => haversineKm(start, a.latlng) - haversineKm(start, b.latlng))
  const path = [rest.shift()!]
  while (rest.length) {
    const last = path[path.length - 1]
    rest.sort((a, b) => step(last, a) - step(last, b))
    path.push(rest.shift()!)
  }
  let improved = true
  while (improved) {
    improved = false
    for (let i = 1; i < path.length - 1; i++) {
      for (let j = i + 1; j < path.length; j++) {
        const candidate = [...path.slice(0, i), ...path.slice(i, j + 1).reverse(), ...path.slice(j + 1)]
        if (pathCost(candidate) + 1e-9 < pathCost(path)) {
          path.splice(0, path.length, ...candidate)
          improved = true
        }
      }
    }
  }
  return path
}

function mealSuggestion(
  food: Candidate[],
  anchor: [number, number] | null,
  meal: 'lunch' | 'dinner',
  usedFood: Set<string>,
  when?: { date: string; from: number; to: number },
): { id: string | null; km: number | null } {
  if (!anchor) return { id: null, km: null }
  const radius = meal === 'lunch' ? LUNCH_RADIUS_KM : DINNER_RADIUS_KM
  let best: Candidate | null = null
  let bestScore = Infinity
  for (const f of food) {
    if (usedFood.has(f.id)) continue
    const d = haversineKm(anchor, f.latlng)
    if (d > radius) continue
    // Prefer places that are food destinations in their own right (hawker centres, food courts,
    // markets, night markets for dinner, restaurants notable enough to have a Wikipedia article)
    // over branches of chains, which Wikidata also lists but which have no articles.
    // Recorded opening hours (OpenStreetMap): never send people to a place that is closed then;
    // prefer places known to be open over places whose hours are unknown.
    const open = when ? isOpenDuring(f.openingHours, when.date, when.from, when.to) : null
    if (open === false) continue
    const local = f.typeIds.some((t) => LOCAL_FOOD.has(t))
    const branch = (f.typeIds.includes(RESTAURANT) && f.sitelinks === 0) || !!f.brand
    const s =
      d -
      (meal === 'dinner' && f.typeIds.includes(NIGHT_MARKET) ? 0.7 : 0) -
      (local ? 0.4 : 0) +
      (branch ? 1.2 : 0) -
      Math.min(f.sitelinks, 20) * 0.02 -
      (open === true ? 0.35 : 0) -
      (f.cuisine?.length ? 0.05 : 0)
    if (s < bestScore) {
      bestScore = s
      best = f
    }
  }
  if (!best) return { id: null, km: null }
  usedFood.add(best.id)
  return { id: best.id, km: Math.round(haversineKm(anchor, best.latlng) * 10) / 10 }
}

type ScheduleResult = { items: PlanItem[]; trimmed: Candidate[]; warnings: DayWarning[]; totalKm: number }

/** Lay out one day's ordered visits in time. With `trim`, visits that would end too late are dropped. */
const WALK_KMH = 4.5
const WALK_MAX_KM = 1.5
/**
 * How to get from one stop to the next: on foot when the road distance is short, otherwise by car/taxi.
 * Uses the road network when the service gave it a route, else an estimate from straight-line distance.
 */
export function legTravel(a: Candidate, b: Candidate, travel?: TravelLookup): { min: number; mode: 'walk' | 'drive'; source: 'routed' | 'estimated' } {
  const routed = travel?.(a.id, b.id) ?? null
  const roadKm = routed?.km ?? haversineKm(a.latlng, b.latlng) * 1.3
  if (roadKm <= WALK_MAX_KM) return { min: Math.max(3, Math.round((roadKm / WALK_KMH) * 60)), mode: 'walk', source: routed ? 'routed' : 'estimated' }
  // + 10 minutes to find a taxi / park.
  const driveMin = routed ? routed.min : (roadKm / 25) * 60 + 5
  return { min: Math.round(driveMin + 10), mode: 'drive', source: routed ? 'routed' : 'estimated' }
}

export function scheduleDay(
  visits: Candidate[],
  pace: Pace,
  food: Candidate[],
  usedFood: Set<string>,
  trim: boolean,
  date?: string,
  travel?: TravelLookup,
  limits: DayLimits = {},
): ScheduleResult {
  const rule = PACE_RULES[pace]
  const items: PlanItem[] = []
  const trimmed: Candidate[] = []
  const warnings = new Set<DayWarning>()
  let t = rule.start

  // Arriving from another city: the journey opens the day and the sights start after it.
  if (limits.transfer) {
    const tr = limits.transfer
    const minutes = tr.mode === 'flight' ? FLIGHT_DAY_MIN : tr.minutes
    items.push({ kind: 'transfer', ...tr, start: hhmm(t), end: hhmm(t + minutes) })
    t += minutes + rule.buffer
  }
  // A journey through lunchtime means eating on the way.
  const lunchOnTheWay = !!limits.transfer && t > 13 * 60 + 30

  // Daylight: with a sunset, outdoor places go first when the day would otherwise run past it.
  const sun = limits.sun ?? null
  const darkAll = sun === 'polar_night'
  const sunset = sun && typeof sun === 'object' ? minutesOf(sun.set) : null
  const sunrise = sun && typeof sun === 'object' ? minutesOf(sun.rise) : null
  if (trim) visits = daylightOrder(visits, t, rule.buffer, sun)
  let lunchDone = lunchOnTheWay
  let sinceBreak = 0
  let prev: Candidate | null = null
  let totalKm = 0

  const addLunch = (at: number, anchor: [number, number] | null) => {
    const s = mealSuggestion(food, anchor, 'lunch', usedFood, date ? { date, from: at, to: at + Math.min(rule.lunch, 45) } : undefined)
    const m: MealItem = { kind: 'meal', meal: 'lunch', start: hhmm(at), end: hhmm(at + rule.lunch), suggestionId: s.id, suggestionKm: s.km }
    items.push(m)
    lunchDone = true
    sinceBreak = 0
    return at + rule.lunch
  }

  for (const c of visits) {
    if (!lunchDone && (t >= LUNCH_FROM || (t >= 11 * 60 && t + c.visitMin > 13 * 60 + 30 && c.visitMin < 240))) {
      t = addLunch(Math.max(t, LUNCH_FROM), prev?.latlng ?? c.latlng)
    } else if (rule.restAfter && sinceBreak >= rule.restAfter) {
      items.push({ kind: 'rest', start: hhmm(t), end: hhmm(t + rule.rest) })
      t += rule.rest
      sinceBreak = 0
    }
    // The gap after each visit (pace buffer) covers short trips; a longer trip pushes the start back.
    const leg = prev ? legTravel(prev, c, travel) : null
    if (leg && leg.min > rule.buffer && items[items.length - 1]?.kind === 'visit') t += leg.min - rule.buffer
    // A park or nature stop before sunrise waits for first light (with only buildings left, the wait is short).
    if (needsDaylight(c) && sunrise !== null && t < sunrise - DUSK_MIN) t = sunrise - DUSK_MIN
    const end = t + c.visitMin
    const hasVisit = items.some((i) => i.kind === 'visit')
    if (needsDaylight(c) && (darkAll || (sunset !== null && end > sunset + DUSK_MIN))) {
      // Outdoors in the dark: an automatic plan leaves it for another day; a user's own order is kept with a warning.
      if (trim && !darkAll) {
        trimmed.push(c)
        warnings.add('after_dark')
        continue
      }
      warnings.add('after_dark')
    }
    if (end > rule.latestEnd && hasVisit) {
      if (trim) {
        trimmed.push(c)
        continue
      }
      warnings.add('late_finish')
    }
    const legKm = prev ? Math.round(haversineKm(prev.latlng, c.latlng) * 10) / 10 : null
    if (legKm !== null) {
      totalKm += legKm
      if (legKm > LONG_LEG_KM) warnings.add('long_distance')
    }
    const visit: VisitItem = { kind: 'visit', candidateId: c.id, start: hhmm(t), end: hhmm(end), visitMin: c.visitMin, legKm }
    if (leg) {
      visit.travelMin = leg.min
      visit.travelMode = leg.mode
      visit.travelSource = leg.source
    }
    if (!lunchDone && t < 12 * 60 && end >= 14 * 60) {
      visit.includesLunch = true
      lunchDone = true
      sinceBreak = 0
    }
    items.push(visit)
    if (c.categories.includes('museums') && end > MUSEUM_LATE) warnings.add('museum_late')
    sinceBreak += c.visitMin
    t = end + rule.buffer
    prev = c
  }

  const visitsDone = items.filter((i): i is VisitItem => i.kind === 'visit')
  if (visitsDone.length > 0 || limits.transfer) {
    if (!lunchDone) t = addLunch(Math.max(t - rule.buffer, 12 * 60), prev?.latlng ?? null)
    const at = Math.max(t - rule.buffer, DINNER_FROM)
    const s = mealSuggestion(food, prev?.latlng ?? null, 'dinner', usedFood, date ? { date, from: at, to: at + Math.min(rule.dinner, 60) } : undefined)
    items.push({ kind: 'meal', meal: 'dinner', start: hhmm(at), end: hhmm(at + rule.dinner), suggestionId: s.id, suggestionKm: s.km })
  }
  if (totalKm > LONG_DAY_KM) warnings.add('long_distance')
  if (trimmed.length) warnings.add('trimmed')
  return { items, trimmed, warnings: [...warnings], totalKm: Math.round(totalKm * 10) / 10 }
}

type Shell = Pick<PlanDay, 'date' | 'weather' | 'rainy' | 'sun' | 'transfer'>

function dayShell(date: string, weather: Weather, latlng: [number, number], transfer: PlanDay['transfer'] = null): Shell {
  const w = weather.byDate[date] ?? null
  return { date, weather: w, rainy: w ? isWet(w.weatherCode, w.precipitationProbability) : false, sun: sunFor(date, latlng, weather), transfer }
}
const shellOf = (day: PlanDay): Shell => ({ date: day.date, weather: day.weather, rainy: day.rainy, sun: day.sun ?? null, transfer: day.transfer ?? null })

function finishDay(shell: Shell, visits: Candidate[], r: ScheduleResult, perDay: number): PlanDay {
  const warnings = [...r.warnings]
  const kept = visits.filter((v) => !r.trimmed.includes(v))
  if (shell.rainy && kept.length > 0) {
    const indoorMin = kept.filter((v) => v.indoor).reduce((s, v) => s + v.visitMin, 0)
    const allMin = kept.reduce((s, v) => s + v.visitMin, 0)
    if (indoorMin / allMin < 0.5) warnings.push('rain_outdoor')
  }
  if (kept.length < Math.min(2, perDay) && !(shell.transfer && kept.length > 0)) warnings.push('few_places')
  const out: PlanDay = { ...shell, items: r.items, totalKm: r.totalKm, warnings }
  if (!out.transfer) delete out.transfer
  return out
}

function visitIds(day: PlanDay): string[] {
  return day.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId)
}
function mealIds(day: PlanDay): string[] {
  return day.items.filter((i): i is MealItem => i.kind === 'meal' && i.suggestionId !== null).map((i) => i.suggestionId!)
}

function forecastWarning(dates: string[], weather: Weather): PlanWarning[] {
  const covered = dates.filter((d) => weather.byDate[d]).length
  return covered === 0 ? ['forecast_none'] : covered < dates.length ? ['forecast_partial'] : []
}


const FILL_RADIUS_KM = 3
/** A flight between cities: half a day, without guessing the exact time. */
const FLIGHT_DAY_MIN = 4 * 60

/**
 * Top up a day that finishes early with the best unused places close to the day's route,
 * as long as they still fit before the pace's latest finish. Keeps days in one area.
 */
function fillDay(
  visits: Candidate[],
  pool: Candidate[],
  taken: Set<string>,
  input: PlanInput,
  food: Candidate[],
  usedFood: Set<string>,
  preferIndoor: boolean,
  limits: DayLimits = {},
): Candidate[] {
  const rule = PACE_RULES[input.pace]
  let day = [...visits]
  if (day.length === 0) return day
  for (let guard = 0; guard < rule.perDay + 4; guard++) {
    const trial = scheduleDay(day, input.pace, food, new Set(usedFood), true, undefined, undefined, limits)
    const lastVisit = [...trial.items].reverse().find((i) => i.kind === 'visit') as VisitItem | undefined
    if (!lastVisit) break
    const [h, m] = lastVisit.end.split(':').map(Number)
    const freeMin = rule.latestEnd - (h * 60 + m) - rule.buffer
    // perDay is the usual number of places; short visits (45-minute temples) leave whole afternoons
    // empty, so a day keeps filling while there is real time left, up to two extra places.
    const extra = day.length >= rule.perDay
    // Extra places only for a real gap (2 h+), never the last few spare places (kept as alternatives),
    // and on a rainy day only indoor ones.
    if (freeMin < 45 || day.length >= rule.perDay + 2 || (extra && freeMin < 120)) break
    if (extra && pool.filter((c) => !taken.has(c.id) && !c.mealOnly).length <= 4) break
    const near = (c: Candidate) => Math.min(...day.map((v) => haversineKm(v.latlng, c.latlng)))
    const options = pool
      .filter((c) => !taken.has(c.id) && c.visitMin <= freeMin && near(c) <= FILL_RADIUS_KM)
      .filter((c) => !extra || !preferIndoor || c.indoor)
      .filter((c) => input.preferences.length === 0 || c.categories.some((x) => input.preferences.includes(x)))
      .map((c) => ({ c, v: scoreCandidate(c, input) * (1 - near(c) / (FILL_RADIUS_KM + 0.5)) * (preferIndoor && c.indoor ? 1.6 : 1) }))
      .sort((a, b) => b.v - a.v)
    if (options.length === 0) break
    const add = options[0].c
    taken.add(add.id)
    day = orderDay([...day, add], input.destination.latlng)
  }
  return day
}

export const ruleEngine: PlanningEngine = {
  id: 'rules',
  version: 1,

  plan(input, candidates, weather) {
    const rule = PACE_RULES[input.pace]
    const dates = datesBetween(input.startDate, input.endDate)
    const pool = ranked(candidates, input)
    const food = candidates.filter((c) => c.mealOnly || c.categories.includes('food'))
    const warnings: PlanWarning[] = forecastWarning(dates, weather)
    if (pool.length === 0) warnings.push('no_candidates')
    else if (pool.length < dates.length * 2) warnings.push('few_candidates')

    // Take the best places until every day's capacity is used.
    const capacity = dates.length * rule.perDay
    const chosen: Candidate[] = []
    let used = 0
    // Greedy pick with variety: each further place of the same main type counts a bit less,
    // so a trip is not four parks a day.
    const primary = (c: Candidate) => c.typeIds.find((t) => t in TYPE_WEIGHT_KEYS) ?? c.typeIds[0] ?? ''
    const base = new Map(pool.map((c) => [c.id, scoreCandidate(c, input)]))
    const typeCount = new Map<string, number>()
    const left = [...pool]
    while (left.length && used < capacity) {
      let bi = -1
      let bv = -Infinity
      left.forEach((c, i) => {
        const v = base.get(c.id)! * 0.8 ** (typeCount.get(primary(c)) ?? 0)
        if (v > bv && used + slots(c, rule.perDay) <= capacity) {
          bv = v
          bi = i
        }
      })
      if (bi < 0) break
      const [c] = left.splice(bi, 1)
      chosen.push(c)
      used += slots(c, rule.perDay)
      typeCount.set(primary(c), (typeCount.get(primary(c)) ?? 0) + 1)
    }
    const groups = clusterize(chosen, Math.min(dates.length, chosen.length), rule.perDay, rule.perDay)
    const groupScore = (g: Candidate[]) => g.reduce((s, c) => s + scoreCandidate(c, input), 0)
    const indoorShare = (g: Candidate[]) => g.filter((c) => c.indoor).length / g.length
    const remaining = [...groups].sort((a, b) => groupScore(b) - groupScore(a))
    const shells = dates.map((d, i) => dayShell(d, weather, input.destination.latlng, i === 0 ? (input.transferIn ?? null) : null))
    const assigned: Candidate[][] = shells.map(() => [])
    // Rainy days first get the most indoor groups…
    shells.forEach((s, i) => {
      if (!s.rainy || remaining.length === 0) return
      remaining.sort((a, b) => indoorShare(b) - indoorShare(a) || groupScore(b) - groupScore(a))
      assigned[i] = remaining.shift()!
    })
    remaining.sort((a, b) => groupScore(b) - groupScore(a))
    // …then the rest, best groups first.
    shells.forEach((_, i) => {
      if (assigned[i].length === 0 && remaining.length) assigned[i] = remaining.shift()!
    })

    const usedFood = new Set<string>()
    const taken = new Set(chosen.map((c) => c.id))
    const days = shells.map((shell, i) => {
      const ordered = fillDay(orderDay(assigned[i], input.destination.latlng), pool, taken, input, food, usedFood, shell.rainy, limitsOf(shell))
      const r = scheduleDay(ordered, input.pace, food, usedFood, true, shell.date, undefined, limitsOf(shell))
      for (const c of r.trimmed) taken.delete(c.id)
      return finishDay(shell, ordered, r, rule.perDay)
    })
    return { engine: { id: this.id, version: this.version }, days, warnings, bufferMin: rule.buffer }
  },

  regenerateDay(input, candidates, plan, dayIndex, variant) {
    const rule = PACE_RULES[input.pace]
    const day = plan.days[dayIndex]
    const others = new Set(plan.days.flatMap((d, i) => (i === dayIndex ? [] : visitIds(d))))
    const current = new Set(visitIds(day))
    const usedFood = new Set(plan.days.flatMap((d, i) => (i === dayIndex ? [] : mealIds(d))))
    const food = candidates.filter((c) => c.mealOnly || c.categories.includes('food'))
    const free = ranked(candidates, input).filter((c) => !others.has(c.id))
    let pool = free.filter((c) => !current.has(c.id))
    if (pool.length < rule.perDay) pool = free
    if (pool.length === 0) return plan
    if (day.rainy) pool = [...pool].sort((a, b) => Number(b.indoor) - Number(a.indoor))
    // Different variants start from different well-ranked places, so "regenerate" really changes the day.
    const seed = pool[variant % Math.min(6, pool.length)]
    const near = pool
      .filter((c) => c.id !== seed.id && haversineKm(seed.latlng, c.latlng) <= 6)
      .map((c) => ({ c, v: scoreCandidate(c, input) * (1 - haversineKm(seed.latlng, c.latlng) / 7) * (day.rainy && c.indoor ? 1.6 : 1) }))
      .sort((a, b) => b.v - a.v)
      .map((x) => x.c)
    const picked = [seed]
    let load = slots(seed, rule.perDay)
    // Same variety rule as full plans: prefer a mix of place types within the day.
    const mainType = (c: Candidate) => c.typeIds.find((t) => t in TYPE_WEIGHT_KEYS) ?? ''
    const rest = [...near]
    while (rest.length && load < rule.perDay) {
      const counts = new Map<string, number>()
      for (const p of picked) counts.set(mainType(p), (counts.get(mainType(p)) ?? 0) + 1)
      let bi = -1
      let bv = -Infinity
      rest.forEach((c, i) => {
        if (load + slots(c, rule.perDay) > rule.perDay) return
        const v = (rest.length - i) * 0.7 ** (counts.get(mainType(c)) ?? 0)
        if (v > bv) {
          bv = v
          bi = i
        }
      })
      if (bi < 0) break
      const [c] = rest.splice(bi, 1)
      picked.push(c)
      load += slots(c, rule.perDay)
    }
    const taken = new Set([...others, ...picked.map((c) => c.id)])
    const shell = shellOf(day)
    const ordered = fillDay(orderDay(picked, input.destination.latlng), free, taken, input, food, usedFood, day.rainy, limitsOf(shell))
    const days = [...plan.days]
    days[dayIndex] = finishDay(shell, ordered, scheduleDay(ordered, input.pace, food, usedFood, true, shell.date, undefined, limitsOf(shell)), rule.perDay)
    return { ...plan, days }
  },

  reschedule(input, candidates, plan, visitsByDay, travel) {
    const rule = PACE_RULES[input.pace]
    const byId = new Map(candidates.map((c) => [c.id, c]))
    const food = candidates.filter((c) => c.mealOnly || c.categories.includes('food'))
    const usedFood = new Set<string>()
    const seen = new Set<string>()
    const days = plan.days.map((day, i) => {
      const visits: Candidate[] = []
      for (const id of visitsByDay[i] ?? []) {
        const c = byId.get(id)
        if (!c || c.mealOnly || seen.has(id)) continue
        seen.add(id)
        visits.push(c)
      }
      const shell = shellOf(day)
      // The user chose this order and these places: keep them all, warn if the day runs late or into the dark.
      return finishDay(shell, visits, scheduleDay(visits, input.pace, food, usedFood, false, shell.date, travel, limitsOf(shell)), rule.perDay)
    })
    return { ...plan, days }
  },
}

export const engines: Record<string, PlanningEngine> = { [ruleEngine.id]: ruleEngine }
