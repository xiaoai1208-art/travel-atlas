import { randomUUID } from 'node:crypto'
import type { DB } from '../db/index.js'
import { AppError } from '../lib/errors.js'

/**
 * Trips, their days and activities.
 * Money is stored as integer hundredths of the currency unit (sen / cents); the API speaks in normal units.
 */

export type TripStatus = 'planning' | 'ongoing' | 'completed'
export type TransportMode = 'walk' | 'drive' | 'bike' | 'transit' | 'taxi' | 'flight' | 'other'
export type Provenance = 'verified' | 'estimated' | 'user' | 'unavailable'

export type Trip = {
  /** The app's trip notes in the other language, until the traveller edits them. */
  notesAlt?: AltText | null
  id: string
  name: string
  destinationName: string
  /** The first (main) country. */
  countryCode: string | null
  /** Every country of the trip in visiting order, the main one first (Tokyo then Seoul → ["JP", "KR"]). */
  countryCodes: string[]
  cityName: string | null
  latlng: [number, number] | null
  startDate: string
  endDate: string
  travellers: number
  budget: number | null
  currency: string
  notes: string
  status: TripStatus
  createdAt: string
  updatedAt: string
}

/** The app's text in the other language: {lang, text} — only while the traveller has not edited it. */
export type AltText = { lang: 'zh' | 'en'; title?: string; info?: string; notes?: string; placeName?: string | null; description?: string }

export type TripDay = { id: string; tripId: string; dayIndex: number; date: string; notes: string; notesAlt?: AltText | null }

export type Activity = {
  id: string
  dayId: string
  position: number
  startTime: string | null
  title: string
  placeId: string | null
  placeName: string | null
  address: string | null
  description: string
  imageUrl: string | null
  imageAttribution: string | null
  latlng: [number, number] | null
  durationMin: number | null
  durationProvenance: Provenance
  transportMode: TransportMode | null
  cost: number | null
  costCurrency: string | null
  costProvenance: Provenance
  notes: string
  /** What the app wrote (opening hours, phone, travel time): read-only, apart from the traveller's notes. */
  info: string
  /** Stays only: nights from this day (check-out that many days later). */
  nights: number | null
  /** The title and app text in the other language (from the planner). */
  alt?: AltText | null
  /** Parked here when the trip was shortened: the day (0-based) it came from; it returns if that day comes back. */
  movedFrom?: number | null
  sourceProvider: string | null
  sourceUrl: string | null
  externalId: string | null
  createdAt: string
  updatedAt: string
}

export type TripRole = 'owner' | 'editor' | 'viewer'
/** role: the signed-in person's role on the trip; memberCount: how many people share it. */
export type TripSummary = Trip & { dayCount: number; activityCount: number; memberCount: number; role?: TripRole }
export type TripDetail = Trip & { days: Array<TripDay & { activities: Activity[] }> }

const now = () => new Date().toISOString()
const toMinor = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v * 100))
const fromMinor = (v: number | null) => (v === null ? null : v / 100)

type TripRow = {
  id: string; name: string; destination_name: string; country_code: string | null; other_countries?: string | null; city_name: string | null; lat: number | null; lng: number | null
  start_date: string; end_date: string; travellers: number; budget_minor: number | null; currency: string; notes: string; status: TripStatus
  created_at: string; updated_at: string; notes_alt?: string | null
}

/** Main country first, then the others, each once. */
export function allCountries(main: string | null, others: string | string[] | null | undefined): string[] {
  const rest = Array.isArray(others) ? others : (others ?? '').split(',')
  return [...new Set([main, ...rest].map((c) => (c ?? '').trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))]
}

