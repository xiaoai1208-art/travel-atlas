import { zoneOffsetMin } from '../../lib/timezone'
import { activityKind } from './activityKind'
import type { Activity } from './types'

/** Minutes after midnight for "HH:MM"; null for a missing or malformed time. */
export function toMin(s: string | null | undefined): number | null {
  if (!s || !/^\d{2}:\d{2}$/.test(s)) return null
  const h = Number(s.slice(0, 2))
  const m = Number(s.slice(3))
  return h < 24 && m < 60 ? h * 60 + m : null
}
export const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`

const rad = (d: number) => (d * Math.PI) / 180

/** Sunrise / sunset (NOAA solar equations) in the destination's local time, or a polar day / night. */
export function sunTimes(date: string, latlng: [number, number], timeZone: string): { rise: string; set: string; daylightH: number } | 'polar_night' | 'midnight_sun' | null {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number]
  const offset = zoneOffsetMin(timeZone, new Date(Date.UTC(y, mo - 1, d, 12)))
  if (offset === null) return null
  const doy = Math.floor((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const g = ((2 * Math.PI) / (leap ? 366 : 365)) * (doy - 1)
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g)
  const cosH = Math.cos(rad(90.833)) / (Math.cos(rad(latlng[0])) * Math.cos(decl)) - Math.tan(rad(latlng[0])) * Math.tan(decl)
  if (cosH > 1) return 'polar_night'
  if (cosH < -1) return 'midnight_sun'
  const ha = (Math.acos(cosH) * 180) / Math.PI
  const noon = 720 - 4 * latlng[1] - eq + offset
  return { rise: hhmm(noon - 4 * ha), set: hhmm(noon + 4 * ha), daylightH: Math.round((8 * ha) / 6) / 10 }
}

const OUTDOOR = /\b(park|zoo|garden|mountain|mount|hill|lake|waterfall|falls|beach|trail|glacier|volcano|canyon|viewpoint|island|forest|reserve)\b|公园|花园|山|湖|瀑布|海滩|步道|冰川|火山|峡谷|观景|森林|保护区/i

/** A best guess from the name and description — used only to warn, never to change a plan. */
export function looksOutdoor(a: Pick<Activity, 'title' | 'description' | 'placeName'>): boolean {
  return OUTDOOR.test(`${a.title} ${a.placeName ?? ''} ${a.description}`)
}

const gapMin = (a: Activity, b: Activity): number => {
  if (!a.latlng || !b.latlng) return 15
  const R = 6371
  const dLat = rad(b.latlng[0] - a.latlng[0])
  const dLng = rad(b.latlng[1] - a.latlng[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latlng[0])) * Math.cos(rad(b.latlng[0])) * Math.sin(dLng / 2) ** 2
  const roadKm = 2 * R * Math.asin(Math.sqrt(h)) * 1.3
  // Same rule as the planner: walk up to 1.5 km, otherwise drive at city speed plus 10 minutes.
  const min = roadKm <= 1.5 ? (roadKm / 4.5) * 60 : (roadKm / 25) * 60 + 10
  return Math.max(10, Math.ceil(min / 5) * 5)
}

const isLunch = (a: Activity) => /^(午餐|Lunch)/.test(a.title)
const isDinner = (a: Activity) => /^(晚餐|Dinner)/.test(a.title)
const durationOf = (a: Activity) => a.durationMin ?? (activityKind(a) === 'stay' ? 0 : 60)

export type DayIssues = { outOfOrder: boolean; overlaps: number; untimed: number; endsAt: number | null; inDark: Activity[]; afterLeaving: Activity[] }

/** The planner's "leave the city for the airport" entry (or the traveller's own departure entry). */
const isLeaving = (a: Activity) => activityKind(a) === 'transfer' && /^(离开.+前往机场|Leave .+ for the airport)/.test(a.title)

/** Problems with the times of one day, in the order the activities are listed. */
export function dayIssues(acts: Activity[], daylight: { rise: number; set: number } | null): DayIssues {
  let outOfOrder = false
  let overlaps = 0
  let untimed = 0
  let prevStart: number | null = null
  let prevEnd: number | null = null
  let endsAt: number | null = null
  const inDark: Activity[] = []
  const afterLeaving: Activity[] = []
  let left = false
  for (const a of acts) {
    if (left && activityKind(a) === 'visit') afterLeaving.push(a)
    if (isLeaving(a)) left = true
    if (activityKind(a) === 'stay') continue
    const s = toMin(a.startTime)
    if (s === null) {
      untimed++
      continue
    }
    const e = s + durationOf(a)
    if (prevStart !== null && s < prevStart) outOfOrder = true
    else if (prevEnd !== null && s < prevEnd - 1) overlaps++
    prevStart = s
    prevEnd = e
    endsAt = Math.max(endsAt ?? 0, e)
    if (daylight && (s < daylight.rise - 20 || e > daylight.set + 20) && activityKind(a) === 'visit' && looksOutdoor(a)) inDark.push(a)
  }
  return { outOfOrder, overlaps, untimed, endsAt, inDark, afterLeaving }
}

/**
 * New start times for the day in its current order: one after another with a travel gap, lunch not
 * before 11:30, dinner not before 18:00. Starts from the earliest time already set (else 09:00).
 * Returns only the activities whose time changes.
 */
export function retimeDay(acts: Activity[]): Map<string, string> {
  const out = new Map<string, string>()
  const timed = acts.filter((a) => activityKind(a) !== 'stay')
  if (!timed.length) return out
  // Start at the day's earliest time already set (else 09:00), whatever was moved to the top.
  const starts = timed.map((a) => toMin(a.startTime)).filter((m): m is number => m !== null)
  let t = starts.length ? Math.min(...starts) : 9 * 60
  let prev: Activity | null = null
  for (const a of timed) {
    // Flights and transfers are fixed by their tickets: keep their time, carry on after them.
    const fixed = activityKind(a) === 'transfer' ? toMin(a.startTime) : null
    if (fixed !== null) {
      t = fixed + durationOf(a)
      prev = null
      continue
    }
    if (prev) t += gapMin(prev, a)
    if (isLunch(a)) t = Math.max(t, 11 * 60 + 30)
    if (isDinner(a)) t = Math.max(t, 18 * 60)
    t = Math.ceil(t / 5) * 5
    const next = hhmm(t)
    if (a.startTime !== next) out.set(a.id, next)
    t += durationOf(a)
    prev = a
  }
  return out
}

/** Where a newly added place fits: after the last activity before dinner (else at the end), and when. */
export function slotForNew(acts: Activity[], durationMin: number): { index: number; startTime: string } {
  const dinnerIdx = acts.findIndex(isDinner)
  const before = dinnerIdx >= 0 ? acts.slice(0, dinnerIdx) : acts
  let end = 9 * 60
  let last: Activity | null = null
  for (const a of before) {
    const s = toMin(a.startTime)
    if (s !== null && activityKind(a) !== 'stay') {
      end = Math.max(end, s + durationOf(a))
      last = a
    }
  }
  const start = last ? end + 15 : 9 * 60
  const dinnerStart = dinnerIdx >= 0 ? toMin(acts[dinnerIdx]!.startTime) : null
  // Fits before dinner → slot it in there; otherwise it goes last, after everything.
  if (dinnerIdx >= 0 && (dinnerStart === null || start + durationMin <= dinnerStart)) return { index: dinnerIdx, startTime: hhmm(start) }
  let lastEnd = start
  for (const a of acts) {
    const s = toMin(a.startTime)
    if (s !== null) lastEnd = Math.max(lastEnd, s + durationOf(a) + 15)
  }
  return { index: acts.length, startTime: hhmm(lastEnd) }
}
