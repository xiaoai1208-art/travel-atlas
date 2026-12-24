import type { ProviderFetcher } from '../providers/fetcher.js'
import { haversineKm } from '../planner/geo.js'
import { routeBetween } from './routing.js'

/**
 * Directions from one stop to the next, for the handbook: walking, public transport (lines, stops,
 * changes) and, when neither works, a taxi — and which of them to take, with the reason.
 * Public transport and walking come from Transitous (open timetables + OpenStreetMap); a taxi's time
 * from Geoapify's road route. Nothing is estimated except where it says so.
 */

export type RideMode = 'subway' | 'rail' | 'tram' | 'bus' | 'ferry' | 'cable' | 'other'
export type WalkStep = { kind: 'walk'; meters: number; min: number }
export type RideStep = {
  kind: 'ride'
  mode: RideMode
  /** The line as the operator names it ("東京メトロ半蔵門線 Tokyo Metro Hanzōmon Line"), else its short name. */
  line: string
  /** Short line code shown on signs and maps ("Z", "JB"), when different from `line`. */
  code: string | null
  /** Line colour from the timetable, "#8f76d6". */
  color: string | null
  /** Where the train / bus is heading (towards …). */
  headsign: string | null
  /** Get on here … */
  from: string
  /** … and off here, after `stops` stops. */
  to: string
  stops: number
  min: number
}
export type Step = WalkStep | RideStep

export type LegDirections = {
  /** Straight-line distance between the two places. */
  km: number
  /**
   * Walking by the street network; null when it is over about an hour on foot. `estimated` when the route could
   * not be looked up and this is the straight line × 1.3 at 4.5 km/h.
   */
  walk: { meters: number; min: number; estimated?: boolean } | null
  /** The quickest public transport, with every step; null when there is none (see `transitStatus`). */
  transit: { min: number; transfers: number; steps: Step[] } | null
  /** 'ok', 'none' (looked up: no connection), 'error' (could not look it up), 'off' (no contact configured). */
  transitStatus: 'ok' | 'none' | 'error' | 'off'
  /** By car / taxi on the road network; only looked up when walking and public transport don't do. */
  drive: { km: number; min: number } | null
  /** What to take. */
  pick: 'walk' | 'transit' | 'taxi'
  /**
   * Why: 'near' (a short walk), 'faster' (public transport saves time), 'similar' (about as quick on foot),
   * 'no_transit' (no public transport found, walkable), 'far' (too far to walk, no public transport),
   * 'no_lookup' (public transport could not be looked up, and it is a long walk).
   */
  why: 'near' | 'faster' | 'similar' | 'no_transit' | 'far' | 'no_lookup'
  /** The timetable day used (YYYY-MM-DD): the same weekday next week, at the planned time. */
  timetableDate: string | null
}

const WALK_ALWAYS_MIN = 15
const WALK_OK_MIN = 30
const SAVE_MIN = 5

type MotisPlace = { name?: string }
type MotisLeg = {
  mode?: string
  duration?: number
  distance?: number
  from?: MotisPlace
  to?: MotisPlace
  headsign?: string
  routeShortName?: string
  routeLongName?: string
  displayName?: string
  routeColor?: string
  agencyName?: string
  intermediateStops?: unknown[]
}
type MotisItinerary = { duration?: number; transfers?: number; legs?: MotisLeg[] }
type MotisPlan = { direct?: MotisItinerary[]; itineraries?: MotisItinerary[] }

const RIDE: Record<string, RideMode> = {
  SUBWAY: 'subway',
  METRO: 'subway',
  TRAM: 'tram',
  BUS: 'bus',
  COACH: 'bus',
  FERRY: 'ferry',
  CABLE_CAR: 'cable',
  FUNICULAR: 'cable',
  AERIAL_LIFT: 'cable',
  AREAL_LIFT: 'cable',
  RAIL: 'rail',
  REGIONAL_RAIL: 'rail',
  REGIONAL_FAST_RAIL: 'rail',
  SUBURBAN: 'rail',
  HIGHSPEED_RAIL: 'rail',
  LONG_DISTANCE: 'rail',
  NIGHT_RAIL: 'rail',
}

