import { datesBetween } from '../planner/ruleEngine.js'
import { haversineKm } from '../planner/geo.js'
import { sunTimesUtc } from '../planner/sun.js'
import type { TimeNote } from './types.js'

/**
 * Time checks computed from data, not from the AI: dates already past, long flights, public holidays,
 * polar night / short days / midnight sun, whether the nights are dark enough for the aurora and how far
 * the place is from the auroral zone, and where a dated wish (Christmas) has to be.
 */

const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/** Geomagnetic north pole (IGRF-14 dipole, 2025): 80.8° N, 72.8° W. */
const POLE: [number, number] = [80.8, -72.8]

/** Latitude in the Earth's magnetic dipole frame: the aurora's zone is around 65–70° of it. */
export function geomagneticLatitude([lat, lng]: [number, number]): number {
  const s = Math.sin(rad(lat)) * Math.sin(rad(POLE[0])) + Math.cos(rad(lat)) * Math.cos(rad(POLE[0])) * Math.cos(rad(lng - POLE[1]))
  return Math.round(deg(Math.asin(Math.max(-1, Math.min(1, s)))) * 10) / 10
}

/** The sun's declination on a date (same NOAA series as sun.ts). */
function declination(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const doy = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const g = ((2 * Math.PI) / (leap ? 366 : 365)) * (doy - 1)
  return deg(0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g))
}

/** The sun's height at local midnight (its lowest point that night), in degrees. */
export function midnightSunAltitude(date: string, lat: number): number {
  const dec = declination(date)
  return Math.abs(lat) + Math.sign(lat || 1) * dec - 90
}

/** Darker than this at midnight (sun 12° below the horizon) the aurora can be seen when it is out. */
const DARK_ALT = -12

/**
 * Aurora at this place on these dates: "good" in or near the auroral zone (geomagnetic latitude ≥ 62°,
 * e.g. Tromsø, Lapland), "sometimes" with stronger activity (55–62°, e.g. Helsinki, Oslo), else "rare";
 * and whether any night is dark enough at all (not in summer's light nights).
 */
export function auroraAt(latlng: [number, number], dates: string[]): { chance: 'good' | 'sometimes' | 'rare'; dark: boolean; magLat: number } {
  const magLat = geomagneticLatitude(latlng)
  const m = Math.abs(magLat)
  const dark = dates.some((d) => midnightSunAltitude(d, latlng[0]) < DARK_ALT)
  return { chance: m >= 62 ? 'good' : m >= 55 ? 'sometimes' : 'rare', dark, magLat }
}

/** Polar night, days shorter than 6 hours, or midnight sun at a base on its dates. */
export function daylightNotes(city: string, latlng: [number, number], dates: string[]): TimeNote[] {
  const kinds = dates.map((d) => ({ d, s: sunTimesUtc(d, latlng[0], latlng[1]) }))
  const out: TimeNote[] = []
  const polar = kinds.filter((k) => k.s.kind === 'polar_night').map((k) => k.d)
  if (polar.length) out.push({ kind: 'polar_night', city, from: polar[0]!, to: polar[polar.length - 1]! })
  const normal = kinds.flatMap((k) => (k.s.kind === 'normal' ? [(k.s.sunsetUtcMin - k.s.sunriseUtcMin) / 60] : []))
  const shortest = normal.length ? Math.min(...normal) : null
  if (shortest !== null && shortest < 6) out.push({ kind: 'short_daylight', city, hours: Math.round(shortest * 10) / 10 })
  if (kinds.some((k) => k.s.kind === 'midnight_sun')) out.push({ kind: 'midnight_sun', city })
  return out
}

/** The same month and day in the first year on or after today ("12 月 20 日" said on 21 December → next year). */
export function nextOccurrence(date: string, today: string): string {
  let y = Number(date.slice(0, 4))
  const md = date.slice(5)
  const ty = Number(today.slice(0, 4))
  if (y < ty) y = ty
  const leap = (n: number) => (n % 4 === 0 && n % 100 !== 0) || n % 400 === 0
  const inYear = (n: number) => `${n}-${md === '02-29' && !leap(n) ? '02-28' : md}`
  let out = inYear(y)
  while (out < today) out = inYear(++y)
  return out
}

/**
 * A long-haul flight from home: straight-line distance and a rough door-to-door time with one change
 * (800 km/h plus 2.5 h for the connection). An estimate, labelled as such where it is shown.
 */
export function longHaul(from: { name: string; latlng: [number, number] }, to: { name: string; latlng: [number, number] }): TimeNote | null {
  const km = Math.round(haversineKm(from.latlng, to.latlng))
  if (km < 5000) return null
  return { kind: 'long_haul', from: from.name, to: to.name, km, hours: Math.round(km / 800 + 2.5) }
}

export type Base = { name: string; country: string | null; days: number; covers: number[]; latlng?: [number, number] }

/** Dates in the trip that a dated wish needs: Christmas → 24–25 December (Christmas Eve is the main day in the Nordics). */
export function datesFor(kind: string, trip: string[]): string[] {
  if (kind === 'christmas') return trip.filter((d) => d.endsWith('-12-24') || d.endsWith('-12-25'))
  return []
}

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs]
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]))
}

/**
 * The order and lengths of the bases: each dated wish (Christmas) inside the base that covers it, moves
 * between bases not on public holidays, the cities of one country together, and as close to the AI's
 * order and lengths as possible. Returns the bases with their dates, and what could not be satisfied.
 */
