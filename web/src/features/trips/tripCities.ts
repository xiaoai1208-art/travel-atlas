import { haversineKm } from '../../lib/geo'
import type { TripDetail } from './types'

export type TripCity = { key: string; name: string; latlng: [number, number]; days: number[] }

/** "前往岘港市" / "To Da Nang": the planner's transfer entry names the city a day moves to. */
export function cityMovedTo(trip: TripDetail, dayNumbers: number[]): string | null {
  for (const n of dayNumbers) {
    for (const a of trip.days[n - 1]?.activities ?? []) {
      if (a.latlng || !a.transportMode) continue
      const m = /^(?:前往|To )(.+?)(?:（|\(|$)/.exec(a.title)
      if (m) return m[1]!.trim()
    }
  }
  return null
}

/**
 * The cities of a trip in day order: days whose places are within 25 km of each other are one city.
 * Names: the trip's "A · B · C" when it has as many parts, else the planner's "前往 B" entry, else the
 * trip's destination for the first and nothing for the rest (those are left out).
 */
export function tripCities(trip: TripDetail): TripCity[] {
  const groups: Array<{ latlng: [number, number]; days: number[] }> = []
  for (const day of trip.days) {
    const pts = day.activities.map((a) => a.latlng).filter((p): p is [number, number] => !!p)
    if (pts.length === 0) continue
    const c: [number, number] = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]
    const g = groups.find((x) => haversineKm(x.latlng, c) < 25)
    if (g) g.days.push(day.dayIndex + 1)
    else groups.push({ latlng: c, days: [day.dayIndex + 1] })
  }
  const names = trip.destinationName.split(' · ').map((x) => x.trim()).filter(Boolean)
  const out: TripCity[] = []
  groups.forEach((g, i) => {
    const name = names.length === groups.length ? names[i] : i === 0 ? names[0] : cityMovedTo(trip, g.days)
    if (name) out.push({ key: `c${i}`, name, latlng: [Math.round(g.latlng[0] * 10) / 10, Math.round(g.latlng[1] * 10) / 10], days: g.days })
  })
  return out
}
