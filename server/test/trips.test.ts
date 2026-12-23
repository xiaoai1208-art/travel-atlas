import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDb } from './helpers.ts'
import {
  createActivity, createTrip, datesBetween, deleteActivity, deleteTrip, getTripDetail, listTrips, moveActivity, updateActivity, updateTrip,
} from '../src/repos/trips.ts'

const base = { name: '东京十日游', destinationName: '日本东京', countryCode: 'JP', startDate: '2026-11-19', endDate: '2026-11-29', travellers: 2, budget: 5000, currency: 'MYR' }

test('dates between is inclusive and crosses months', () => {
  assert.deepEqual(datesBetween('2026-02-27', '2026-03-02'), ['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02'])
})

test('create trip makes one day per date; money round-trips', () => {
  const db = testDb()
  const t = createTrip(db, base)
  assert.equal(t.days.length, 11)
  assert.equal(t.days[0].date, '2026-11-19')
  assert.equal(t.days[10].date, '2026-11-29')
  assert.equal(t.budget, 5000)
  assert.equal(listTrips(db)[0].dayCount, 11)
})

test('invalid dates are rejected', () => {
  const db = testDb()
  assert.throws(() => createTrip(db, { ...base, endDate: '2026-11-01' }), /return date/)
  assert.throws(() => createTrip(db, { ...base, endDate: '2027-06-01' }), /at most/)
})

test('activities: add, edit, reorder, move between days, delete keep positions tidy', () => {
  const db = testDb()
  const t = createTrip(db, base)
  const [d1, d2] = t.days
  const a = createActivity(db, t.id, d1.id, { title: 'Senso-ji', startTime: '09:00', cost: 12.5, costCurrency: 'JPY' })
  const b = createActivity(db, t.id, d1.id, { title: 'Ueno Park' })
  const c = createActivity(db, t.id, d1.id, { title: 'Akihabara' })
  assert.deepEqual([a.position, b.position, c.position], [0, 1, 2])
  assert.equal(a.cost, 12.5)

  const edited = updateActivity(db, t.id, a.id, { title: '浅草寺', latlng: [35.7148, 139.7967], cost: null })
  assert.equal(edited.title, '浅草寺')
  assert.deepEqual(edited.latlng, [35.7148, 139.7967])
  assert.equal(edited.cost, null)

  moveActivity(db, t.id, c.id, d1.id, 0) // reorder within day
  let detail = getTripDetail(db, t.id)
  assert.deepEqual(detail.days[0].activities.map((x) => x.title), ['Akihabara', '浅草寺', 'Ueno Park'])

  moveActivity(db, t.id, b.id, d2.id, 0) // move to day 2
  detail = getTripDetail(db, t.id)
  assert.deepEqual(detail.days[0].activities.map((x) => [x.title, x.position]), [['Akihabara', 0], ['浅草寺', 1]])
  assert.deepEqual(detail.days[1].activities.map((x) => x.title), ['Ueno Park'])

  deleteActivity(db, t.id, c.id)
  detail = getTripDetail(db, t.id)
  assert.deepEqual(detail.days[0].activities.map((x) => [x.title, x.position]), [['浅草寺', 0]])
})

test('activities cannot be moved into another trip', () => {
  const db = testDb()
  const t1 = createTrip(db, base)
  const t2 = createTrip(db, { ...base, name: 'Other' })
  const a = createActivity(db, t1.id, t1.days[0].id, { title: 'x' })
  assert.throws(() => moveActivity(db, t1.id, a.id, t2.days[0].id, 0), /same trip/)
  assert.throws(() => createActivity(db, t1.id, t2.days[0].id, { title: 'y' }), /another trip/)
})

test('shortening a trip moves activities from removed days to the new last day', () => {
  const db = testDb()
  const t = createTrip(db, base)
  createActivity(db, t.id, t.days[9].id, { title: 'Day 10 thing' })
  createActivity(db, t.id, t.days[2].id, { title: 'Day 3 thing' })
  const { trip, movedActivities } = updateTrip(db, t.id, { endDate: '2026-11-21' })
  assert.equal(trip.days.length, 3)
  assert.equal(movedActivities, 1)
  assert.deepEqual(trip.days[2].activities.map((a) => a.title), ['Day 3 thing', 'Day 10 thing'])
  // lengthening and shifting dates keeps day ids by position
  const { trip: longer } = updateTrip(db, t.id, { startDate: '2026-11-20', endDate: '2026-11-24' })
  assert.equal(longer.days.length, 5)
  assert.equal(longer.days[0].date, '2026-11-20')
  assert.equal(longer.days[0].id, trip.days[0].id)
})