function tripFromRow(r: TripRow): Trip {
  return {
    id: r.id,
    name: r.name,
    destinationName: r.destination_name,
    countryCode: r.country_code,
    countryCodes: allCountries(r.country_code, r.other_countries),
    cityName: r.city_name,
    latlng: r.lat !== null && r.lng !== null ? [r.lat, r.lng] : null,
    startDate: r.start_date,
    endDate: r.end_date,
    travellers: r.travellers,
    budget: fromMinor(r.budget_minor),
    currency: r.currency,
    notes: r.notes,
    notesAlt: parseAlt(r.notes_alt),
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

type ActivityRow = {
  id: string; trip_day_id: string; position: number; start_time: string | null; title: string; place_id: string | null; place_name: string | null
  address: string | null; description: string; image_url: string | null; image_attribution: string | null; lat: number | null; lng: number | null
  duration_min: number | null; duration_provenance: Provenance; transport_mode: TransportMode | null; cost_minor: number | null
  cost_currency: string | null; cost_provenance: Provenance; notes: string; source_provider: string | null; source_url: string | null
  external_id: string | null; created_at: string; updated_at: string; info: string | null; nights: number | null; alt?: string | null; moved_from?: number | null; moved_time?: string | null
}

export function parseAlt(s: string | null | undefined): AltText | null {
  if (!s) return null
  try {
    const v = JSON.parse(s) as AltText
    return v && (v.lang === 'zh' || v.lang === 'en') ? v : null
  } catch {
    return null
  }
}

function activityFromRow(r: ActivityRow): Activity {
  return {
    id: r.id,
    dayId: r.trip_day_id,
    position: r.position,
    startTime: r.start_time,
    title: r.title,
    placeId: r.place_id,
    placeName: r.place_name,
    address: r.address,
    description: r.description,
    imageUrl: r.image_url,
    imageAttribution: r.image_attribution,
    latlng: r.lat !== null && r.lng !== null ? [r.lat, r.lng] : null,
    durationMin: r.duration_min,
    durationProvenance: r.duration_provenance,
    transportMode: r.transport_mode,
    cost: fromMinor(r.cost_minor),
    costCurrency: r.cost_currency,
    costProvenance: r.cost_provenance,
    notes: r.notes,
    info: r.info ?? '',
    nights: r.nights ?? null,
    alt: parseAlt(r.alt),
    movedFrom: r.moved_from ?? null,
    sourceProvider: r.source_provider,
    sourceUrl: r.source_url,
    externalId: r.external_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Inclusive list of YYYY-MM-DD dates. */
export function datesBetween(start: string, end: string): string[] {
  const out: string[] = []
  const d = new Date(`${start}T00:00:00Z`)
  const last = new Date(`${end}T00:00:00Z`)
  while (d <= last) {
    out.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

export const MAX_TRIP_DAYS = 90

export type TripInput = {
  name: string
  destinationName: string
  countryCode?: string | null
  /** Every country, main one first; when given, it also sets countryCode. */
  countryCodes?: string[]
  cityName?: string | null
  latlng?: [number, number] | null
  startDate: string
  endDate: string
  travellers: number
  budget?: number | null
  currency: string
  notes?: string
  status?: TripStatus
}

function checkDates(start: string, end: string) {
  if (end < start) throw new AppError(400, 'invalid_dates', 'The return date must be on or after the departure date.')
  if (datesBetween(start, end).length > MAX_TRIP_DAYS) throw new AppError(400, 'trip_too_long', `A trip can be at most ${MAX_TRIP_DAYS} days.`)
}

/**
 * Trips, newest first. With a userId: only the trips that person is a member of, with their role
 * and how many people share the trip.
 */
export function listTrips(db: DB, userId?: string): TripSummary[] {
  const counts = `(SELECT COUNT(*) FROM trip_days d WHERE d.trip_id = t.id) AS day_count,
        (SELECT COUNT(*) FROM activities a JOIN trip_days d ON d.id = a.trip_day_id WHERE d.trip_id = t.id) AS activity_count,
        (SELECT COUNT(*) FROM trip_members x WHERE x.trip_id = t.id) AS member_count`
  const rows = (
    userId
      ? db
          .prepare(
            `SELECT t.*, m.role AS my_role, ${counts}
             FROM trips t JOIN trip_members m ON m.trip_id = t.id AND m.user_id = ?
             ORDER BY t.start_date DESC, t.created_at DESC`,
          )
          .all(userId)
      : db.prepare(`SELECT t.*, NULL AS my_role, ${counts} FROM trips t ORDER BY t.start_date DESC, t.created_at DESC`).all()
  ) as Array<TripRow & { day_count: number; activity_count: number; member_count: number; my_role: TripRole | null }>
  return rows.map((r) => ({
    ...tripFromRow(r),
    dayCount: r.day_count,
    activityCount: r.activity_count,
    memberCount: r.member_count,
    ...(r.my_role ? { role: r.my_role } : {}),
  }))
}

export function getTrip(db: DB, id: string): Trip {
  const r = db.prepare('SELECT * FROM trips WHERE id = ?').get(id) as TripRow | undefined
  if (!r) throw new AppError(404, 'trip_not_found', 'Trip not found')
  return tripFromRow(r)
}

export function getTripDetail(db: DB, id: string): TripDetail {
  const trip = getTrip(db, id)
  const days = db.prepare('SELECT id, trip_id, day_index, date, notes, notes_alt FROM trip_days WHERE trip_id = ? ORDER BY day_index').all(id) as Array<{
    id: string; trip_id: string; day_index: number; date: string; notes: string; notes_alt: string | null
  }>
  const acts = db
    .prepare('SELECT a.* FROM activities a JOIN trip_days d ON d.id = a.trip_day_id WHERE d.trip_id = ? ORDER BY d.day_index, a.position')
    .all(id) as ActivityRow[]
  const byDay = new Map<string, Activity[]>()
  for (const a of acts) {
    const list = byDay.get(a.trip_day_id) ?? []
    list.push(activityFromRow(a))
    byDay.set(a.trip_day_id, list)
  }
  return {
    ...trip,
    days: days.map((d) => ({ id: d.id, tripId: d.trip_id, dayIndex: d.day_index, date: d.date, notes: d.notes, notesAlt: parseAlt(d.notes_alt), activities: byDay.get(d.id) ?? [] })),
  }
}

/** Create a trip; ownerId (the person creating it) becomes its owner. */
export function createTrip(db: DB, input: TripInput, ownerId?: string): TripDetail {
  checkDates(input.startDate, input.endDate)
  const id = randomUUID()
  const t = now()
  const codes = input.countryCodes?.length ? allCountries(null, input.countryCodes) : allCountries(input.countryCode ?? null, [])
  db.transaction(() => {
    db.prepare(
      `INSERT INTO trips (id, name, destination_name, country_code, other_countries, city_name, lat, lng, start_date, end_date, travellers, budget_minor, currency, notes, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.name,
      input.destinationName,
      codes[0] ?? null,
      codes.slice(1).join(','),
      input.cityName ?? null,
      input.latlng?.[0] ?? null,
      input.latlng?.[1] ?? null,
      input.startDate,
      input.endDate,
      input.travellers,
      toMinor(input.budget),
      input.currency,
      input.notes ?? '',
      input.status ?? 'planning',
      t,
      t,
    )
    const insertDay = db.prepare('INSERT INTO trip_days (id, trip_id, day_index, date, notes) VALUES (?, ?, ?, ?, ?)')
    datesBetween(input.startDate, input.endDate).forEach((date, i) => insertDay.run(randomUUID(), id, i, date, ''))
    if (ownerId) db.prepare("INSERT INTO trip_members (trip_id, user_id, role, added_at) VALUES (?, ?, 'owner', ?)").run(id, ownerId, t)
  })()
  return getTripDetail(db, id)
}

/**
 * Update trip fields. If the dates change, days are re-dated by position; added days are created,
 * and activities on removed days move to the new last day (never silently deleted).
 */
export function updateTrip(db: DB, id: string, patch: Partial<TripInput>): { trip: TripDetail; movedActivities: number; restoredActivities: number } {
  const cur = getTrip(db, id)
  const next = { ...cur, ...patch }
  checkDates(next.startDate, next.endDate)
  // A new list of countries replaces the old one; a new main country alone keeps the others.
  const codes = patch.countryCodes
    ? allCountries(null, patch.countryCodes)
    : patch.countryCode !== undefined
      ? allCountries(patch.countryCode, cur.countryCodes.slice(1))
      : cur.countryCodes
  let moved = 0
  let restored = 0
  db.transaction(() => {
    // The traveller rewrote the notes: the app's other-language copy no longer matches.
    if (patch.notes !== undefined && patch.notes !== cur.notes) db.prepare("UPDATE trips SET notes_alt = '' WHERE id = ?").run(id)
    db.prepare(
      `UPDATE trips SET name = ?, destination_name = ?, country_code = ?, other_countries = ?, city_name = ?, lat = ?, lng = ?, start_date = ?, end_date = ?,
         travellers = ?, budget_minor = ?, currency = ?, notes = ?, status = ?, updated_at = ? WHERE id = ?`,
    ).run(
      next.name,
      next.destinationName,
      codes[0] ?? null,
      codes.slice(1).join(','),
      next.cityName ?? null,
      next.latlng?.[0] ?? null,
      next.latlng?.[1] ?? null,
      next.startDate,
      next.endDate,
      next.travellers,
      patch.budget !== undefined ? toMinor(patch.budget) : toMinor(cur.budget),
      next.currency,
      next.notes ?? '',
      next.status ?? 'planning',
      now(),
      id,
    )
    if (patch.startDate !== undefined || patch.endDate !== undefined) {
      const dates = datesBetween(next.startDate, next.endDate)
      const days = db.prepare('SELECT id, day_index FROM trip_days WHERE trip_id = ? ORDER BY day_index').all(id) as Array<{ id: string; day_index: number }>
      const update = db.prepare('UPDATE trip_days SET date = ?, day_index = ? WHERE id = ?')
      // Shift existing indices out of the way first to satisfy UNIQUE(trip_id, day_index).
      db.prepare('UPDATE trip_days SET day_index = day_index + 100000 WHERE trip_id = ?').run(id)
      dates.forEach((date, i) => {
        if (days[i]) update.run(date, i, days[i].id)
        else db.prepare('INSERT INTO trip_days (id, trip_id, day_index, date, notes) VALUES (?, ?, ?, ?, ?)').run(randomUUID(), id, i, date, '')
      })
      const removed = days.slice(dates.length)
      if (removed.length) {
        // Parked on the new last day, after its own plans and without a time (keeping 09:00 from another day
        // would only make clashes); each remembers its day and time to go back if the trip grows again.
        const lastDayId = days[dates.length - 1]?.id ?? (db.prepare('SELECT id FROM trip_days WHERE trip_id = ? AND day_index = ?').get(id, dates.length - 1) as { id: string }).id
        let pos = (db.prepare('SELECT COALESCE(MAX(position), -1) AS p FROM activities WHERE trip_day_id = ?').get(lastDayId) as { p: number }).p
        for (const d of removed) {
          const acts = db.prepare('SELECT id FROM activities WHERE trip_day_id = ? ORDER BY position').all(d.id) as Array<{ id: string }>
          for (const a of acts) {
            db.prepare(
              'UPDATE activities SET trip_day_id = ?, position = ?, moved_from = COALESCE(moved_from, ?), moved_time = CASE WHEN moved_from IS NULL THEN start_time ELSE moved_time END, start_time = NULL, updated_at = ? WHERE id = ?',
            ).run(lastDayId, ++pos, d.day_index, now(), a.id)
            moved++
          }
          db.prepare('DELETE FROM trip_days WHERE id = ?').run(d.id)
        }
      }
      // Longer again: parked activities whose day is back return to it, with their time.
      const parked = db
        .prepare('SELECT a.id, a.moved_from, a.moved_time FROM activities a JOIN trip_days d ON d.id = a.trip_day_id WHERE d.trip_id = ? AND a.moved_from IS NOT NULL ORDER BY a.position')
        .all(id) as Array<{ id: string; moved_from: number; moved_time: string | null }>
      const dayIds = db.prepare('SELECT id, day_index FROM trip_days WHERE trip_id = ?').all(id) as Array<{ id: string; day_index: number }>
      for (const p of parked) {
        const home = dayIds.find((d) => d.day_index === p.moved_from)
        if (!home) continue
        const at = (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM activities WHERE trip_day_id = ?').get(home.id) as { p: number }).p
        db.prepare('UPDATE activities SET trip_day_id = ?, position = ?, start_time = ?, moved_from = NULL, moved_time = NULL, updated_at = ? WHERE id = ?').run(home.id, at, p.moved_time, now(), p.id)
        restored++
      }
      for (const d of dayIds) sortDayByTime(db, d.id)
    }
  })()
  return { trip: getTripDetail(db, id), movedActivities: moved, restoredActivities: restored }
}

export function deleteTrip(db: DB, id: string) {
  getTrip(db, id)
  db.prepare('DELETE FROM trips WHERE id = ?').run(id)
}

/** The app's trip notes in the other language (set by the planner when it makes the trip). */
export function setTripNotesAlt(db: DB, tripId: string, alt: AltText | null) {
  db.prepare('UPDATE trips SET notes_alt = ? WHERE id = ?').run(alt ? JSON.stringify(alt) : '', tripId)
}

export function updateDayNotes(db: DB, tripId: string, dayId: string, notes: string, alt: AltText | null = null) {
  // Notes the traveller writes have no app translation: the other-language copy goes.
  const r = db.prepare('UPDATE trip_days SET notes = ?, notes_alt = ? WHERE id = ? AND trip_id = ?').run(notes, alt ? JSON.stringify(alt) : '', dayId, tripId)
  if (r.changes === 0) throw new AppError(404, 'day_not_found', 'Day not found')
  touchTrip(db, tripId)
}

function touchTrip(db: DB, tripId: string) {
  db.prepare('UPDATE trips SET updated_at = ? WHERE id = ?').run(now(), tripId)
}

function dayOf(db: DB, dayId: string): { id: string; trip_id: string } {
  const d = db.prepare('SELECT id, trip_id FROM trip_days WHERE id = ?').get(dayId) as { id: string; trip_id: string } | undefined
  if (!d) throw new AppError(404, 'day_not_found', 'Day not found')
  return d
}

export type ActivityInput = {
  startTime?: string | null
  title: string
  placeId?: string | null
  placeName?: string | null
  address?: string | null
  description?: string
  imageUrl?: string | null
  imageAttribution?: string | null
  latlng?: [number, number] | null
  durationMin?: number | null
  durationProvenance?: Provenance
  transportMode?: TransportMode | null
  cost?: number | null
  costCurrency?: string | null
  costProvenance?: Provenance
  notes?: string
  info?: string
  nights?: number | null
  /** The app's text in the other language (planner only). */
  alt?: AltText | null
  sourceProvider?: string | null
  sourceUrl?: string | null
  externalId?: string | null
}

function getActivityRow(db: DB, id: string): ActivityRow {
  const r = db.prepare('SELECT * FROM activities WHERE id = ?').get(id) as ActivityRow | undefined
  if (!r) throw new AppError(404, 'activity_not_found', 'Activity not found')
  return r
}

export function createActivity(db: DB, tripId: string, dayId: string, input: ActivityInput): Activity {
  const day = dayOf(db, dayId)
  if (day.trip_id !== tripId) throw new AppError(400, 'day_not_in_trip', 'That day belongs to another trip')
  const id = randomUUID()
  const t = now()
  const pos = (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM activities WHERE trip_day_id = ?').get(dayId) as { p: number }).p
  db.prepare(
    `INSERT INTO activities (id, trip_day_id, position, start_time, title, place_id, place_name, address, description, image_url, image_attribution,
       lat, lng, duration_min, duration_provenance, transport_mode, cost_minor, cost_currency, cost_provenance, notes, source_provider, source_url,
       external_id, fetched_at, created_at, updated_at, info, nights, alt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    dayId,
    pos,
    input.startTime ?? null,
    input.title,
    input.placeId ?? null,
    input.placeName ?? null,
    input.address ?? null,
    input.description ?? '',
    input.imageUrl ?? null,
    input.imageAttribution ?? null,
    input.latlng?.[0] ?? null,
    input.latlng?.[1] ?? null,
    input.durationMin ?? null,
    input.durationProvenance ?? 'user',
    input.transportMode ?? null,
    toMinor(input.cost),
    input.costCurrency ?? null,
    input.costProvenance ?? 'user',
    input.notes ?? '',
    input.sourceProvider ?? null,
    input.sourceUrl ?? null,
    input.externalId ?? null,
    input.sourceProvider ? t : null,
    t,
    t,
    input.info ?? '',
    input.nights ?? null,
    input.alt ? JSON.stringify(input.alt) : '',
  )
  // A new activity with a time goes where its time puts it (not at the end of the day).
  if (input.startTime) sortDayByTime(db, dayId)
  touchTrip(db, tripId)
  return activityFromRow(getActivityRow(db, id))
}

const columnFor: Record<keyof ActivityInput, string> = {
  startTime: 'start_time',
  title: 'title',
  placeId: 'place_id',
  placeName: 'place_name',
  address: 'address',
  description: 'description',
  imageUrl: 'image_url',
  imageAttribution: 'image_attribution',
  latlng: 'latlng',
  durationMin: 'duration_min',
  durationProvenance: 'duration_provenance',
  transportMode: 'transport_mode',
  cost: 'cost_minor',
  costCurrency: 'cost_currency',
  costProvenance: 'cost_provenance',
  notes: 'notes',
  info: 'info',
  nights: 'nights',
  alt: 'alt',
  sourceProvider: 'source_provider',
  sourceUrl: 'source_url',
  externalId: 'external_id',
}

export function updateActivity(db: DB, tripId: string, id: string, patch: Partial<ActivityInput>): Activity {
  const row = getActivityRow(db, id)
  if (dayOf(db, row.trip_day_id).trip_id !== tripId) throw new AppError(404, 'activity_not_found', 'Activity not found')
  const sets: string[] = []
  const values: unknown[] = []
  for (const [k, v] of Object.entries(patch) as Array<[keyof ActivityInput, unknown]>) {
    if (v === undefined) continue
    if (k === 'latlng') {
      const ll = v as [number, number] | null
      sets.push('lat = ?', 'lng = ?')
      values.push(ll?.[0] ?? null, ll?.[1] ?? null)
    } else if (k === 'cost') {
      sets.push('cost_minor = ?')
      values.push(toMinor(v as number | null))
    } else if (k === 'alt') {
      continue
    } else {
      sets.push(`${columnFor[k]} = ?`)
      values.push(v)
    }
  }
  // The traveller changed the wording: the app's other-language copy no longer matches.
  if (patch.title !== undefined || patch.info !== undefined) sets.push("alt = ''")
  // Given a new time, a parked activity belongs where it is now.
  if (patch.startTime !== undefined) sets.push('moved_from = NULL', 'moved_time = NULL')
  if (sets.length) {
    sets.push('updated_at = ?')
    values.push(now(), id)
    db.prepare(`UPDATE activities SET ${sets.join(', ')} WHERE id = ?`).run(...values)
    // A changed time moves the activity to its place in the day.
    if (patch.startTime !== undefined) sortDayByTime(db, row.trip_day_id)
    touchTrip(db, tripId)
  }
  return activityFromRow(getActivityRow(db, id))
}

/**
 * Put a day's activities in time order. Each timed activity carries the untimed ones listed right after
 * it (a note, a stay without a time); untimed ones before the first timed one stay first. Equal times
 * keep their order.
 */
export function sortDayByTime(db: DB, dayId: string): void {
  const rows = db.prepare('SELECT id, start_time FROM activities WHERE trip_day_id = ? ORDER BY position').all(dayId) as Array<{ id: string; start_time: string | null }>
  const lead: string[] = []
  const chunks: Array<{ time: string; ids: string[] }> = []
  for (const r of rows) {
    if (r.start_time && /^\d{2}:\d{2}$/.test(r.start_time)) chunks.push({ time: r.start_time, ids: [r.id] })
    else if (chunks.length) chunks[chunks.length - 1]!.ids.push(r.id)
    else lead.push(r.id)
  }
  const sorted = [...chunks].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
  if (sorted.every((c, i) => c === chunks[i])) return
  const order = [...lead, ...sorted.flatMap((c) => c.ids)]
  const set = db.prepare('UPDATE activities SET position = ? WHERE id = ?')
  order.forEach((id, i) => set.run(i, id))
}

/** Move an activity to a day (same or another) at a position; positions are renumbered 0..n-1. */
export function moveActivity(db: DB, tripId: string, id: string, toDayId: string, toIndex: number): void {
  const row = getActivityRow(db, id)
  const from = dayOf(db, row.trip_day_id)
  const to = dayOf(db, toDayId)
  if (from.trip_id !== tripId || to.trip_id !== tripId) throw new AppError(400, 'day_not_in_trip', 'Activities can only move within the same trip')
  db.transaction(() => {
    const target = (db.prepare('SELECT id FROM activities WHERE trip_day_id = ? AND id != ? ORDER BY position').all(toDayId, id) as Array<{ id: string }>).map(
      (r) => r.id,
    )
    const idx = Math.max(0, Math.min(toIndex, target.length))
    target.splice(idx, 0, id)
    const set = db.prepare('UPDATE activities SET trip_day_id = ?, position = ?, updated_at = ? WHERE id = ?')
    const t = now()
    target.forEach((aid, i) => set.run(toDayId, i, t, aid))
    // Placed by hand: no longer waiting to go back to its old day.
    db.prepare('UPDATE activities SET moved_from = NULL, moved_time = NULL WHERE id = ?').run(id)
    if (from.id !== toDayId) {
      const rest = db.prepare('SELECT id FROM activities WHERE trip_day_id = ? ORDER BY position').all(from.id) as Array<{ id: string }>
      rest.forEach((r, i) => db.prepare('UPDATE activities SET position = ? WHERE id = ?').run(i, r.id))
      // Moved to another day ("移到"): it goes where its time puts it there. Moves within a day are the
      // traveller's own order (the day then offers to sort or retime).
      sortDayByTime(db, toDayId)
    }
    touchTrip(db, tripId)
  })()
}

export function deleteActivity(db: DB, tripId: string, id: string) {
  const row = getActivityRow(db, id)
  if (dayOf(db, row.trip_day_id).trip_id !== tripId) throw new AppError(404, 'activity_not_found', 'Activity not found')
  db.transaction(() => {
    db.prepare('DELETE FROM activities WHERE id = ?').run(id)
    const rest = db.prepare('SELECT id FROM activities WHERE trip_day_id = ? ORDER BY position').all(row.trip_day_id) as Array<{ id: string }>
    rest.forEach((r, i) => db.prepare('UPDATE activities SET position = ? WHERE id = ?').run(i, r.id))
    touchTrip(db, tripId)
  })()
}
