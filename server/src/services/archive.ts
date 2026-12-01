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

export function manualCountries(db: DB): string[] {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(VISITED_KEY) as { value: string } | undefined
  try {
    const v = r ? (JSON.parse(r.value) as unknown) : []
    return Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && Boolean(getCountry(c))) : []
  } catch {
    return []
  }
}

export function setManualCountries(db: DB, codes: string[]): string[] {
  const clean = [...new Set(codes.map((c) => c.toUpperCase()))]
  for (const c of clean) if (!getCountry(c)) throw new AppError(400, 'unknown_country', `Unknown country code: ${c}`)
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(VISITED_KEY, JSON.stringify(clean.sort()))
  return manualCountries(db)
}

export function buildArchive(db: DB, today = new Date().toISOString().slice(0, 10)): Archive {
  const counts = new Map(
    (db.prepare('SELECT trip_id, COUNT(*) AS n FROM memories WHERE trip_id IS NOT NULL GROUP BY trip_id').all() as Array<{ trip_id: string; n: number }>).map((r) => [r.trip_id, r.n]),
  )
  const photoCounts = new Map(
    (db.prepare('SELECT trip_id, COUNT(*) AS n FROM photos WHERE trip_id IS NOT NULL GROUP BY trip_id').all() as Array<{ trip_id: string; n: number }>).map((r) => [r.trip_id, r.n]),
  )
  const covers = new Map(
    (
      db
        .prepare(
          `SELECT p.trip_id, p.file_name FROM photos p
           WHERE p.trip_id IS NOT NULL AND p.created_at = (SELECT MIN(created_at) FROM photos q WHERE q.trip_id = p.trip_id)`,
        )
        .all() as Array<{ trip_id: string; file_name: string }>
    ).map((r) => [r.trip_id, `/uploads/${encodeURIComponent(r.file_name)}`]),
  )
  const trips: ArchiveTrip[] = listTrips(db).map((t) => ({
    id: t.id,
    name: t.name,
    destinationName: t.destinationName,
    countryCode: t.countryCode,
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
    if (!t.countryCode) continue
    const c = byCountry.get(t.countryCode) ?? { trips: 0, lastVisit: null, manual: false }
    c.trips++
    if (!c.lastVisit || t.endDate > c.lastVisit) c.lastVisit = t.endDate
    byCountry.set(t.countryCode, c)
  }
  for (const code of manualCountries(db)) {
    const c = byCountry.get(code) ?? { trips: 0, lastVisit: null, manual: true }
    c.manual = true
    byCountry.set(code, c)
  }
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n
  return {
    stats: {
      tripsFinished: finished.length,
      tripsUpcoming: trips.length - finished.length,
      countries: byCountry.size,
      daysTravelled: finished.reduce((s, t) => s + t.days, 0),
      memories: n('SELECT COUNT(*) AS n FROM memories'),
      photos: n('SELECT COUNT(*) AS n FROM photos'),
    },
    countries: [...byCountry.entries()].map(([code, v]) => ({ code, ...v })).sort((a, b) => (b.lastVisit ?? '').localeCompare(a.lastVisit ?? '') || a.code.localeCompare(b.code)),
    trips,
  }
}