test('deleting a trip removes its days and activities', () => {
  const db = testDb()
  const t = createTrip(db, base)
  createActivity(db, t.id, t.days[0].id, { title: 'x' })
  deleteTrip(db, t.id)
  assert.equal(listTrips(db).length, 0)
  assert.throws(() => getTripDetail(db, t.id), /not found/)
})

test('a trip can cross borders: every country is kept, main one first', async () => {
  const db = testDb()
  const t = createTrip(db, { ...base, destinationName: '东京 · 首尔', countryCodes: ['jp', 'KR', 'JP'] })
  assert.equal(t.countryCode, 'JP')
  assert.deepEqual(t.countryCodes, ['JP', 'KR'])
  // A new main country keeps the others; a new list replaces them.
  assert.deepEqual(updateTrip(db, t.id, { countryCode: 'KR' }).trip.countryCodes, ['KR'])
  assert.deepEqual(updateTrip(db, t.id, { countryCodes: ['JP', 'KR', 'TW'] }).trip.countryCodes, ['JP', 'KR', 'TW'])
  assert.deepEqual(updateTrip(db, t.id, { countryCode: 'TH' }).trip.countryCodes, ['TH', 'KR', 'TW'])
  assert.deepEqual(createTrip(db, base).countryCodes, ['JP'])

  // Both countries count as visited once the trip is over.
  const { buildArchive } = await import('../src/services/archive.ts')
  const db2 = testDb()
  createTrip(db2, { ...base, startDate: '2025-07-01', endDate: '2025-07-10', countryCodes: ['JP', 'KR'] })
  const visited = buildArchive(db2, '2026-01-01').countries.map((c) => c.code).sort()
  assert.deepEqual(visited, ['JP', 'KR'])

  // Trips saved from multi-city plans before the change get their other countries from the plan.
  const { migrations: MIGRATIONS } = await import('../src/db/migrations.ts')
  const db3 = testDb()
  const old = createTrip(db3, base)
  const seg = (cc: string) => ({ destination: { countryCode: cc } })
  db3.prepare("INSERT INTO planner_plans (id, engine, input, candidates, plan, trip_id, created_at, updated_at) VALUES ('p', 'rules', ?, '[]', '{}', ?, 'x', 'x')").run(
    JSON.stringify({ segments: [seg('JP'), seg('JP'), seg('KR')] }),
    old.id,
  )
  const backfill = MIGRATIONS.find((m) => m.version === 9)!.sql.split('\n').filter((l) => !l.startsWith('ALTER')).join('\n')
  db3.exec(backfill)
  assert.deepEqual(getTripDetail(db3, old.id).countryCodes, ['JP', 'KR'])
})

test('a day stays in time order: new timed activities, changed times and moves to another day (owner Vietnam test)', () => {
  const db = testDb()
  const t = createTrip(db, base)
  const [d1, d2] = t.days
  createActivity(db, t.id, d1.id, { title: '早上', startTime: '09:00' })
  createActivity(db, t.id, d1.id, { title: 'note without time' })
  createActivity(db, t.id, d1.id, { title: '晚餐', startTime: '18:30' })
  // A stay checked in at 14:00 goes before dinner, not to the end.
  const stay = createActivity(db, t.id, d1.id, { title: '住宿：Hotel', startTime: '14:00', nights: 3, info: '☎ +84 24 1234 5678' })
  const titles = () => getTripDetail(db, t.id).days[0]!.activities.map((a) => a.title)
  assert.deepEqual(titles(), ['早上', 'note without time', '住宿：Hotel', '晚餐'])
  assert.equal(stay.nights, 3)
  assert.equal(stay.info, '☎ +84 24 1234 5678')
  assert.equal(stay.notes, '')
  // A changed time moves the activity.
  const first = getTripDetail(db, t.id).days[0]!.activities[0]!
  updateActivity(db, t.id, first.id, { startTime: '20:00' })
  assert.deepEqual(titles(), ['住宿：Hotel', '晚餐', '早上', 'note without time'], 'the untimed note follows the activity it was after')
  // Moved to another day: it goes where its time puts it there.
  createActivity(db, t.id, d2.id, { title: 'A', startTime: '10:00' })
  createActivity(db, t.id, d2.id, { title: 'C', startTime: '16:00' })
  const temple = createActivity(db, t.id, d1.id, { title: 'Temple', startTime: '13:00' })
  moveActivity(db, t.id, temple.id, d2.id, 99)
  assert.deepEqual(getTripDetail(db, t.id).days[1]!.activities.map((a) => a.title), ['A', 'Temple', 'C'])
})
