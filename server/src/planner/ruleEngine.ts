import { classify, closedInWinter, closesEarly, familyOf, isChurch, isFullDay, isLateFriendly, isOuting, isShowVenue, isSummerPlace, isWater, isWild, notASight, servesDiet, servesFood, servesLocalFood, TYPE_RULES, USUAL_CLOSE_MIN, isKind, isPeak, isUnsafe } from './categories.js'

const TYPE_WEIGHT_KEYS = TYPE_RULES
import { isOpenDuring } from './openingHours.js'
import { haversineKm } from './geo.js'
import type { Candidate, DaySun, DayWarning, MealItem, Pace, PlanDay, PlanInput, PlanItem, PlanningEngine, PlanWarning, Transfer, TransferItem, VisitItem, Weather, TravelLookup } from './types.js'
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
 *
 * Real-world limits (2026-12-09): the first and last days of a trip are half days unless arrival /
 * departure times say otherwise; a day with a flight between cities is a travel day; theme parks take
 * a whole day and hikes most of one, never on travel days; theatres are not sights; museums and gardens
 * are not reached after they usually close; hot days keep midday indoors; every few days an afternoon
 * is left free; the best-known places are never silently lost when a day runs out of time.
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

/** Long visits take up more of a day; a theme park takes all of it. */
const slots = (c: Candidate, perDay: number) => (isFullDay(c) ? perDay : c.visitMin >= 240 ? Math.max(1, perDay - 1) : c.visitMin >= 150 ? 2 : 1)

