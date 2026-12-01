import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { testDb } from './helpers.ts'
import { createTrip, deleteTrip } from '../src/repos/trips.ts'
import { addPhotos, createMemory, deleteMemory, deletePhoto, getMemory, listMemories, updateMemory } from '../src/repos/memories.ts'
import { inspectImage } from '../src/services/imageInfo.ts'
import { buildArchive, setManualCountries } from '../src/services/archive.ts'
import { createExpense } from '../src/repos/expenses.ts'

/** 1×1 PNG */
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

/** Minimal JPEG: APP1 EXIF (IFD0 → ExifIFD → DateTimeOriginal) + SOF0 640×480. */
function jpegWithDate(dt: string) {
  const t = Buffer.alloc(80)
  t.write('II', 0, 'latin1')
  t.writeUInt16LE(42, 2)
  t.writeUInt32LE(8, 4) // IFD0 at 8
  t.writeUInt16LE(1, 8) // 1 entry
  t.writeUInt16LE(0x8769, 10) // ExifIFD pointer
  t.writeUInt16LE(4, 12)
  t.writeUInt32LE(1, 14)
  t.writeUInt32LE(26, 18) // ExifIFD at 26
  t.writeUInt32LE(0, 22)
  t.writeUInt16LE(1, 26) // 1 entry
  t.writeUInt16LE(0x9003, 28)
  t.writeUInt16LE(2, 30)
  t.writeUInt32LE(20, 32)
  t.writeUInt32LE(44, 36) // string at 44
  t.write(`${dt}\0`, 44, 'latin1')
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t])
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.from([(exif.length + 2) >> 8, (exif.length + 2) & 0xff]), exif])
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, sof, Buffer.from([0xff, 0xd9])])
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ta-up-'))

test('image inspection: real formats only, size and EXIF date', () => {
  assert.deepEqual(inspectImage(png), { mime: 'image/png', ext: 'png', width: 1, height: 1, takenAt: null })
  const j = inspectImage(jpegWithDate('2025:04:03 14:22:05'))!
  assert.equal(j.mime, 'image/jpeg')
  assert.equal(j.width, 640)
  assert.equal(j.height, 480)
  assert.equal(j.takenAt, '2025-04-03T14:22:05')
  assert.equal(inspectImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null)
  assert.equal(inspectImage(Buffer.from('%PDF-1.7 ......')), null)
})

test('memories with photos: create, list, edit, move trip, delete files', () => {
  const db = testDb()
  const dir = tmp()
  const t1 = createTrip(db, { name: 'A', destinationName: 'A', startDate: '2025-04-01', endDate: '2025-04-05', travellers: 2, currency: 'MYR' })
  const t2 = createTrip(db, { name: 'B', destinationName: 'B', startDate: '2025-06-01', endDate: '2025-06-02', travellers: 2, currency: 'MYR' })
  const m = createMemory(db, { tripId: t1.id, title: '第一天', date: '2025-04-01', body: '很好玩', rating: 5 })
  const photos = addPhotos(db, dir, m.id, [
    { name: 'a.png', data: png },
    { name: 'b.jpg', data: jpegWithDate('2025:04:01 09:00:00') },
  ])
  assert.equal(photos.length, 2)
  assert.ok(photos.every((p) => fs.existsSync(path.join(dir, p.fileName))))
  assert.ok(photos.some((p) => p.takenAt === '2025-04-01T09:00:00'))
  assert.equal(listMemories(db, t1.id)[0].photos.length, 2)

  const moved = updateMemory(db, m.id, { tripId: t2.id, rating: 4 })
  assert.equal(moved.rating, 4)
  assert.ok(moved.photos.every((p) => p.tripId === t2.id))

  deletePhoto(db, dir, photos[0].id)
  assert.ok(!fs.existsSync(path.join(dir, photos[0].fileName)))
  assert.equal(getMemory(db, m.id).photos.length, 1)

  // Deleting a trip keeps its memories (they become unassigned).
  deleteTrip(db, t2.id)
  assert.equal(getMemory(db, m.id).tripId, null)

  deleteMemory(db, dir, m.id)
  assert.equal(fs.readdirSync(dir).length, 0)
})

test('uploads that are not images are rejected and nothing is written', () => {
  const db = testDb()
  const dir = tmp()
  const m = createMemory(db, { tripId: null, title: 'x' })
  assert.throws(() => addPhotos(db, dir, m.id, [{ name: 'ok.png', data: png }, { name: 'evil.svg', data: Buffer.from('<svg/>' + ' '.repeat(20)) }]), /not a JPEG, PNG, GIF or WebP/)
  assert.equal(fs.readdirSync(dir).length, 0)
  assert.equal(getMemory(db, m.id).photos.length, 0)
})

test('archive: finished trips, countries from trips and by hand, totals', () => {
  const db = testDb()
  const dir = tmp()
  const jp = createTrip(db, { name: '日本', destinationName: '东京', countryCode: 'JP', startDate: '2025-04-01', endDate: '2025-04-05', travellers: 2, currency: 'MYR' })
  createTrip(db, { name: '韩国', destinationName: '首尔', countryCode: 'KR', startDate: '2027-01-01', endDate: '2027-01-03', travellers: 2, currency: 'MYR' })
  createExpense(db, jp.id, { title: '机票', category: 'flights', actual: 1200, currency: 'MYR' }, null)
  const m = createMemory(db, { tripId: jp.id, title: '樱花', rating: 5 })
  addPhotos(db, dir, m.id, [{ name: 'a.png', data: png }])
  setManualCountries(db, ['th', 'JP'])
  assert.throws(() => setManualCountries(db, ['ZZ']), /Unknown country/)
  const a = buildArchive(db, '2026-12-01')
  assert.equal(a.stats.tripsFinished, 1)
  assert.equal(a.stats.tripsUpcoming, 1)
  assert.equal(a.stats.daysTravelled, 5)
  assert.equal(a.stats.countries, 2) // JP (trip + manual) and TH (manual); KR is upcoming
  assert.equal(a.stats.photos, 1)
  const jpRow = a.countries.find((c) => c.code === 'JP')!
  assert.equal(jpRow.trips, 1)
  assert.equal(jpRow.manual, true)
  const trip = a.trips.find((t) => t.id === jp.id)!
  assert.equal(trip.spent, 1200)
  assert.equal(trip.memories, 1)
  assert.match(trip.cover ?? '', /^\/uploads\//)
})
