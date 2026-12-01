import { ProviderError } from '../lib/errors.js'
import type { ProviderFetcher } from '../providers/fetcher.js'

export const ROUTE_MODES = ['walk', 'drive', 'bicycle', 'transit'] as const
export type RouteMode = (typeof ROUTE_MODES)[number]

// Public transport: Geoapify's "transit" first; where it finds nothing, "approximated_transit"
// (built from the transit lines recorded in OpenStreetMap).
const GEOAPIFY_MODES: Record<RouteMode, string[]> = { walk: ['walk'], drive: ['drive'], bicycle: ['bicycle'], transit: ['transit', 'approximated_transit'] }

export type RouteResult = { mode: RouteMode; distanceM: number; timeS: number } | { mode: RouteMode; unavailable: true }

/** Travel time and distance between two points (Geoapify Routing, 1 credit, cached 14 days). */
export async function routeBetween(fetcher: ProviderFetcher, from: [number, number], to: [number, number], mode: RouteMode): Promise<RouteResult> {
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
      if (p && typeof p.distance === 'number' && typeof p.time === 'number') return { mode, distanceM: Math.round(p.distance), timeS: Math.round(p.time) }
    } catch (e) {
      // "No path could be found" comes back as HTTP 400: try the next variant, else report it.
      const noPath = e instanceof ProviderError && e.code === 'provider_upstream_error' && /HTTP 4\d\d/.test(e.message)
      if (!noPath || i === modes.length - 1) throw e
    }
  }
  return { mode, unavailable: true }
}
