import { ProviderError } from '../lib/errors.js'
import type { ProviderFetcher } from '../providers/fetcher.js'

export const ROUTE_MODES = ['walk', 'drive', 'bicycle', 'transit'] as const
export type RouteMode = (typeof ROUTE_MODES)[number]

// Public transport: Geoapify's "transit" first; where it finds nothing, "approximated_transit"
// (built from the transit lines recorded in OpenStreetMap).
const GEOAPIFY_MODES: Record<RouteMode, string[]> = { walk: ['walk'], drive: ['drive'], bicycle: ['bicycle'], transit: ['transit', 'approximated_transit'] }

export type RouteResult =
  | { mode: RouteMode; distanceM: number | null; timeS: number; source: 'geoapify' | 'transitous'; via?: string; departure?: { date: string; time: string; asked: boolean } }
  | { mode: RouteMode; unavailable: true }

type MotisLeg = { mode?: string; routeShortName?: string; routeLongName?: string; displayName?: string; headsign?: string; agencyName?: string; distance?: number; duration?: number; to?: { name?: string } }
type MotisPlan = { itineraries?: Array<{ duration?: number; transfers?: number; legs?: MotisLeg[] }> }

const MODE_NAMES: Record<string, string> = { BUS: 'Bus', COACH: 'Coach', SUBWAY: 'Metro', METRO: 'Metro', TRAM: 'Tram', RAIL: 'Train', REGIONAL_RAIL: 'Train', REGIONAL_FAST_RAIL: 'Train', HIGHSPEED_RAIL: 'High-speed train', LONG_DISTANCE: 'Train', NIGHT_RAIL: 'Night train', SUBURBAN: 'Suburban train', FERRY: 'Ferry', AIRPLANE: 'Flight', FUNICULAR: 'Funicular', AERIAL_LIFT: 'Cable car' }

/** A line as people know it ("MRT KJ", "Bus 101"); a feed's internal number ("8136340") becomes the kind of line. */
export function lineName(l: MotisLeg): string {
  const useful = (x?: string) => !!x?.trim() && !/^\d{5,}$/.test(x.trim())
  const kind = MODE_NAMES[l.mode ?? ''] ?? (l.mode ? l.mode.charAt(0) + l.mode.slice(1).toLowerCase().replace(/_/g, ' ') : 'Transit')
  const n = [l.displayName, l.routeShortName, l.routeLongName].find(useful)?.trim()
  // The bare kind ("Train") says nothing: with the operator and where it goes ("KTM Train to Port Klang").
  const toward = [l.headsign, l.to?.name].find(useful)?.trim()
  const by = useful(l.agencyName) ? `${l.agencyName!.trim()} ` : ''
  if (n && n.toLowerCase() !== kind.toLowerCase()) return toward && n.length <= 6 ? `${n} (${toward})` : n
  return toward ? `${by}${kind} (${toward})` : `${by}${kind}`
}

/**
 * When to ask for a connection: the trip day and time (local, from the longitude) when timetables reach it
 * (within 60 days); otherwise the next same weekday at that time — timetables rarely run further ahead.
 */
