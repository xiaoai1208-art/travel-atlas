import type { DB } from '../db/index.js'
import { getCountry } from '../data/countries.js'
import { AppError } from '../lib/errors.js'
import { budgetSummary } from '../repos/expenses.js'
import { listTrips } from '../repos/trips.js'

/**
 * The long-term travel history: past and upcoming trips with what was recorded for them,
 * and the countries visited — taken from finished trips plus countries the user adds by hand
 * (for travel before they used the app).
 */

const VISITED_KEY = 'archive.visitedCountries'

export type ArchiveTrip = {
  id: string
  name: string
  destinationName: string
  countryCode: string | null
  countryCodes: string[]
  startDate: string
  endDate: string
  days: number
  activities: number
  finished: boolean
  memories: number
  photos: number
  cover: string | null
  spent: number
  currency: string
}

export type Archive = {
  stats: { tripsFinished: number; tripsUpcoming: number; countries: number; daysTravelled: number; memories: number; photos: number }
  countries: Array<{ code: string; trips: number; lastVisit: string | null; manual: boolean }>
  trips: ArchiveTrip[]
}

/** Each person keeps their own list; without a userId the old shared setting is used. */
const visitedKey = (userId?: string) => (userId ? `${VISITED_KEY}:${userId}` : VISITED_KEY)

export function manualCountries(db: DB, userId?: string): string[] {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(visitedKey(userId)) as { value: string } | undefined
  try {
    const v = r ? (JSON.parse(r.value) as unknown) : []
    return Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && Boolean(getCountry(c))) : []
  } catch {
    return []
  }
}

export function setManualCountries(db: DB, codes: string[], userId?: string): string[] {
  const clean = [...new Set(codes.map((c) => c.toUpperCase()))]
  for (const c of clean) if (!getCountry(c)) throw new AppError(400, 'unknown_country', `Unknown country code: ${c}`)
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(visitedKey(userId), JSON.stringify(clean.sort()))
  return manualCountries(db, userId)
}

/**
 * With a userId: the trips that person is on, and only their own memories and photos
 * (memories are personal, trips can be shared).
 */
export function buildArchive(db: DB, today = new Date().toISOString().slice(0, 10), userId?: string): Archive {
  // Every query below filters by owner when there is one; "1" keeps the SQL the same shape otherwise.
  const mine = userId ? 'm.user_id = ?' : '1'
  const args = userId ? [userId] : []
  const counts = new Map(
    (db.prepare(`SELECT m.trip_id, COUNT(*) AS n FROM memories m WHERE m.trip_id IS NOT NULL AND ${mine} GROUP BY m.trip_id`).all(...args) as Array<{ trip_id: string; n: number }>).map((r) => [
      r.trip_id,
      r.n,
    ]),
  )
  const photoCounts = new Map(
    (
      db
        .prepare(`SELECT p.trip_id, COUNT(*) AS n FROM photos p JOIN memories m ON m.id = p.memory_id WHERE p.trip_id IS NOT NULL AND ${mine} GROUP BY p.trip_id`)
        .all(...args) as Array<{ trip_id: string; n: number }>
    ).map((r) => [r.trip_id, r.n]),
  )
  const covers = new Map<string, string>()
  for (const r of db
    .prepare(`SELECT p.trip_id, p.file_name FROM photos p JOIN memories m ON m.id = p.memory_id WHERE p.trip_id IS NOT NULL AND ${mine} ORDER BY p.created_at`)
    .all(...args) as Array<{ trip_id: string; file_name: string }>) {
    if (!covers.has(r.trip_id)) covers.set(r.trip_id, `/uploads/${encodeURIComponent(r.file_name)}`)
  }
  const trips: ArchiveTrip[] = listTrips(db, userId).map((t) => ({
    id: t.id,
    name: t.name,
    destinationName: t.destinationName,
    countryCode: t.countryCode,
    countryCodes: t.countryCodes,
    startDate: t.startDate,
    endDate: t.endDate,
    days: t.dayCount,
    activities: t.activityCount,
    finished: t.status === 'completed' || t.endDate < today,
    memories: counts.get(t.id) ?? 0,
    photos: photoCounts.get(t.id) ?? 0,
    cover: covers.get(t.id) ?? null,
    spent: budgetSummary(db, t.id).actualTotal,
    currency: t.currency,
  }))
  const finished = trips.filter((t) => t.finished)
  const byCountry = new Map<string, { trips: number; lastVisit: string | null; manual: boolean }>()
  for (const t of finished) {
    // Every country of a trip across borders counts as visited.
    for (const code of t.countryCodes) {
      const c = byCountry.get(code) ?? { trips: 0, lastVisit: null, manual: false }
      c.trips++
      if (!c.lastVisit || t.endDate > c.lastVisit) c.lastVisit = t.endDate
      byCountry.set(code, c)
    }
  }
  for (const code of manualCountries(db, userId)) {
    const c = byCountry.get(code) ?? { trips: 0, lastVisit: null, manual: true }
    c.manual = true
    byCountry.set(code, c)
  }
  const n = (sql: string) => (db.prepare(sql).get(...args) as { n: number }).n
  return {
    stats: {
      tripsFinished: finished.length,
      tripsUpcoming: trips.length - finished.length,
      countries: byCountry.size,
      daysTravelled: finished.reduce((s, t) => s + t.days, 0),
      memories: n(`SELECT COUNT(*) AS n FROM memories m WHERE ${mine}`),
      photos: n(`SELECT COUNT(*) AS n FROM photos p JOIN memories m ON m.id = p.memory_id WHERE ${mine}`),
    },
    countries: [...byCountry.entries()].map(([code, v]) => ({ code, ...v })).sort((a, b) => (b.lastVisit ?? '').localeCompare(a.lastVisit ?? '') || a.code.localeCompare(b.code)),
    trips,
  }
}
