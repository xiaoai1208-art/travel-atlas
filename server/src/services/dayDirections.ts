import type { ProviderFetcher } from '../providers/fetcher.js'
import { haversineKm } from '../planner/geo.js'
import type { Activity, TripDetail } from '../repos/trips.js'
import { legDirections } from './directions.js'
import type { LegDirections } from './directions.js'

/**
 * How to get from each place of one trip day to the next — and, when the trip has a stay (an activity
 * titled "住宿：…" / "Stay: …" with a location), from it to the first place and back at the end.
 */
export type DayLeg = {
  /** Activity the leg starts / ends at; null = the stay. */
  fromId: string | null
  toId: string | null
  fromName: string
  toName: string
  dir: LegDirections
}

/** Same place: no leg. Further than this between two stops of one day: another city, no leg. */
const SAME_KM = 0.05
const OTHER_CITY_KM = 60

const isStay = (a: Activity) => a.title.startsWith('住宿：') || a.title.startsWith('Stay:')
/** "Fly / drive to the next city" entries: no place of their own, they end the day's chain of stops. */
const isTransfer = (a: Activity) => !a.latlng && (a.transportMode === 'flight' || a.transportMode === 'drive' || a.transportMode === 'other')
const nameOf = (a: Activity) => (a.placeName && !isStay(a) ? a.placeName : a.title.replace(/^(住宿：|Stay: )/, ''))
const addMin = (hhmm: string, min: number) => {
  const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + min
  const c = ((t % 1440) + 1440) % 1440
  return `${String(Math.floor(c / 60)).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`
}
const endOf = (a: Activity) => (a.startTime ? addMin(a.startTime, a.durationMin ?? 60) : null)

export async function dayDirections(fetcher: ProviderFetcher, trip: TripDetail, dayId: string, transitousContact?: string): Promise<{ legs: DayLeg[]; hasStay: boolean }> {
  const i = trip.days.findIndex((d) => d.id === dayId)
  if (i < 0) return { legs: [], hasStay: false }
  const day = trip.days[i]!
  const lastStay = (acts: Activity[]) => [...acts].reverse().find((a) => isStay(a) && a.latlng) ?? null
  const tonight = lastStay(day.activities)
  const lastNight = i > 0 ? lastStay(trip.days[i - 1]!.activities) : null
  const hasStay = trip.days.some((d) => d.activities.some((a) => isStay(a) && a.latlng))

  type Pair = { from: Activity | null; to: Activity | null; a: [number, number]; b: [number, number]; fromName: string; toName: string; departAt: string }
  const pairs: Pair[] = []
  let prev: Activity | null = null
  let sawTransfer = false
  let first: Activity | null = null
  for (const a of day.activities) {
    if (isTransfer(a)) {
      prev = null
      sawTransfer = true
      continue
    }
    if (!a.latlng || isStay(a)) continue
    if (!first && !sawTransfer) first = a
    if (prev?.latlng) {
      const km = haversineKm(prev.latlng, a.latlng)
      if (km >= SAME_KM && km <= OTHER_CITY_KM)
        pairs.push({ from: prev, to: a, a: prev.latlng, b: a.latlng, fromName: nameOf(prev), toName: nameOf(a), departAt: endOf(prev) ?? a.startTime ?? '10:00' })
    }
    prev = a
  }
  // From last night's stay to the first place (not on a day that starts with a flight / drive).
  if (lastNight?.latlng && first?.latlng) {
    const km = haversineKm(lastNight.latlng, first.latlng)
    if (km >= SAME_KM && km <= OTHER_CITY_KM)
      pairs.unshift({ from: null, to: first, a: lastNight.latlng, b: first.latlng, fromName: nameOf(lastNight), toName: nameOf(first), departAt: first.startTime ? addMin(first.startTime, -30) : '09:00' })
  }
  // From the last place back to tonight's stay (or last night's, when the stay is not repeated every day).
  const home = tonight ?? lastNight
  if (home?.latlng && prev?.latlng) {
    const km = haversineKm(prev.latlng, home.latlng)
    if (km >= SAME_KM && km <= OTHER_CITY_KM)
      pairs.push({ from: prev, to: null, a: prev.latlng, b: home.latlng, fromName: nameOf(prev), toName: nameOf(home), departAt: endOf(prev) ?? '20:00' })
  }

  const legs: DayLeg[] = []
  for (const p of pairs) {
    const dir = await legDirections(fetcher, p.a, p.b, { transitousContact, tripDate: day.date, departAt: p.departAt })
    legs.push({ fromId: p.from?.id ?? null, toId: p.to?.id ?? null, fromName: p.fromName, toName: p.toName, dir })
  }
  return { legs, hasStay }
}