export function departureFor(at: string | undefined, lng: number, now = new Date()): { iso: string; date: string; time: string; asked: boolean } {
  const m = at ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(at) : null
  const time = m ? `${m[2]}:${m[3]}` : '10:00'
  const today = now.toISOString().slice(0, 10)
  let date = m?.[1] ?? ''
  const days = date ? (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000 : -1
  const asked = days >= 0 && days <= 60
  if (!asked) {
    const want = date ? new Date(`${date}T00:00:00Z`).getUTCDay() : (now.getUTCDay() + 1) % 7
    const d = new Date(`${today}T00:00:00Z`)
    do d.setUTCDate(d.getUTCDate() + 1)
    while (d.getUTCDay() !== want)
    date = d.toISOString().slice(0, 10)
  }
  const offsetH = Math.round(lng / 15)
  const utc = new Date(Date.parse(`${date}T${time}:00Z`) - offsetH * 3_600_000)
  return { iso: utc.toISOString().slice(0, 16) + ':00Z', date, time, asked }
}

/**
 * Public transport via Transitous (MOTIS 2): the fastest itinerary for a typical daytime departure,
 * summarised as its lines ("Bus 101 → MRT KJ"). null when there is no connection in its data.
 */
export async function transitRoute(fetcher: ProviderFetcher, contact: string, from: [number, number], to: [number, number], at?: string): Promise<RouteResult | null> {
  const p = (x: [number, number]) => `${x[0].toFixed(5)},${x[1].toFixed(5)}`
  const dep = departureFor(at, from[1])
  const url = `https://api.transitous.org/api/v5/plan?fromPlace=${p(from)}&toPlace=${p(to)}&time=${encodeURIComponent(dep.iso)}`
  const res = await fetcher.fetchJson<MotisPlan>('transitous', {
    url,
    headers: { 'User-Agent': `TravelAtlas/0.1 (personal travel planner; ${contact})` },
    retries: 1,
  })
  const its = (res.data.itineraries ?? []).filter((i) => typeof i.duration === 'number')
  if (its.length === 0) return null
  const best = its.reduce((a, b) => (b.duration! < a.duration! ? b : a))
  const legs = best.legs ?? []
  const transitLegs = legs.filter((l) => l.mode && l.mode !== 'WALK')
  if (transitLegs.length === 0) return null // walking only: not a public transport answer
  const via = transitLegs.map(lineName).join(' → ')
  const dist = legs.every((l) => typeof l.distance === 'number') ? legs.reduce((s, l) => s + (l.distance ?? 0), 0) : null
  return { mode: 'transit', timeS: Math.round(best.duration!), distanceM: dist !== null ? Math.round(dist) : null, source: 'transitous', via, departure: { date: dep.date, time: dep.time, asked: dep.asked } }
}

/** Travel time and distance between two points (Geoapify Routing, 1 credit, cached 14 days). */
export async function routeBetween(fetcher: ProviderFetcher, from: [number, number], to: [number, number], mode: RouteMode, opts: { transitousContact?: string; at?: string } = {}): Promise<RouteResult> {
  if (mode === 'transit' && opts.transitousContact) {
    try {
      const r = await transitRoute(fetcher, opts.transitousContact, from, to, opts.at)
      if (r) return r
    } catch {
      // fall back to Geoapify below
    }
  }
  const wp = (p: [number, number]) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`
  const modes = GEOAPIFY_MODES[mode]
  for (const [i, m] of modes.entries()) {
    const url = `https://api.geoapify.com/v1/routing?waypoints=${wp(from)}|${wp(to)}&mode=${m}`
    try {
      const res = await fetcher.fetchJson<{ features?: Array<{ properties?: { distance?: number; time?: number } }> }>('geoapify', {
        url,
        auth: { type: 'query', param: 'apiKey' },
      })
      const p = res.data.features?.[0]?.properties
      if (p && typeof p.distance === 'number' && typeof p.time === 'number') return { mode, distanceM: Math.round(p.distance), timeS: Math.round(p.time), source: 'geoapify' }
    } catch (e) {
      // "No path could be found" comes back as HTTP 400: try the next variant, else report it.
      const noPath = e instanceof ProviderError && e.code === 'provider_upstream_error' && /HTTP 4\d\d/.test(e.message)
      if (!noPath || i === modes.length - 1) throw e
    }
  }
  return { mode, unavailable: true }
}

/**
 * Driving times and road distances between every pair of points (Geoapify Route Matrix:
 * n × min(n, 10) credits, cached). null cells mean the service found no route.
 */
export async function routeMatrix(fetcher: ProviderFetcher, pts: Array<[number, number]>): Promise<Array<Array<{ min: number; km: number } | null>>> {
  const locs = pts.map((p) => ({ location: [Number(p[1].toFixed(5)), Number(p[0].toFixed(5))] }))
  const res = await fetcher.fetchJson<{ sources_to_targets?: Array<Array<{ distance: number | null; time: number | null }>> }>('geoapify', {
    url: 'https://api.geoapify.com/v1/routematrix',
    method: 'POST',
    body: { mode: 'drive', sources: locs, targets: locs, units: 'metric' },
    auth: { type: 'query', param: 'apiKey' },
    retries: 1,
  })
  return (res.data.sources_to_targets ?? []).map((row) =>
    row.map((cell) => (cell && typeof cell.time === 'number' && typeof cell.distance === 'number' ? { min: cell.time / 60, km: cell.distance / 1000 } : null)),
  )
}