const minutes = (s: number | undefined) => Math.max(1, Math.round((s ?? 0) / 60))
const clean = (s: string | undefined) => (s ?? '').trim()

/**
 * The timetable moment to ask for: the trip day's weekday in the week after this one, at the planned
 * local time. Fixed for a whole week, so the answer can be cached for a week. Timetables a year ahead
 * do not exist yet; this is how the line runs now on that weekday.
 */
export function timetableMoment(tripDate: string, localTime: string, lng: number, now = new Date()): { iso: string; date: string } {
  const weekday = new Date(`${tripDate}T12:00:00Z`).getUTCDay() // 0 = Sunday
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const mondayNext = new Date(today)
  mondayNext.setUTCDate(today.getUTCDate() + ((8 - today.getUTCDay()) % 7 || 7))
  const day = new Date(mondayNext)
  day.setUTCDate(mondayNext.getUTCDate() + ((weekday + 6) % 7))
  const date = day.toISOString().slice(0, 10)
  const [h, m] = (/^\d{2}:\d{2}$/.test(localTime) ? localTime : '10:00').split(':').map(Number) as [number, number]
  // Local clock → UTC with the offset of the longitude (1 h per 15°): close enough to ask for a daytime
  // connection; the times themselves are not printed.
  const offsetMin = Math.round(lng / 15) * 60
  const utc = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), h, m) - offsetMin * 60_000)
  // Round to the quarter hour so nearby departures share a cached answer.
  utc.setUTCMinutes(Math.floor(utc.getUTCMinutes() / 15) * 15, 0, 0)
  return { iso: utc.toISOString().replace('.000Z', 'Z'), date }
}

function stepsOf(it: MotisItinerary): Step[] {
  const out: Step[] = []
  for (const l of it.legs ?? []) {
    if (!l.mode || l.mode === 'WALK' || l.mode === 'FOOT') {
      const meters = Math.round(l.distance ?? 0)
      if (meters < 20 && minutes(l.duration) <= 1) continue
      const last = out[out.length - 1]
      if (last?.kind === 'walk') {
        last.meters += meters
        last.min += minutes(l.duration)
      } else out.push({ kind: 'walk', meters, min: minutes(l.duration) })
      continue
    }
    // A bare long number ("4702291") is a timetable's internal trip id, not something on the train.
    const idLike = (x: string) => /^\d{5,}$/.test(x)
    const named = (x: string) => (idLike(x) ? '' : x)
    const long = named(clean(l.routeLongName).replace(/^-$/, ''))
    const short = named(clean(l.routeShortName)) || named(clean(l.displayName))
    const line = long || short || named(clean(l.agencyName)) || l.mode
    // Some timetables file metro lines as "rail": the line's own name says otherwise.
    const metro = /metro|subway|u-bahn|underground|メトロ|地下鉄|地铁|捷運|지하철/i.test(`${long} ${clean(l.displayName)}`)
    let mode: RideMode = RIDE[l.mode] ?? 'other'
    if (metro && mode === 'rail') mode = 'subway'
    // South Korea's national feed (KTDB) files its city buses as trams; Korea has no city trams in it.
    if (mode === 'tram' && clean(l.agencyName) === 'KTDB') mode = 'bus'
    out.push({
      kind: 'ride',
      mode,
      line,
      code: short && short !== line ? short : null,
      color: l.routeColor && /^[0-9a-f]{6}$/i.test(l.routeColor) ? `#${l.routeColor.toLowerCase()}` : null,
      headsign: clean(l.headsign) || null,
      from: clean(l.from?.name),
      to: clean(l.to?.name),
      stops: (Array.isArray(l.intermediateStops) ? l.intermediateStops.length : 0) + 1,
      min: minutes(l.duration),
    })
  }
  return out
}

