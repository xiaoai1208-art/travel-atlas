import { ProviderError } from '../lib/errors.js'
import type { ProviderFetcher } from '../providers/fetcher.js'

export const ROUTE_MODES = ['walk', 'drive', 'bicycle', 'transit'] as const
export type RouteMode = (typeof ROUTE_MODES)[number]

// Public transport: Geoapify's "transit" first; where it finds nothing, "approximated_transit"
// (built from the transit lines recorded in OpenStreetMap).
const GEOAPIFY_MODES: Record<RouteMode, string[]> = { walk: ['walk'], drive: ['drive'], bicycle: ['bicycle'], transit: ['transit', 'approximated_transit'] }

export type RouteResult =
  | { mode: RouteMode; distanceM: number | null; timeS: number; source: 'geoapify' | 'transitous'; via?: string }
  | { mode: RouteMode; unavailable: true }

type MotisLeg = { mode?: string; routeShortName?: string; displayName?: string; distance?: number; duration?: number }
type MotisPlan = { itineraries?: Array<{ duration?: number; transfers?: number; legs?: MotisLeg[] }> }

/** Next day at 10:00 (server time): a typical daytime departure for comparing connections. */
function typicalDeparture(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(10, 0, 0, 0)
  return d.toISOString()
}

/**
 * Public transport via Transitous (MOTIS 2): the fastest itinerary for a typical daytime departure,
 * summarised as its lines ("Bus 101 → MRT KJ"). null when there is no connection in its data.
 */
export async function transitRoute(fetcher: ProviderFetcher, contact: string, from: [number, number], to: [number, number]): Promise<RouteResult | null> {
  const p = (x: [number, number]) => `${x[0].toFixed(5)},${x[1].toFixed(5)}`
  const url = `https://api.transitous.org/api/v5/plan?fromPlace=${p(from)}&toPlace=${p(to)}&time=${encodeURIComponent(typicalDeparture().slice(0, 13) + ':00:00Z')}`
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
  const via = transitLegs.map((l) => l.displayName || l.routeShortName || l.mode!).join(' → ')
  const dist = legs.every((l) => typeof l.distance === 'number') ? legs.reduce((s, l) => s + (l.distance ?? 0), 0) : null
  return { mode: 'transit', timeS: Math.round(best.duration!), distanceM: dist !== null ? Math.round(dist) : null, source: 'transitous', via }
}

/** Travel time and distance between two points (Geoapify Routing, 1 credit, cached 14 days). */
export async function routeBetween(fetcher: ProviderFetcher, from: [number, number], to: [number, number], mode: RouteMode, opts: { transitousContact?: string } = {}): Promise<RouteResult> {
  if (mode === 'transit' && opts.transitousContact) {
    try {
      const r = await transitRoute(fetcher, opts.transitousContact, from, to)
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