export function scoreCandidate(c: Candidate, input: PlanInput): number {
  const prefs = input.preferences
  const matches = c.categories.filter((x) => prefs.includes(x)).length
  let s = Math.log2(2 + c.sitelinks)
  // Lesser-known / fewer crowds on request: still notable (has Wikipedia articles), but fame stops helping
  // past ~12 language versions and then counts against a place — the busiest sights rank below quieter ones.
  if (input.popularity === 'offbeat')
    s = c.sitelinks <= 12 ? Math.log2(2 + c.sitelinks) * (c.sitelinks >= 1 ? 1 : 0.9) : Math.log2(14) * Math.max(0.4, 1 - 0.35 * Math.log2(c.sitelinks / 12))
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
/** A must-do far out of town (the Great Wall) starts the day, so it is not reached at 17:30. */
export function farPinsFirst(input: Pick<PlanInput, 'pinIds'>, ordered: Candidate[], start: [number, number]): Candidate[] {
  const far = ordered.filter((c) => input.pinIds?.includes(c.id) && haversineKm(start, c.latlng) > 15)
  return far.length ? [...far, ...ordered.filter((c) => !far.includes(c))] : ordered
}

function orderPinned(input: PlanInput, cs: Candidate[], start: [number, number]): Candidate[] {
  const ordered = orderDay(cs, start)
  const far = ordered.filter((c) => input.pinIds?.includes(c.id) && haversineKm(start, c.latlng) > 15)
  return far.length ? [...far, ...ordered.filter((c) => !far.includes(c))] : ordered
}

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

/** Shops that sell food but are no place for lunch or dinner. */
const SHOP_NAME = /super ?(market|shop|store)|mini ?mart|\bmart\b|grocery|wholesale|siêu thị|chợ đầu mối|chợ sỉ|批发|超市|便利店|生鲜/i
/** A plain marketplace / market (Wikidata): fine for a lunch of stalls, but it is closed or empty by dinner. */
const PLAIN_MARKET = new Set(['Q330284', 'Q37654'])
export const notAMeal = (f: Pick<Candidate, 'name' | 'typeIds'>, meal: 'lunch' | 'dinner' = 'lunch') =>
  SHOP_NAME.test(`${f.name.en ?? ''} ${f.name.zh ?? ''}`) || (meal === 'dinner' && f.typeIds.length > 0 && f.typeIds.every((t) => PLAIN_MARKET.has(t)))

function mealSuggestion(
  food: Candidate[],
  anchor: [number, number] | null,
  meal: 'lunch' | 'dinner',
  usedFood: Set<string>,
  when?: { date: string; from: number; to: number; holiday?: boolean },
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
    const open = when ? isOpenDuring(f.openingHours, when.date, when.from, when.to, when.holiday) : null
    if (open === false) continue
    // Shops are not meals: supermarkets, grocery / wholesale markets ("Kim Bien Market", "iVegan Supershop").
    if (notAMeal(f, meal)) continue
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

/** What bounds a day besides the pace. All times are minutes after midnight. */
export type DayLimits = {
  /** The journey from the previous city, at the start of this day. */
  transfer?: Transfer | null
  sun?: DaySun | null
  /** When sightseeing can start / must end (arrival, departure, a free afternoon). */
  bounds?: { start: number; end: number } | null
  arrival?: TransferItem | null
  departure?: TransferItem | null
  free?: boolean
  hot?: boolean
  /** Suggest public transport rather than a taxi for longer legs. */
  transit?: boolean
  /** Longest walk between stops, in km (a wheelchair or little walking: short; else 2 km). */
  walkKm?: number
  /** Must-dos that may be far out. */
  pins?: string[]
  /** The city centre (where people stay): meals on a day without visits are found near it. */
  home?: [number, number] | null
  /** A public holiday: places whose hours say "PH off" are closed. */
  holiday?: boolean
}

type DayShape = Pick<PlanDay, 'sun' | 'transfer' | 'bounds' | 'arrival' | 'departure' | 'free' | 'hot' | 'holiday' | 'cold'>

export function limitsOf(day: DayShape & { segment?: number }, input?: Pick<PlanInput, 'transit' | 'segments' | 'destination' | 'mobility' | 'lessWalking' | 'pinIds'>): DayLimits {
  const seg = day.segment !== undefined ? input?.segments?.[day.segment] : undefined
  const transit = seg ? (seg.transit ?? input?.transit) : input?.transit
  return {
    sun: day.sun ?? null,
    transfer: day.transfer ?? null,
    bounds: day.bounds ? { start: minutesOf(day.bounds.start), end: minutesOf(day.bounds.end) } : null,
    arrival: day.arrival ?? null,
    departure: day.departure ?? null,
    free: !!day.free,
    hot: !!day.hot,
    transit: !!transit && !input?.mobility,
    walkKm: input?.mobility ? 0.4 : input?.lessWalking ? 0.8 : WALK_MAX_KM,
    pins: input?.pinIds,
    home: (seg?.destination ?? input?.destination)?.latlng ?? null,
    holiday: !!day.holiday,
  }
}

/** Landing → through the airport, into town and to the hotel. */
const ARRIVE_AFTER_MIN = 120
/** Leaving the city this long before an international flight (getting there, check-in, security). */
const LEAVE_BEFORE_MIN = 210
/** Without times: "half days" — arrive around noon, leave around lunchtime. */
const ARRIVE_DEFAULT = 12 * 60
const LEAVE_DEFAULT = 12 * 60 + 30
/** A free afternoon starts here. */
const FREE_FROM = 16 * 60
/** A flight between two cities on the trip: check out, get to the airport, fly, land, get to the new hotel. */
const FLIGHT_START = 8 * 60 + 30
export const flightDayMinutes = (km: number) => Math.round((6 + km / 800) * 60)
/** A leg longer than this is not part of a day out from the city: the place is left out. */
export const MAX_LEG_MIN = 75
/** A must-do they asked for may be a long way out (the Terracotta Army, the Great Wall): up to 2½ hours. */
export const FAR_PIN_MIN = 150
/** Places further than this from the city centre are not day-trip material from it. */
export const MAX_FROM_CENTRE_KM = 25
/** A theme park day: from 9:00, at most this long. */
const FULL_DAY_MAX_MIN = 8 * 60
/** Cold (usual high below this) and dark (under this many minutes of daylight) seasons change what is sensible. */
const COLD_C = 5
const DARK_MIN = 240
/** A day is "hot" from this forecast high, or this usual high for the dates when there is no forecast yet. */
const HOT_FORECAST_C = 31
const HOT_CLIMATE_C = 30

function transferWindow(tr: Transfer, rule: PaceRule): { start: number; end: number } {
  if (tr.mode === 'flight') return { start: FLIGHT_START, end: FLIGHT_START + flightDayMinutes(tr.km) }
  if (tr.mode === 'train') return { start: rule.start, end: rule.start + tr.minutes }
  return { start: rule.start, end: rule.start + tr.minutes }
}

/** When sightseeing can start on this day. */
export function dayStartOf(day: DayShape, pace: Pace): number {
  const rule = PACE_RULES[pace]
  const l = limitsOf(day)
  let t = l.bounds?.start ?? rule.start
  if (l.transfer) t = Math.max(t, transferWindow(l.transfer, rule).end + rule.buffer)
  return t
}

/**
 * The season in this city on these dates. Cold: the forecast (or, beyond it, the usual) high is below
 * 5 °C. Dark: polar night or under four hours of daylight on most days.
 */
export type Season = { cold: boolean; dark: boolean }
export function seasonOf(input: Pick<PlanInput, 'startDate' | 'endDate' | 'destination'>, weather: Weather): Season {
  const dates = datesBetween(input.startDate, input.endDate)
  const highs = dates.map((d) => weather.byDate[d]?.maxC).filter((n): n is number => typeof n === 'number')
  const cold = highs.length ? highs.reduce((a, b) => a + b, 0) / highs.length < COLD_C : (weather.climateMaxC ?? 99) < COLD_C
  const darkDays = dates.filter((d) => {
    const s = sunFor(d, input.destination.latlng, weather)
    return s === 'polar_night' || (!!s && typeof s === 'object' && minutesOf(s.set) - minutesOf(s.rise) < DARK_MIN)
  }).length
  return { cold, dark: darkDays * 2 >= dates.length && darkDays > 0 }
}

/**
 * Places worth a slot: known beyond a single wiki (three or more Wikipedia / Wikimedia pages), a World
 * Heritage Site, or picked for the traveller. A small town with few such places gets free time instead of
 * filler (a railway bridge, a pond).
 */
export const worthy = (c: Candidate, input: Pick<PlanInput, 'boostIds'>) => c.sitelinks >= 3 || c.whs || !!input.boostIds?.includes(c.id)

export function isHot(date: string, weather: Weather): boolean {
  const w = weather.byDate[date]
  if (w) return w.maxC >= HOT_FORECAST_C
  return (weather.climateMaxC ?? -99) >= HOT_CLIMATE_C
}

/**
 * Can the place be visited from `from` to `to` on this date? Recorded hours decide when they can be read;
 * without them, museums, gardens, zoos and palaces must be done by 17:00 (a cautious rule, not a fact).
 */
/** The days most museums and shops close: 24–26 December and 1 January. */
const CLOSED_HOLIDAYS = /^(12-2[456]|01-01)$/

/** Friday prayers: mosques are closed to visitors (non-Muslims) around midday on Fridays. */
const FRIDAY_PRAYER = { from: 12 * 60, to: 15 * 60 }
const isMosque = (c: Pick<Candidate, 'typeIds' | 'name'>) => c.typeIds.includes('Q32815') || c.typeIds.includes('Q1454820') || /\bmosque\b|\bmasjid\b|清真寺/i.test(`${c.name.en ?? ''} ${c.name.zh ?? ''}`)
/** A mosque that is now a cathedral (Córdoba's Mezquita) keeps Friday hours of a church. */
const isPrayingMosque = (c: Pick<Candidate, 'typeIds' | 'name'>) => isMosque(c) && !c.typeIds.some((t) => ['Q2977', 'Q56242215', 'Q16970', 'Q1088552'].includes(t)) && !/cathedral|catedral|主教座堂|大教堂/i.test(`${c.name.en ?? ''} ${c.name.zh ?? ''}`)

export function hoursOk(c: Candidate, date: string | undefined, from: number, to: number, holiday = false): boolean {
  if (date && isPrayingMosque(c) && new Date(`${date}T00:00:00Z`).getUTCDay() === 5 && from < FRIDAY_PRAYER.to && to > FRIDAY_PRAYER.from) return false
  const known = date ? isOpenDuring(c.openingHours, date, from, to, holiday) : null
  if (known !== null) return known
  // Christmas and New Year's Day: museums and shops are mostly shut, so without recorded hours they are not
  // planned. Other public holidays (Japan's Coming of Age Day…) are busy days out: temples and museums open.
  if (holiday && date && CLOSED_HOLIDAYS.test(date.slice(5)) && (familyOf(c) === 'museum' || familyOf(c) === 'shopping')) return false
  return !(closesEarly(c) && to > USUAL_CLOSE_MIN)
}

/** Rough start times for an order (visits + margins, an hour for lunch around noon). */
function roughTimes(visits: Candidate[], start: number, buffer: number): number[] {
  const out: number[] = []
  let t = start
  let lunch = false
  for (const c of visits) {
    if (!lunch && t >= LUNCH_FROM) {
      t += 60
      lunch = true
    }
    out.push(t)
    t += c.visitMin + buffer
  }
  return out
}

/** Move places that would arrive after closing earlier in the day, when that makes them fit (and keeps outdoor places in daylight). */
export function hoursOrder(visits: Candidate[], start: number, buffer: number, date?: string, sun?: DaySun | null, holiday = false): Candidate[] {
  let order = [...visits]
  const light = sun && typeof sun === 'object' ? { rise: minutesOf(sun.rise) - DUSK_MIN, set: minutesOf(sun.set) + DUSK_MIN } : null
  const inLight = (c: Candidate, from: number, to: number) => !light || !needsDaylight(c) || (from >= light.rise && to <= light.set)
  const fits = (o: Candidate[], upto: number) => {
    const tm = roughTimes(o, start, buffer)
    return o.every((c, i) => inLight(c, tm[i]!, tm[i]! + c.visitMin)) && o.slice(0, upto + 1).every((c, i) => hoursOk(c, date, tm[i]!, tm[i]! + c.visitMin, holiday))
  }
  for (let pass = 0; pass < order.length; pass++) {
    const tm = roughTimes(order, start, buffer)
    const bad = order.findIndex((c, i) => !hoursOk(c, date, tm[i]!, tm[i]! + c.visitMin, holiday))
    if (bad <= 0) break
    let moved = false
    for (let j = 0; j < bad && !moved; j++) {
      const trial = [...order]
      const [c] = trial.splice(bad, 1)
      trial.splice(j, 0, c)
      if (fits(trial, bad)) {
        order = trial
        moved = true
      }
    }
    if (!moved) break
  }
  return order
}

/** Hot days: outdoor places in the morning and late afternoon, indoor ones around midday. */
export function heatOrder<T extends Pick<Candidate, 'indoor' | 'visitMin'>>(visits: T[], start: number, buffer: number): T[] {
  const outdoor = visits.filter((c) => !c.indoor)
  const indoor = visits.filter((c) => c.indoor)
  if (!outdoor.length || !indoor.length) return visits
  const out: T[] = []
  let t = start
  while (outdoor.length && t < 11 * 60 + 30) {
    const c = outdoor.shift()!
    out.push(c)
    t += c.visitMin + buffer
  }
  while (indoor.length && t < 15 * 60) {
    const c = indoor.shift()!
    out.push(c)
    t += c.visitMin + buffer
  }
  return [...out, ...visits.filter((c) => !out.includes(c))]
}

/** The order a day is walked in: path order, then daylight, heat and opening hours; long hikes start the day. */
export function arrangeDay(visits: Candidate[], start: number, buffer: number, limits: DayLimits, date?: string): Candidate[] {
  // Hikes start the day; districts and shopping streets end it (shops open late, evenings are lively).
  const outings = visits.filter(isOuting)
  const late = visits.filter((c) => isLateFriendly(c) && !isOuting(c))
  let v = [...outings, ...visits.filter((c) => !isOuting(c) && !late.includes(c)), ...late]
  v = daylightOrder(v, start, buffer, limits.sun)
  if (limits.hot) v = heatOrder(v, start, buffer)
  return hoursOrder(v, start, buffer, date, limits.sun, !!limits.holiday)
}

/** Lay out one day's ordered visits in time. With `trim`, visits that would end too late are dropped. */
const WALK_KMH = 4.5
const WALK_MAX_KM = 2
/**
 * How to get from one stop to the next: on foot when the road distance is short; otherwise by public
 * transport in cities with a dense network (walk to the station, ride, wait — a rough estimate), else by
 * car / taxi. Uses the road network when the service gave it a route, else straight-line distance.
 */
export function legTravel(a: Candidate, b: Candidate, travel?: TravelLookup, transit = false, walkMax = WALK_MAX_KM): { min: number; mode: 'walk' | 'drive' | 'transit'; source: 'routed' | 'estimated' } {
  const routed = travel?.(a.id, b.id) ?? null
  const straight = haversineKm(a.latlng, b.latlng)
  const roadKm = routed?.km ?? straight * 1.3
  // The routed distance is by car: one-way streets and lanes cars can't use make it much longer than on
  // foot (知恩院 → 高台寺: 0.5 km apart, over 2 km by car). On foot, take the straight line × 1.3 when shorter.
  const walkKm = Math.min(roadKm, straight * 1.3)
  if (walkKm <= walkMax)
    return { min: Math.max(3, Math.round((walkKm / WALK_KMH) * 60)), mode: 'walk', source: routed && walkKm === roadKm ? 'routed' : 'estimated' }
  if (transit && roadKm <= 25) return { min: Math.round(8 + (roadKm / 22) * 60 + 6), mode: 'transit', source: 'estimated' }
  // + 10 minutes to find a taxi / park.
  // City traffic for the first 20 km, then main roads (the Great Wall, 90 km out, is ~2 h, not 3½).
  const driveMin = routed ? routed.min : roadKm <= 20 ? (roadKm / 25) * 60 + 5 : 53 + ((roadKm - 20) / 55) * 60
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
  let t = limits.bounds?.start ?? rule.start
  const sightsEnd = Math.min(rule.latestEnd, limits.bounds?.end ?? Number.POSITIVE_INFINITY)

  if (limits.arrival) items.push(limits.arrival)
  // Arriving from another city: the journey opens the day and the sights start after it.
  if (limits.transfer) {
    const w = transferWindow(limits.transfer, rule)
    items.push({ kind: 'transfer', ...limits.transfer, start: hhmm(w.start), end: hhmm(w.end) })
    t = Math.max(t, w.end + rule.buffer)
  }
  const leaving = limits.departure ? minutesOf(limits.departure.start) : null
  // A journey through lunchtime means eating on the way; leaving before lunch means no lunch here.
  const lunchOnTheWay = t > 13 * 60 + 30 || (leaving !== null && leaving < 13 * 60)

  // Daylight: with a sunset, outdoor places go first when the day would otherwise run past it.
  const sun = limits.sun ?? null
  const darkAll = sun === 'polar_night'
  const sunset = sun && typeof sun === 'object' ? minutesOf(sun.set) : null
  const sunrise = sun && typeof sun === 'object' ? minutesOf(sun.rise) : null
  if (trim) visits = arrangeDay(visits, t, rule.buffer, limits, date)
  if (trim && limits.pins?.length && limits.home) visits = farPinsFirst({ pinIds: limits.pins }, visits, limits.home)
  let lunchDone = lunchOnTheWay
  let sinceBreak = 0
  let prev: Candidate | null = null
  let totalKm = 0

  const addLunch = (at: number, anchor: [number, number] | null) => {
    const s = mealSuggestion(food, anchor ?? limits.home ?? null, 'lunch', usedFood, date ? { date, from: at, to: at + Math.min(rule.lunch, 45), holiday: !!limits.holiday } : undefined)
    const m: MealItem = { kind: 'meal', meal: 'lunch', start: hhmm(at), end: hhmm(at + rule.lunch), suggestionId: s.id, suggestionKm: s.km }
    items.push(m)
    lunchDone = true
    sinceBreak = 0
    return at + rule.lunch
  }

  for (const c of visits) {
    // A market or food street around lunchtime is lunch.
    const eatHere = !lunchDone && servesFood(c) && t >= 11 * 60 && t <= 13 * 60 + 30
    if (!eatHere && !lunchDone && (t >= LUNCH_FROM || (t >= 11 * 60 && t + c.visitMin > 13 * 60 + 30 && c.visitMin < 240))) {
      t = addLunch(Math.max(t, LUNCH_FROM), prev?.latlng ?? c.latlng)
    } else if (rule.restAfter && sinceBreak >= rule.restAfter) {
      items.push({ kind: 'rest', start: hhmm(t), end: hhmm(t + rule.rest) })
      t += rule.rest
      sinceBreak = 0
    }
    // The gap after each visit (pace buffer) covers short trips; a longer trip pushes the start back.
    const leg = prev ? legTravel(prev, c, travel, limits.transit, limits.walkKm) : null
    // More than an hour and a quarter from the previous stop: not part of a day out from this city.
    if (trim && leg && leg.min > (limits.pins?.includes(c.id) || (prev && limits.pins?.includes(prev.id)) ? FAR_PIN_MIN : MAX_LEG_MIN)) {
      trimmed.push(c)
      warnings.add('too_far')
      continue
    }
    // After a visit the pace buffer is already in t; after lunch or a break (taken near the previous stop) the
    // whole trip still lies ahead — never start the next place the minute lunch ends.
    if (leg) {
      if (items[items.length - 1]?.kind === 'visit') t += Math.max(0, leg.min - rule.buffer)
      else if (prev) t += leg.min
    }
    // Start on the 5 minutes (15:05, not 15:01): easier to read, and travel times are not that exact.
    t = Math.ceil(t / 5) * 5
    // A park or nature stop before sunrise waits for first light (with only buildings left, the wait is short).
    if (needsDaylight(c) && sunrise !== null && t < sunrise - DUSK_MIN) t = sunrise - DUSK_MIN
    // A theme park that has the day to itself is a whole day there.
    // (from 9:00 at the earliest, at most 8 hours).
    const parkDay = isFullDay(c) && visits.length === 1
    if (parkDay) t = Math.max(t, 9 * 60)
    const len = parkDay && Number.isFinite(sightsEnd) ? Math.min(FULL_DAY_MAX_MIN, Math.max(c.visitMin, sightsEnd - t)) : c.visitMin
    const end = t + len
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
    if (!hoursOk(c, date, t, end, !!limits.holiday)) {
      // Closed then (recorded hours), or a museum / garden reached after it usually closes.
      if (trim) {
        trimmed.push(c)
        continue
      }
      warnings.add(c.openingHours ? 'closed_then' : 'museum_late')
    }
    // A shortened day (arrival, departure, free afternoon) has a hard end; a normal day keeps one long visit.
    if (end > sightsEnd && (hasVisit || limits.bounds || limits.transfer)) {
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
    const visit: VisitItem = { kind: 'visit', candidateId: c.id, start: hhmm(t), end: hhmm(end), visitMin: len, legKm }
    if (leg) {
      visit.travelMin = leg.min
      visit.travelMode = leg.mode
      visit.travelSource = leg.source
    }
    if (!lunchDone && (eatHere || (t < 12 * 60 && end >= 14 * 60))) {
      visit.includesLunch = true
      lunchDone = true
      sinceBreak = 0
    }
    items.push(visit)
    if (c.categories.includes('museums') && end > MUSEUM_LATE) warnings.add('museum_late')
    if (limits.hot && !c.indoor && t < 15 * 60 && end > 12 * 60) warnings.add('heat')
    sinceBreak += len
    t = end + rule.buffer
    prev = c
  }

  const visitsDone = items.filter((i): i is VisitItem => i.kind === 'visit')
  if (visitsDone.length > 0 || limits.transfer || limits.arrival || limits.free) {
    if (!lunchDone && (leaving === null || leaving >= 13 * 60)) t = addLunch(Math.max(t - rule.buffer, 12 * 60), prev?.latlng ?? null)
    if (limits.free && t - rule.buffer < DINNER_FROM) {
      const lastEnd = Math.max(0, ...items.map((i) => minutesOf(i.end)))
      const from = Math.max(t - rule.buffer, lastEnd, limits.bounds?.start ?? rule.start)
      items.push({ kind: 'rest', start: hhmm(from), end: hhmm(DINNER_FROM), free: true })
      t = DINNER_FROM + rule.buffer
    }
    const at = Math.max(t - rule.buffer, DINNER_FROM)
    if ((leaving === null || leaving >= at + 60) && at <= 21 * 60) {
      const s = mealSuggestion(food, prev?.latlng ?? limits.home ?? null, 'dinner', usedFood, date ? { date, from: at, to: at + Math.min(rule.dinner, 60), holiday: !!limits.holiday } : undefined)
      items.push({ kind: 'meal', meal: 'dinner', start: hhmm(at), end: hhmm(at + rule.dinner), suggestionId: s.id, suggestionKm: s.km })
    }
  }
  if (limits.departure) items.push(limits.departure)
  if (totalKm > LONG_DAY_KM) warnings.add('long_distance')
  if (trimmed.length) warnings.add('trimmed')
  return { items, trimmed, warnings: [...warnings], totalKm: Math.round(totalKm * 10) / 10 }
}

type Shell = Pick<PlanDay, 'date' | 'weather' | 'rainy' | 'sun' | 'transfer' | 'bounds' | 'arrival' | 'departure' | 'free' | 'hot' | 'holiday' | 'cold' | 'climate'>

function dayShell(date: string, weather: Weather, latlng: [number, number], transfer: PlanDay['transfer'] = null, holiday?: string): Shell {
  const w = weather.byDate[date] ?? null
  const shell: Shell = { date, weather: w, rainy: w ? isWet(w.weatherCode, w.precipitationProbability) : false, sun: sunFor(date, latlng, weather), transfer, hot: isHot(date, weather) }
  if (holiday) shell.holiday = holiday
  return shell
}
const shellOf = (day: PlanDay): Shell => ({
  date: day.date,
  weather: day.weather,
  rainy: day.rainy,
  sun: day.sun ?? null,
  transfer: day.transfer ?? null,
  bounds: day.bounds ?? null,
  arrival: day.arrival ?? null,
  departure: day.departure ?? null,
  free: day.free,
  hot: day.hot,
  holiday: day.holiday,
  cold: day.cold,
  climate: day.climate,
})

/**
 * Arrival on the first day and departure on the last day of the whole trip, and travel days between
 * cities: those days get bounds and are "light" (at most two easy places near the centre).
 */
function shapeEdges(input: PlanInput, rule: PaceRule, shells: Shell[], season: Season = { cold: false, dark: false }): boolean[] {
  const edge = input.edgeDays ?? 'half'
  const n = shells.length
  return shells.map((s, i) => {
    let light = false
    let start = rule.start
    let end = rule.latestEnd
    if (i === 0 && input.tripStart !== false && input.flightDayFirst && !input.arriveAt) {
      // The day of the flight out: only the journey.
      s.arrival = { kind: 'transfer', edge: 'arrive', mode: 'flight', fromName: input.origin ?? '', toName: input.destination.name, minutes: 0, km: 0, source: 'estimated', start: hhmm(ARRIVE_DEFAULT), end: hhmm(ARRIVE_DEFAULT), timeKnown: false, flightDay: true }
      start = end
      light = true
    } else if (i === 0 && input.tripStart !== false && (input.arriveAt || edge === 'half')) {
      const at = input.arriveAt ? minutesOf(input.arriveAt) : ARRIVE_DEFAULT
      start = Math.max(start, at + ARRIVE_AFTER_MIN)
      s.arrival = { kind: 'transfer', edge: 'arrive', mode: 'flight', fromName: input.origin ?? '', toName: input.destination.name, minutes: ARRIVE_AFTER_MIN, km: 0, source: 'estimated', start: hhmm(at), end: hhmm(at + ARRIVE_AFTER_MIN), timeKnown: !!input.arriveAt }
      light = true
    }
    if (i === n - 1 && input.tripEnd !== false && input.flightDayLast && !input.leaveAt) {
      // The day of the flight home: only the journey.
      s.departure = { kind: 'transfer', edge: 'leave', mode: 'flight', fromName: input.destination.name, toName: input.origin ?? '', minutes: 0, km: 0, source: 'estimated', start: hhmm(LEAVE_DEFAULT), end: hhmm(LEAVE_DEFAULT), timeKnown: false, flightDay: true }
      end = start
      light = true
    } else if (i === n - 1 && input.tripEnd !== false && (input.leaveAt || edge === 'half')) {
      const go = input.leaveAt ? minutesOf(input.leaveAt) : null
      const leaveCity = go !== null ? go - LEAVE_BEFORE_MIN : LEAVE_DEFAULT
      end = Math.min(end, leaveCity - rule.buffer)
      s.departure = {
        kind: 'transfer',
        edge: 'leave',
        mode: 'flight',
        fromName: input.destination.name,
        toName: input.origin ?? '',
        minutes: LEAVE_BEFORE_MIN,
        km: 0,
        source: 'estimated',
        start: hhmm(Math.max(0, leaveCity)),
        end: hhmm(go ?? leaveCity + LEAVE_BEFORE_MIN),
        timeKnown: go !== null,
      }
      light = true
    }
    // A flight, a long drive — or, in a cold / dark season, any drive over two hours — is a travel day.
    if (s.transfer && (season.cold || season.dark)) s.transfer = { ...s.transfer, winter: true }
    if (s.transfer && (s.transfer.mode === 'flight' || s.transfer.minutes >= (season.cold || season.dark ? 120 : 180))) light = true
    if (light) s.bounds = { start: hhmm(start), end: hhmm(Math.max(start, end)) }
    return light
  })
}

/** Places the plan may use: not on the traveller's "no" list, and no theatres unless they want a show. */
const LOCAL_WORDS = /local|traditional|regional|特色|本地|当地|地道/i
/** "便宜的本地特色": places to eat must serve the local food; with none, no restaurant is suggested. */
export const wantsLocalFood = (input: Pick<PlanInput, 'preferences' | 'keywords'>) => input.preferences.includes('food') || LOCAL_WORDS.test(input.keywords.join(' '))
const SHOW_WORDS = /show|musical|theat|kabuki|opera|concert|演出|看戏|歌舞伎|音乐剧|剧场|剧院|音乐会|话剧/i
const PARK_WORDS = /theme park|amusement|disney|universal|legoland|lotte world|everland|乐园|游乐|迪士尼|环球影城/i
const HIKE_WORDS = /hik|trek|mountain|national park|徒步|爬山|登山|国家公园|健行/i

export function usablePlaces(candidates: Candidate[], input: PlanInput, season: Season = { cold: false, dark: false }): Candidate[] {
  const words = input.keywords.join(' ')
  const wantShows = SHOW_WORDS.test(words)
  const no = (input.avoidPlaces ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean)
  const avoided = (c: Candidate) =>
    no.some((x) => x === c.id.toLowerCase() || [c.name.zh, c.name.en].some((n) => n && (n.toLowerCase() === x || (x.length >= 3 && n.toLowerCase().includes(x)))))
  const centre = input.destination.latlng
  // A small city's list can be mostly churches: only the best-known few are usable at all.
  const churchMax = 2 + Math.floor(datesBetween(input.startDate, input.endDate).length / 5)
  const churchesKept = new Set(
    candidates
      .filter((c) => !c.mealOnly && isChurch(c))
      .sort((a, b) => b.sitelinks - a.sitelinks || a.id.localeCompare(b.id))
      .slice(0, churchMax)
      .map((c) => c.id),
  )
  const wantsLocal = wantsLocalFood(input)
  const busy = candidates.filter((c) => !c.mealOnly && haversineKm(centre, c.latlng) <= Math.max(6, input.destination.radiusKm)).length >= 25
  const thin = candidates.filter((c) => !c.mealOnly && !isPeak(c) && haversineKm(centre, c.latlng) <= Math.max(8, input.destination.radiusKm * 1.5)).length < 12
  return candidates.filter((c) => {
    if (avoided(c)) return false
    if (isUnsafe(c)) return false
    if ((input.avoidKinds ?? []).some((k) => isKind(c, k))) return false
    if (!c.mealOnly && isChurch(c) && !churchesKept.has(c.id)) return false
    if (c.mealOnly) return (!input.diet || servesDiet(c, input.diet)) && (!wantsLocal || servesLocalFood(c, input.destination.countryCode))
    // Hotels and stations are not sights, however famous the building.
    if (notASight(c)) return false
    // Amusement parks and outdoor gardens are closed or under snow in winter (unless hours show them open).
    if ((season.cold || season.dark) && closedInWinter(c)) return false
    const boosted = !!input.boostIds?.includes(c.id)
    if (!wantShows && !boosted && isShowVenue(c)) return false
    // Reachable as a day out from the city (a place the traveller asked for may be a little further);
    // with less walking, only the city itself.
    const reach = input.lessWalking ? Math.max(6, input.destination.radiusKm * 1.5) : MAX_FROM_CENTRE_KM
    const km = haversineKm(centre, c.latlng)
    // A place they asked for may be a day out (the Great Wall, the Terracotta Army): up to 90 km.
    if (km > (boosted ? Math.max(reach * 2, 90) : reach)) return false
    // In a city with plenty to see, a little-known place far out of town (Itami from Kyoto) is not worth the trip.
    if (!boosted && busy && km > Math.max(8, input.destination.radiusKm * 1.5) && c.sitelinks < 12 && !c.whs && !isOuting(c) && !isFullDay(c)) return false
    // A lake's map point is the middle of the water; only very famous lakes, and not frozen or dark.
    if (isWater(c) && (c.sitelinks < 25 || season.cold || season.dark)) return false
    // Beaches, bathing sites and water parks are summer places.
    if (season.cold && isSummerPlace(c)) return false
    // Polar night / a few hours of light: no mountains, national parks, trails or waterfalls.
    if (season.dark && (isWild(c) || isOuting(c))) return false
    // A peak is not half a day's sight (Grandes Jorasses, Aiguille du Dru), and no peak in winter (十胜岳).
    // A high peak (Mont Blanc, 4,800 m) is for mountaineers: only one they named, and never in winter.
    const pinned = !!input.pinIds?.includes(c.id)
    // In a mountain town with little else (Zermatt), its 3,000 m viewpoints reached by train or cable car
    // (Gornergrat) are the sights; the 4,000 m summits are not.
    const peakOk = thin ? (c.elevationM ?? 0) < 4000 && c.sitelinks >= 20 : (c.elevationM ?? 0) < 2500 && c.sitelinks >= 60
    if (isPeak(c) && !pinned && (!peakOk || season.cold || season.dark)) return false
    // An island is a stop only when they asked for islands (Penang Island is not a sight of George Town).
    if (c.typeIds.includes('Q23442') && !boosted) return false
    return true
  })
}

function parkAllowance(input: PlanInput, pool: Candidate[], days: number): number {
  const boosted = pool.some((c) => isFullDay(c) && input.boostIds?.includes(c.id))
  const keen = boosted || input.preferences.some((p) => p === 'family' || p === 'adventure') || PARK_WORDS.test(input.keywords.join(' '))
  if (days === 0) return 0
  if (keen) return Math.min(2, Math.max(1, days - 1))
  return days >= 4 ? 1 : 0
}

function outingAllowance(input: PlanInput, days: number): number {
  if (input.lessWalking) return 0
  const keen = input.preferences.some((p) => p === 'nature' || p === 'adventure') || HIKE_WORDS.test(input.keywords.join(' '))
  if (days === 0) return 0
  return keen ? Math.max(1, Math.floor(days / 3)) : days >= 4 ? 1 : 0
}

/** Theme-park days: dry days first, spread out (never two in a row), away from the first day in a city. */
function pickParkDays(candidates: number[], shells: Shell[], count: number): number[] {
  const mid = (candidates[0]! + candidates[candidates.length - 1]!) / 2
  const order = [...candidates].sort((a, b) => Number(shells[a]!.rainy) - Number(shells[b]!.rainy) || Math.abs(a - mid) - Math.abs(b - mid) || a - b)
  const out: number[] = []
  for (const d of order) {
    if (out.length >= count) break
    if (out.some((x) => Math.abs(x - d) <= 1)) continue
    out.push(d)
  }
  return out
}

/** Up to two easy places near the centre (where people stay) for a travel / arrival / departure day. */
function lightPicks(pool: Candidate[], taken: Set<string>, input: PlanInput, shell: Shell, rule: PaceRule): Candidate[] {
  const start = dayStartOf(shell, input.pace)
  const end = shell.bounds ? minutesOf(shell.bounds.end) : rule.latestEnd
  const window = end - start
  if (window < 75) return []
  // A departure day with a late flight has room for a third place; arrival and travel days stay light.
  const want = window >= 300 && shell.departure && !shell.arrival ? 3 : window >= 240 ? 2 : 1
  const centre = input.destination.latlng
  const options = pool
    .filter((c) => !taken.has(c.id) && !isFullDay(c) && !isOuting(c) && c.visitMin <= Math.min(120, window - rule.buffer) && worthy(c, input))
    // Open then: no museum at 16:30 on a travel day.
    .filter((c) => hoursOk(c, shell.date, start, start + c.visitMin, !!shell.holiday) && (!needsDaylight(c) || !shell.sun || typeof shell.sun !== 'object' || start + c.visitMin <= minutesOf(shell.sun.set) + DUSK_MIN))
    .map((c) => ({ c, d: haversineKm(centre, c.latlng) }))
    .filter((x) => x.d <= 4)
    .map((x) => ({ c: x.c, v: scoreCandidate(x.c, input) * (1 - x.d / 5) * ((shell.rainy || shell.hot) && x.c.indoor ? 1.4 : 1) }))
    .sort((a, b) => b.v - a.v)
  const out: Candidate[] = []
  for (const o of options) {
    if (out.length >= want) break
    if (out.length && haversineKm(out[0]!.latlng, o.c.latlng) > 2) continue
    out.push(o.c)
  }
  return out
}

/** Top up a day that ended up with fewer than two places, with good unused places close by. */
const FILL_RADIUS_KM = 2
function fillThinDay(visits: Candidate[], pool: Candidate[], taken: Set<string>, input: PlanInput, food: Candidate[], usedFood: Set<string>, preferIndoor: boolean, limits: DayLimits, date?: string): Candidate[] {
  const rule = PACE_RULES[input.pace]
  let day = [...visits]
  if (day.length === 0 || day.length >= 2 || day.some(isFullDay)) return day
  for (let guard = 0; guard < rule.perDay && day.length < Math.min(3, rule.perDay); guard++) {
    const trial = scheduleDay(day, input.pace, food, new Set(usedFood), true, date, undefined, limits)
    const lastVisit = [...trial.items].reverse().find((i) => i.kind === 'visit') as VisitItem | undefined
    if (!lastVisit) break
    const end = Math.min(rule.latestEnd, limits.bounds?.end ?? rule.latestEnd)
    const freeMin = end - minutesOf(lastVisit.end) - rule.buffer
    if (freeMin < 120) break
    const near = (c: Candidate) => Math.min(...day.map((v) => haversineKm(v.latlng, c.latlng)))
    const options = pool
      .filter((c) => !taken.has(c.id) && !isFullDay(c) && !isOuting(c) && c.visitMin <= freeMin && near(c) <= FILL_RADIUS_KM && worthy(c, input))
      .filter((c) => input.preferences.length === 0 || c.categories.some((x) => input.preferences.includes(x)))
      .map((c) => ({ c, v: scoreCandidate(c, input) * (1 - near(c) / (FILL_RADIUS_KM + 0.5)) * (preferIndoor && c.indoor ? 1.6 : 1) }))
      .sort((a, b) => b.v - a.v)
    if (options.length === 0) break
    taken.add(options[0]!.c.id)
    day = orderDay([...day, options[0]!.c], input.destination.latlng)
  }
  return day
}

const normName = (n: string) => n.toLowerCase().replace(/[\s'’·・.,()（）-]/g, '')

export const ruleEngine: PlanningEngine = {
  id: 'rules',
  version: 2,

  plan(input, candidates, weather) {
    const rule = PACE_RULES[input.pace]
    const dates = datesBetween(input.startDate, input.endDate)
    const season = seasonOf(input, weather)
    const usable = usablePlaces(candidates, input, season)
    const pool = ranked(usable, input).filter((c) => worthy(c, input))
    // As a meal, a place must fit the diet (a market sight stays a sight either way).
    const food = usable.filter((c) => (c.mealOnly || c.categories.includes('food')) && (!input.diet || servesDiet(c, input.diet)))
    const warnings: PlanWarning[] = forecastWarning(dates, weather)
    if (pool.length === 0) warnings.push('no_candidates')
    else if (pool.length < dates.length * 2) warnings.push('few_candidates')
    const base = new Map(pool.map((c) => [c.id, scoreCandidate(c, input)]))
    const score = (c: Candidate) => base.get(c.id) ?? scoreCandidate(c, input)

    const shells = dates.map((d, i) => dayShell(d, weather, input.destination.latlng, i === 0 ? (input.transferIn ?? null) : null, input.holidays?.[d]))
    if (season.cold) shells.forEach((s) => (s.cold = true))
    const light = shapeEdges(input, rule, shells, season)
    const normal = shells.map((_, i) => i).filter((i) => !light[i])

    // Theme parks: a whole day each, on normal days only, and only as many as the trip has room for.
    const parks = pool.filter((c) => isFullDay(c)).slice(0, parkAllowance(input, pool, normal.length))
    const parkDays = pickParkDays(normal, shells, parks.length)
    const regular = normal.filter((i) => !parkDays.includes(i))
    // Every third sightseeing day in a city of three or more gets a free afternoon.
    regular.forEach((d, n) => {
      if (regular.length >= 3 && n % 3 === 2) {
        shells[d]!.free = true
        shells[d]!.bounds = { start: hhmm(rule.start), end: hhmm(FREE_FROM) }
      }
    })

    // Take the best places until the sightseeing days are full. Variety: each further place of the
    // same main type counts a bit less, so a trip is not four palaces a day.
    const capacity = regular.reduce((s, i) => s + (shells[i]!.free ? Math.max(1, rule.perDay - 1) : rule.perDay), 0)
    // A mountain town (Zermatt) is its mountains: with few sights in town, every day may be one outing.
    const inTown = pool.filter((c) => !isOuting(c) && !isFullDay(c) && !c.mealOnly).length
    const outingCap = input.lessWalking ? 0 : inTown < capacity / 2 && !season.cold && !season.dark ? regular.length : outingAllowance(input, regular.length)
    const chosen: Candidate[] = []
    let used = 0
    let outings = 0
    const primary = (c: Candidate) => familyOf(c) ?? c.typeIds.find((t) => t in TYPE_WEIGHT_KEYS) ?? c.typeIds[0] ?? ''
    const typeCount = new Map<string, number>()
    const left = pool.filter((c) => !isFullDay(c))
    // At most two churches and two palaces in a city (one more for each five / four days there).
    const churchCap = 2 + Math.floor(dates.length / 5)
    const palaceCap = 2 + Math.floor(dates.length / 4)
    let churches = 0
    while (left.length && used < capacity) {
      let bi = -1
      let bv = -Infinity
      left.forEach((c, i) => {
        const pinned = !!input.boostIds?.includes(c.id)
        if (isOuting(c) && outings >= outingCap && !pinned) return
        if (isChurch(c) && churches >= churchCap) return
        if (familyOf(c) === 'palace' && (typeCount.get('palace') ?? 0) >= palaceCap) return
        const v = score(c) * 0.8 ** (typeCount.get(primary(c)) ?? 0)
        if (v > bv && used + slots(c, rule.perDay) <= capacity) {
          bv = v
          bi = i
        }
      })
      if (bi < 0) break
      const [c] = left.splice(bi, 1)
      chosen.push(c!)
      used += slots(c!, rule.perDay)
      if (isOuting(c!)) outings++
      if (isChurch(c!)) churches++
      typeCount.set(primary(c!), (typeCount.get(primary(c!)) ?? 0) + 1)
    }
    const groups = clusterize(chosen, Math.min(regular.length, chosen.length), rule.perDay, rule.perDay)
    const groupScore = (g: Candidate[]) => g.reduce((s, c) => s + score(c), 0)
    const indoorShare = (g: Candidate[]) => g.filter((c) => c.indoor).length / g.length
    const remaining = [...groups].sort((a, b) => groupScore(b) - groupScore(a))
    const dayVisits: Candidate[][] = shells.map(() => [])
    parkDays.forEach((d, k) => (dayVisits[d] = [parks[k]!]))
    // Rainy days first get the most indoor groups…
    for (const i of regular) {
      if (!shells[i]!.rainy || remaining.length === 0) continue
      remaining.sort((a, b) => indoorShare(b) - indoorShare(a) || groupScore(b) - groupScore(a))
      dayVisits[i] = remaining.shift()!
    }
    remaining.sort((a, b) => groupScore(b) - groupScore(a))
    // …then the rest, best groups first; the smallest groups go to the free-afternoon days.
    const freeLast = [...regular].sort((a, b) => Number(!!shells[a]!.free) - Number(!!shells[b]!.free) || a - b)
    for (const i of freeLast) if (dayVisits[i]!.length === 0 && remaining.length) dayVisits[i] = remaining.shift()!

    const taken = new Set([...chosen, ...parks].map((c) => c.id))
    // Travel, arrival and departure days: one or two easy places near the centre.
    shells.forEach((s, i) => {
      if (!light[i]) return
      const picks = lightPicks(pool, taken, input, s, rule)
      picks.forEach((c) => taken.add(c.id))
      dayVisits[i] = picks
    })

    const limits = shells.map((s) => limitsOf(s, input))
    const dryRun = (i: number, v: Candidate[]) => scheduleDay(orderPinned(input, v, input.destination.latlng), input.pace, food, new Set(taken), true, shells[i]!.date, undefined, limits[i]!)
    for (const i of regular) {
      dayVisits[i] = fillThinDay(orderPinned(input, dayVisits[i]!, input.destination.latlng), pool, taken, input, food, new Set(taken), shells[i]!.rainy, limits[i]!, shells[i]!.date)
    }

    // The best-known places are never lost because one day ran out of time (closing hours, a short day):
    // they move to the nearest sightseeing day, in place of that day's least-known place if needed.
    const kept = new Set<string>()
    const trimmedBy = dayVisits.map((v, i) => {
      const r = dryRun(i, v)
      for (const c of v) if (!r.trimmed.includes(c)) kept.add(c.id)
      return r.trimmed
    })
    // …and so are the places the traveller asked for (their must-dos), first.
    const asked = pool.filter((c) => !isFullDay(c) && input.boostIds?.includes(c.id))
    const anchors = [...asked, ...pool.filter((c) => !isFullDay(c) && !isOuting(c)).slice(0, Math.max(3, regular.length))]
    const lost = [...anchors, ...trimmedBy.flat()].filter((c, i, all) => !kept.has(c.id) && all.findIndex((x) => x.id === c.id) === i && !isFullDay(c))
    // Must-dos first, and any day may take one (the emptiest first): a wish never loses to an ordinary sight.
    const pinnedFirst = [...lost].sort((a, b) => Number(!!input.pinIds?.includes(b.id)) - Number(!!input.pinIds?.includes(a.id)))
    for (const c of pinnedFirst) {
      if (kept.has(c.id)) continue
      const centreOf = (v: Candidate[]) => (v.length ? centroid(v) : input.destination.latlng)
      const isPin = !!input.pinIds?.includes(c.id)
      const days = isPin
        ? [...regular].sort((a, b) => dayVisits[a]!.filter((x) => kept.has(x.id)).length - dayVisits[b]!.filter((x) => kept.has(x.id)).length)
        : [...regular].sort((a, b) => haversineKm(centreOf(dayVisits[a]!), c.latlng) - haversineKm(centreOf(dayVisits[b]!), c.latlng)).slice(0, 3)
      for (const d of days) {
        const cur = dayVisits[d]!.filter((x) => kept.has(x.id))
        const load = cur.reduce((s, x) => s + slots(x, rule.perDay), 0)
        const weakest = [...cur].sort((a, b) => score(a) - score(b))[0]
        const trials: Candidate[][] = []
        if (load + slots(c, rule.perDay) <= rule.perDay) trials.push([...cur, c])
        else if (weakest && (score(weakest) < score(c) || asked.includes(c)) && !asked.includes(weakest) && !isOuting(weakest)) trials.push([...cur.filter((x) => x !== weakest), c])
        // A must-do far out (the Terracotta Army) may need most of a day: with fewer of the day's places.
        if (input.pinIds?.includes(c.id)) {
          const others = cur.filter((x) => !asked.includes(x) || x === c)
          trials.push([c, ...cur.filter((x) => asked.includes(x)), ...others.slice(0, 1)], [c, ...cur.filter((x) => asked.includes(x))])
        }
        let placed = false
        for (const trial of trials) {
          const r = dryRun(d, trial)
          // Never at the cost of a place they asked for that is already in the day.
          if (r.trimmed.includes(c) || r.trimmed.some((x) => asked.includes(x))) continue
          for (const x of dayVisits[d]!) kept.delete(x.id)
          dayVisits[d] = trial.filter((x) => !r.trimmed.includes(x))
          for (const x of dayVisits[d]!) kept.add(x.id)
          placed = true
          break
        }
        if (placed) break
      }
    }

    // A sightseeing day left with at most one place (a small town in winter) is mostly free time, said so.
    if (pool.length > 0) for (const i of regular) if (dayVisits[i]!.length <= 1 && !shells[i]!.free) shells[i]!.free = true
    const finalLimits = shells.map((s) => limitsOf(s, input))
    // Final schedule. Places that are visited are never also offered as a meal.
    const usedFood = new Set<string>(dayVisits.flat().map((c) => c.id))
    // …nor under the same name from another source (a market that is a sight and also a "restaurant").
    const seen = new Set(dayVisits.flat().flatMap((c) => [c.name.zh, c.name.en]).filter((n): n is string => !!n).map(normName))
    for (const f of food) if ([f.name.zh, f.name.en].some((n) => n && seen.has(normName(n)))) usedFood.add(f.id)
    const days = shells.map((shell, i) => {
      const ordered = orderPinned(input, dayVisits[i]!, input.destination.latlng)
      const r = scheduleDay(ordered, input.pace, food, usedFood, true, shell.date, undefined, finalLimits[i]!)
      return finishDay(shell, ordered, r, rule.perDay)
    })
    return { engine: { id: this.id, version: this.version }, days, warnings, bufferMin: rule.buffer }
  },

  regenerateDay(input, candidates, plan, dayIndex, variant) {
    const rule = PACE_RULES[input.pace]
    const day = plan.days[dayIndex]!
    const shell = shellOf(day)
    const isLight = !!(day.bounds && !day.free)
    const others = new Set(plan.days.flatMap((d, i) => (i === dayIndex ? [] : visitIds(d))))
    const current = new Set(visitIds(day))
    const usable = usablePlaces(candidates, input, { cold: !!day.cold, dark: day.sun === 'polar_night' })
    const usedFood = new Set(plan.days.flatMap((d, i) => (i === dayIndex ? [] : [...mealIds(d), ...visitIds(d)])))
    // As a meal, a place must fit the diet (a market sight stays a sight either way).
    const food = usable.filter((c) => (c.mealOnly || c.categories.includes('food')) && (!input.diet || servesDiet(c, input.diet)))
    // Theme parks and hikes only on a normal day; a regenerated day never doubles a park already on the trip.
    const byId = new Map(usable.map((c) => [c.id, c]))
    const parkElsewhere = [...others].some((id) => {
      const c = byId.get(id)
      return !!c && isFullDay(c)
    })
    const free = ranked(usable, input).filter((c) => worthy(c, input) && !others.has(c.id) && !(isFullDay(c) && (isLight || parkElsewhere)) && !(isLight && isOuting(c)))
    if (isLight) {
      const taken = new Set([...others])
      const picks = lightPicks(free.filter((c) => !current.has(c.id) || variant % 2 === 1), taken, input, shell, rule)
      const days = [...plan.days]
      const ordered = orderPinned(input, picks, input.destination.latlng)
      days[dayIndex] = finishDay(shell, ordered, scheduleDay(ordered, input.pace, food, new Set([...usedFood, ...picks.map((c) => c.id)]), true, shell.date, undefined, limitsOf(shell, input)), rule.perDay)
      return { ...plan, days }
    }
    let pool = free.filter((c) => !current.has(c.id) && !isFullDay(c))
    if (pool.length < rule.perDay) pool = free.filter((c) => !isFullDay(c))
    if (pool.length === 0) return plan
    if (day.rainy) pool = [...pool].sort((a, b) => Number(b.indoor) - Number(a.indoor))
    // Different variants start from different well-ranked places, so "regenerate" really changes the day.
    const seed = pool[variant % Math.min(6, pool.length)]!
    const near = pool
      .filter((c) => c.id !== seed.id && haversineKm(seed.latlng, c.latlng) <= 6)
      .map((c) => ({ c, v: scoreCandidate(c, input) * (1 - haversineKm(seed.latlng, c.latlng) / 7) * (day.rainy && c.indoor ? 1.6 : 1) }))
      .sort((a, b) => b.v - a.v)
      .map((x) => x.c)
    const picked = [seed]
    let load = slots(seed, rule.perDay)
    const cap = day.free ? Math.max(1, rule.perDay - 1) : rule.perDay
    // Same variety rule as full plans: prefer a mix of place types within the day.
    const mainType = (c: Candidate) => c.typeIds.find((t) => t in TYPE_WEIGHT_KEYS) ?? ''
    const rest = [...near]
    while (rest.length && load < cap) {
      const counts = new Map<string, number>()
      for (const p of picked) counts.set(mainType(p), (counts.get(mainType(p)) ?? 0) + 1)
      let bi = -1
      let bv = -Infinity
      rest.forEach((c, i) => {
        if (load + slots(c, rule.perDay) > cap) return
        if (isOuting(c) && picked.some(isOuting)) return
        const v = (rest.length - i) * 0.7 ** (counts.get(mainType(c)) ?? 0)
        if (v > bv) {
          bv = v
          bi = i
        }
      })
      if (bi < 0) break
      const [c] = rest.splice(bi, 1)
      picked.push(c!)
      load += slots(c!, rule.perDay)
    }
    const taken = new Set([...others, ...picked.map((c) => c.id)])
    const limits = limitsOf(shell, input)
    const ordered = fillThinDay(orderPinned(input, picked, input.destination.latlng), free, taken, input, food, usedFood, day.rainy, limits, shell.date)
    const days = [...plan.days]
    days[dayIndex] = finishDay(shell, ordered, scheduleDay(ordered, input.pace, food, new Set([...usedFood, ...ordered.map((c) => c.id)]), true, shell.date, undefined, limits), rule.perDay)
    return { ...plan, days }
  },

  reschedule(input, candidates, plan, visitsByDay, travel) {
    const rule = PACE_RULES[input.pace]
    const byId = new Map(candidates.map((c) => [c.id, c]))
    // The same rule as when planning: with local food wanted, only places serving it (this step picks the
    // meals the traveller finally sees).
    const local = wantsLocalFood(input)
    const food = candidates.filter(
      (c) => (c.mealOnly || c.categories.includes('food')) && (!local || !c.mealOnly || servesLocalFood(c, input.destination.countryCode)) && (!input.diet || servesDiet(c, input.diet)),
    )
    const usedFood = new Set<string>(visitsByDay.flat())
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
      return finishDay(shell, visits, scheduleDay(visits, input.pace, food, usedFood, false, shell.date, travel, limitsOf({ ...shell, segment: day.segment }, input)), rule.perDay)
    })
    return { ...plan, days }
  },
}

function finishDay(shell: Shell, visits: Candidate[], r: ScheduleResult, perDay: number): PlanDay {
  // A day that is only the flight out or home holds just that journey.
  const flight = shell.arrival?.flightDay ? shell.arrival : shell.departure?.flightDay ? shell.departure : null
  if (flight) {
    const out: PlanDay = { ...shell, items: [flight], totalKm: 0, warnings: [] }
    for (const k of ['transfer', 'arrival', 'departure', 'bounds', 'free', 'holiday', 'hot', 'cold', 'climate'] as const) if (!out[k]) delete out[k]
    return out
  }
  const warnings = [...r.warnings]
  const kept = visits.filter((v) => !r.trimmed.includes(v))
  if (shell.rainy && kept.length > 0) {
    const indoorMin = kept.filter((v) => v.indoor).reduce((s, v) => s + v.visitMin, 0)
    const allMin = kept.reduce((s, v) => s + v.visitMin, 0)
    if (indoorMin / allMin < 0.5) warnings.push('rain_outdoor')
  }
  const shortDay = !!(shell.transfer || shell.arrival || shell.departure || shell.bounds)
  if (kept.length < Math.min(2, perDay) && !(shortDay && kept.length > 0) && !kept.some(isFullDay) && !(shortDay && kept.length === 0 && shell.bounds)) warnings.push('few_places')
  const out: PlanDay = { ...shell, items: r.items, totalKm: r.totalKm, warnings }
  for (const k of ['transfer', 'arrival', 'departure', 'bounds'] as const) if (!out[k]) delete out[k]
  if (!out.free) delete out.free
  if (!out.holiday) delete out.holiday
  if (!out.hot) delete out.hot
  if (!out.cold) delete out.cold
  if (!out.climate) delete out.climate
  return out
}

function visitIds(day: PlanDay): string[] {
  return day.items.filter((i): i is VisitItem => i.kind === 'visit').map((i) => i.candidateId)
}
function mealIds(day: PlanDay): string[] {
  return day.items.filter((i): i is MealItem => i.kind === 'meal' && i.suggestionId !== null).map((i) => i.suggestionId!)
}

function forecastWarning(dates: string[], weather: Weather): PlanWarning[] {
  // Could not fetch it: say that, not "beyond the 16-day range".
  if (weather.failed) return ['forecast_failed']
  const covered = dates.filter((d) => weather.byDate[d]).length
  return covered === 0 ? ['forecast_none'] : covered < dates.length ? ['forecast_partial'] : []
}

export const engines: Record<string, PlanningEngine> = { [ruleEngine.id]: ruleEngine }