/** The quickest itinerary; among equally quick ones (within 3 min), the one with fewer changes. */
function best(its: MotisItinerary[]): MotisItinerary | null {
  const ok = its.filter((i) => typeof i.duration === 'number' && (i.legs ?? []).some((l) => l.mode && l.mode !== 'WALK'))
  if (!ok.length) return null
  const fastest = Math.min(...ok.map((i) => i.duration!))
  return ok.filter((i) => i.duration! <= fastest + 180).sort((a, b) => (a.transfers ?? 0) - (b.transfers ?? 0) || a.duration! - b.duration!)[0]!
}

export type DirectionsOptions = { transitousContact?: string; tripDate: string; departAt: string }

export async function legDirections(fetcher: ProviderFetcher, from: [number, number], to: [number, number], opts: DirectionsOptions): Promise<LegDirections> {
  const km = Math.round(haversineKm(from, to) * 100) / 100
  let walk: LegDirections['walk'] = null
  let transit: LegDirections['transit'] = null
  let transitStatus: LegDirections['transitStatus'] = 'off'
  let timetableDate: string | null = null
  if (opts.transitousContact) {
    const when = timetableMoment(opts.tripDate, opts.departAt, from[1])
    timetableDate = when.date
    const p = (x: [number, number]) => `${x[0].toFixed(5)},${x[1].toFixed(5)}`
    const url =
      `https://api.transitous.org/api/v5/plan?fromPlace=${p(from)}&toPlace=${p(to)}&time=${encodeURIComponent(when.iso)}` +
      '&directModes=WALK&maxDirectTime=3600&numItineraries=5'
    try {
      const res = await fetcher.fetchJson<MotisPlan>('transitous', {
        url,
        headers: { 'User-Agent': `TravelAtlas/0.1 (personal travel planner; ${opts.transitousContact})` },
        ttlSeconds: 7 * 86_400,
        retries: 1,
      })
      const direct = (res.data.direct ?? []).find((d) => typeof d.duration === 'number')
      if (direct) {
        const meters = Math.round((direct.legs ?? []).reduce((s, l) => s + (l.distance ?? 0), 0))
        walk = { meters, min: minutes(direct.duration) }
      }
      const b = best(res.data.itineraries ?? [])
      transit = b ? { min: minutes(b.duration), transfers: b.transfers ?? 0, steps: stepsOf(b) } : null
      transitStatus = transit ? 'ok' : 'none'
    } catch {
      transitStatus = 'error'
    }
  }
  // Not looked up (or over an hour on foot): estimate from the straight line, said as such.
  if (!walk && transitStatus !== 'ok' && transitStatus !== 'none') {
    const meters = Math.round(km * 1300)
    walk = { meters, min: Math.max(1, Math.round((meters / 4500) * 60)), estimated: true }
  }
  if (walk?.estimated && walk.min > 90) walk = null
  const walkMin = walk?.min ?? null
  let pick: LegDirections['pick']
  let why: LegDirections['why']
  if (walkMin !== null && walkMin <= WALK_ALWAYS_MIN) [pick, why] = ['walk', 'near']
  else if (transit && (walkMin === null || transit.min <= walkMin - SAVE_MIN)) [pick, why] = ['transit', 'faster']
  else if (transit && walkMin !== null && walkMin <= WALK_OK_MIN) [pick, why] = ['walk', 'similar']
  else if (transit) [pick, why] = ['transit', 'faster']
  else if (walkMin !== null && walkMin <= WALK_OK_MIN) [pick, why] = ['walk', 'no_transit']
  else [pick, why] = ['taxi', transitStatus === 'none' ? 'far' : 'no_lookup']
  let drive: LegDirections['drive'] = null
  if (pick === 'taxi') {
    try {
      const r = await routeBetween(fetcher, from, to, 'drive')
      if (!('unavailable' in r)) drive = { km: Math.round((r.distanceM ?? km * 1300) / 100) / 10, min: minutes(r.timeS) }
    } catch {
      drive = null
    }
  }
  return { km, walk, transit, transitStatus, drive, pick, why, timetableDate }
}
