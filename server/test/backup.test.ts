import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { testDb } from './helpers.ts'
import { createActivity, createTrip, getTripDetail, listTrips } from '../src/repos/trips.ts'
import { exportBackup, parseBackup, previewBackup, restoreBackup } from '../src/services/backup.ts'

const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-up-'))
const trip = { name: 'Tokyo', destinationName: 'Tokyo', countryCode: 'JP', startDate: '2027-03-20', endDate: '2027-03-22', travellers: 5, budget: 8000, currency: 'MYR' }

test('export → restore (replace) round-trips everything exactly', () => {
  const a = testDb()
  const t = createTrip(a, { ...trip, notes: '护照' })
  createActivity(a, t.id, t.days[1].id, { title: '浅草寺', startTime: '09:00', cost: 12.5, latlng: [35.7, 139.79] })
  const backup = JSON.parse(JSON.stringify(exportBackup(a, uploads)))

  const b = testDb()
  createTrip(b, { ...trip, name: 'Will be replaced' })
  const parsed = parseBackup(b, backup)
  const preview = previewBackup(b, parsed)
  assert.equal(preview.counts.trips, 1)
  assert.equal(preview.counts.activities, 1)
  assert.equal(preview.existing.trips, 1)
  const res = restoreBackup(b, parsed, 'replace', uploads)
  assert.equal(res.inserted.trip_days, 3)
  assert.deepEqual(getTripDetail(b, t.id), getTripDetail(a, t.id))
  assert.equal(listTrips(b).length, 1)
})

test('merge keeps existing rows and adds new ones', () => {
  const a = testDb()
  const t1 = createTrip(a, trip)
  const backup = parseBackup(a, JSON.parse(JSON.stringify(exportBackup(a, uploads))))
  const b = testDb()
  const t2 = createTrip(b, { ...trip, name: 'Mine' })
  restoreBackup(b, backup, 'merge', uploads)
  assert.deepEqual(listTrips(b).map((x) => x.id).sort(), [t1.id, t2.id].sort())
  // merging the same backup again adds nothing
  const again = restoreBackup(b, backup, 'merge', uploads)
  assert.equal(again.inserted.trips, 0)
  assert.equal(again.skipped.trips, 1)
})

test('invalid files are rejected without touching data', () => {
  const db = testDb()
  createTrip(db, trip)
  assert.throws(() => parseBackup(db, { hello: 1 }), /not a Travel Atlas backup/)
  assert.throws(() => parseBackup(db, { format: 'travel-atlas-backup', version: 99, schemaVersion: 1, tables: {} }), /newer version/)
  assert.throws(() => parseBackup(db, { format: 'travel-atlas-backup', version: 1, schemaVersion: 999, tables: {} }), /newer database schema/)
  assert.throws(() => parseBackup(db, { format: 'travel-atlas-backup', version: 1, schemaVersion: 2, tables: { trips: 'x' } }), /not a list/)
  // an activity pointing at a missing day: whole restore is rolled back
  const bad = parseBackup(db, {
    format: 'travel-atlas-backup', version: 1, schemaVersion: 2, exportedAt: '', app: '', files: {},
    tables: { activities: [{ id: 'a1', trip_day_id: 'missing', position: 0, title: 'x', created_at: '', updated_at: '' }] },
  })
  assert.throws(() => restoreBackup(db, bad, 'replace', uploads), /missing records/)
  assert.equal(listTrips(db).length, 1, 'replace was rolled back')
})

test('restoring into another installation gives ownerless rows to the administrator', async () => {
  const { createUser, claimOwnerless } = await import('../src/services/auth.ts')
  const { createMemory, listMemories } = await import('../src/repos/memories.ts')
  const a = testDb()
  const ann = await createUser(a, { email: 'ann@x.io', name: 'Ann', password: 'password1' })
  const t = createTrip(a, trip, ann.id)
  createMemory(a, { tripId: t.id, title: 'Sakura' }, ann.id)
  const backup = JSON.parse(JSON.stringify(exportBackup(a, uploads)))

  const b = testDb()
  const admin = await createUser(b, { email: 'admin@y.io', name: 'Admin', password: 'password1' })
  const res = restoreBackup(b, parseBackup(b, backup), 'merge', uploads)
  assert.equal(res.inserted.memories, 1, 'unknown owner does not break the restore')
  claimOwnerless(b, admin.id)
  assert.equal(listTrips(b, admin.id).length, 1)
  assert.equal(listTrips(b, admin.id)[0].role, 'owner')
  assert.equal(listMemories(b, null, admin.id).length, 1)
})
