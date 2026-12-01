import type { ProviderFetcher } from '../providers/fetcher.js'
import { placesNear } from '../services/geoapify.js'
import type { Poi } from '../services/geoapify.js'
import { haversineKm } from './geo.js'
import type { Candidate, Plan, PlanInput, VisitItem } from './types.js'

/** A real restaurant / food court from OpenStreetMap (via Geoapify), usable only for meal suggestions. */
export function poiToCandidate(p: Poi, centre: [number, number]): Candidate {
  const foodCourt = p.categories.includes('catering.food_court')
  return {
    id: `geo:${p.id}`,
    name: { zh: null, en: p.name },
    description: { zh: null, en: null },
    latlng: p.latlng,
    categories: ['food'],
    // Food courts / hawker centres count as local food destinations, like their Wikidata counterparts.
    typeIds: [foodCourt ? 'Q1192284' : 'osm:restaurant'],
    indoor: true,
    mealOnly: true,
    sitelinks: 0,
    whs: false,
    website: p.website,
    address: p.address,
    wikipedia: { zh: null, en: null },
    sourceUrl: p.osmUrl ?? 'https://www.openstreetmap.org/',
    image: null,
    visitMin: 60,
    distanceFromCentreKm: Math.round(haversineKm(centre, p.latlng) * 10) / 10,
    source: 'geoapify',
    openingHours: p.openingHours,
    cuisine: p.cuisine,
    brand: p.brand,
    phone: p.phone,
  }
}

/**
 * Restaurants around the destination from Geoapify (free key, 5 credits, cached 14 days).
 * Without a key, or if the service fails, the plan simply uses Wikidata's restaurants as before.
 */
export async function fetchFoodCandidates(fetcher: ProviderFetcher, input: PlanInput): Promise<Candidate[]> {
  try {
    const pois = await placesNear(fetcher, input.destination.latlng, input.destination.radiusKm, 'food', 'en', 100)
    return pois.map((p) => poiToCandidate(p, input.destination.latlng))
  } catch {
    // No key, quota used up or service down: the plan uses Wikidata's restaurants as before.
    return []
  }
}

/**
 * Restaurants around each day's stops (1.5 km circles, 2 credits each, cached), so meals next to
 * outlying stops still get real nearby suggestions. Stops close to an already searched circle share it.
 * Returns only places not already known.
 */
export async function fetchFoodNearDays(fetcher: ProviderFetcher, plan: Plan, candidates: Candidate[], dayIndices?: number[]): Promise<Candidate[]> {
  const byId = new Map(candidates.map((c) => [c.id, c]))
  const known = new Set(candidates.map((c) => c.id))
  const searched: Array<[number, number]> = []
  const out: Candidate[] = []
  for (const [i, day] of plan.days.entries()) {
    if (dayIndices && !dayIndices.includes(i)) continue
    const stops = day.items
      .filter((it): it is VisitItem => it.kind === 'visit')
      .map((it) => byId.get(it.candidateId)?.latlng)
      .filter((p): p is [number, number] => !!p)
    for (const stop of stops) {
      if (searched.length >= 40) return out
      if (searched.some((c) => haversineKm(c, stop) < 1)) continue
      // Rounded (~500 m) so that repeated plans reuse the cached request.
      const centre: [number, number] = [Math.round(stop[0] * 200) / 200, Math.round(stop[1] * 200) / 200]
      searched.push(stop)
      let pois
      try {
        pois = await placesNear(fetcher, centre, 1.5, 'food', 'en', 40)
      } catch {
        return out // optional extra: never let it break planning
      }
      for (const p of pois) {
        const c = poiToCandidate(p, centre)
        if (known.has(c.id)) continue
        known.add(c.id)
        if (day.segment !== undefined) c.segment = day.segment
        out.push(c)
      }
    }
  }
  return out
}