export function arrangeBases(
  bases: Base[],
  trip: string[],
  dated: Array<{ index: number; kind: string }>,
  holidayOf: (country: string | null, date: string) => string | null,
): { bases: Array<Base & { start: string; end: string }>; misplaced: Array<{ index: number; date: string }>; moved: Array<{ date: string; holiday: string }> } {
  const n = bases.length
  const orders = n <= 6 ? permutations(bases.map((_, i) => i)) : [bases.map((_, i) => i)]
  // Every way of moving each border between two bases by up to two days (first five bases).
  const m = Math.max(0, Math.min(n, 5) - 1)
  let fullShifts: number[][] = [[]]
  for (let k = 0; k < m; k++) fullShifts = fullShifts.flatMap((s) => [-2, -1, 0, 1, 2].map((x) => [...s, x]))
  let best: { score: number; order: number[]; lengths: number[] } | null = null
  for (const order of orders) {
    // One country's cities together (a cheap way to stop zig-zagging across a border).
    const countries = order.map((i) => bases[i]!.country)
    const switches = countries.filter((c, i) => i > 0 && c !== countries[i - 1]).length
    const minSwitches = new Set(countries).size - 1
    for (const sh of fullShifts) {
      const lengths = order.map((i) => bases[i]!.days)
      sh.forEach((x, k) => {
        lengths[k] += x
        lengths[k + 1] -= x
      })
      if (lengths.some((l) => l < 1)) continue
      let score = -(switches - minSwitches) * 20 - sh.reduce((a, x) => a + Math.abs(x), 0) * 3 - order.reduce((a, b, i) => a + Math.abs(b - i), 0)
      let cursor = 0
      const range = lengths.map((l) => {
        const r = trip.slice(cursor, cursor + l)
        cursor += l
        return r
      })
      // Shorter moves between bases (Levi → Tromsø over land rather than Rovaniemi → Tromsø).
      for (let k = 1; k < order.length; k++) {
        const a = bases[order[k - 1]!]!.latlng
        const z = bases[order[k]!]!.latlng
        if (a && z) score -= haversineKm(a, z) / 100
      }
      for (const w of dated) {
        for (const d of datesFor(w.kind, trip)) {
          const at = range.findIndex((r) => r.includes(d))
          if (at < 0 || !bases[order[at]!]!.covers.includes(w.index)) score -= 100
        }
      }
      for (let k = 1; k < range.length; k++) {
        const day = range[k]![0]!
        if (holidayOf(bases[order[k]!]!.country, day) || holidayOf(bases[order[k - 1]!]!.country, day)) score -= 10
      }
      if (!best || score > best.score) best = { score, order, lengths }
    }
  }
  const b = best ?? { order: bases.map((_, i) => i), lengths: bases.map((x) => x.days), score: 0 }
  let cursor = 0
  const out = b.order.map((i, k) => {
    const l = b.lengths[k]!
    const r = trip.slice(cursor, cursor + l)
    cursor += l
    return { ...bases[i]!, days: l, start: r[0]!, end: r[r.length - 1]! }
  })
  const misplaced: Array<{ index: number; date: string }> = []
  for (const w of dated)
    for (const d of datesFor(w.kind, trip)) {
      const at = out.find((x) => x.start <= d && x.end >= d)
      if (!at || !at.covers.includes(w.index)) misplaced.push({ index: w.index, date: d })
    }
  // Days that are still moving days on a holiday (no better arrangement) are named by the caller.
  const moved: Array<{ date: string; holiday: string }> = []
  for (let k = 1; k < out.length; k++) {
    const h = holidayOf(out[k]!.country, out[k]!.start) ?? holidayOf(out[k - 1]!.country, out[k]!.start)
    if (h) moved.push({ date: out[k]!.start, holiday: h })
  }
  return { bases: out, misplaced, moved }
}

/** Trip dates grouped per holiday-observing country: "FI: 12-24 Christmas Eve, 12-25 …". */
export function holidayNotes(byCountry: Record<string, Record<string, string>>, trip: string[]): TimeNote[] {
  const out: TimeNote[] = []
  for (const [country, hs] of Object.entries(byCountry)) {
    const dates = trip.filter((d) => hs[d])
    if (dates.length) out.push({ kind: 'holiday', country, dates, names: dates.map((d) => hs[d]!) })
  }
  return out
}

export const tripDates = datesBetween

/**
 * Days for each city: the lengths asked for, the rest shared out evenly among the others; when the
 * asked-for lengths do not fit the trip, the cities without one get a day each and the asked ones shrink
 * from the end, so every city keeps at least one day.
 */
export function splitDays(total: number, wanted: Array<number | null>): number[] {
  const n = wanted.length
  const out = wanted.map((w) => (w && w > 0 ? w : 0))
  const free = out.map((w, i) => (w === 0 ? i : -1)).filter((i) => i >= 0)
  let left = total - out.reduce((a, b) => a + b, 0)
  if (free.length) {
    const share = Math.max(1, Math.floor(left / free.length))
    free.forEach((i) => (out[i] = share))
    left = total - out.reduce((a, b) => a + b, 0)
    for (let k = 0; left > 0; k = (k + 1) % free.length, left--) out[free[k]]++
  } else if (left > 0) out[n - 1] += left
  // Too long: take days back from the end, never below one a city.
  for (let i = n - 1; out.reduce((a, b) => a + b, 0) > total && i >= 0; ) {
    if (out[i] > 1) out[i]--
    else i--
  }
  return out
}

