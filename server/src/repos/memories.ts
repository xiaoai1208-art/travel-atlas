import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { DB } from '../db/index.js'
import { AppError } from '../lib/errors.js'
import { inspectImage } from '../services/imageInfo.js'
import { getTrip } from './trips.js'

/** Travel memories (journal entries with an optional rating) and the user's own photos. */

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024
export const MAX_PHOTOS_PER_MEMORY = 30

export type Photo = {
  id: string
  tripId: string | null
  memoryId: string | null
  url: string
  fileName: string
  mime: string
  bytes: number
  width: number | null
  height: number | null
  caption: string
  takenAt: string | null
  createdAt: string
}

export type Memory = {
  id: string
  tripId: string | null
  title: string
  date: string | null
  body: string
  rating: number | null
  photos: Photo[]
  createdAt: string
  updatedAt: string
}

type MemoryRow = { id: string; trip_id: string | null; title: string; date: string | null; body: string; rating: number | null; created_at: string; updated_at: string }
type PhotoRow = {
  id: string
  trip_id: string | null
  memory_id: string | null
  file_name: string
  mime: string
  bytes: number
  width: number | null
  height: number | null
  caption: string
  taken_at: string | null
  created_at: string
}

const photoFrom = (r: PhotoRow): Photo => ({
  id: r.id,
  tripId: r.trip_id,
  memoryId: r.memory_id,
  url: `/uploads/${encodeURIComponent(r.file_name)}`,
  fileName: r.file_name,
  mime: r.mime,
  bytes: r.bytes,
  width: r.width,
  height: r.height,
  caption: r.caption,
  takenAt: r.taken_at,
  createdAt: r.created_at,
})

function photosFor(db: DB, memoryIds: string[]): Map<string, Photo[]> {
  const out = new Map<string, Photo[]>()
  if (memoryIds.length === 0) return out
  const rows = db
    .prepare(`SELECT * FROM photos WHERE memory_id IN (${memoryIds.map(() => '?').join(',')}) ORDER BY COALESCE(taken_at, created_at), created_at`)
    .all(...memoryIds) as PhotoRow[]
  for (const r of rows) {
    const list = out.get(r.memory_id!) ?? []
    list.push(photoFrom({ ...r }))
    out.set(r.memory_id!, list)
  }
  return out
}

function withPhotos(db: DB, rows: MemoryRow[]): Memory[] {
  const photos = photosFor(
    db,
    rows.map((r) => r.id),
  )
  return rows.map((r) => ({
    id: r.id,
    tripId: r.trip_id,
    title: r.title,
    date: r.date,
    body: r.body,
    rating: r.rating,
    photos: photos.get(r.id) ?? [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }))
}

/** Memories, newest first; with a userId only that person's own (memories are personal). */
export function listMemories(db: DB, tripId?: string | null, userId?: string): Memory[] {
  if (tripId) getTrip(db, tripId)
  const where = [tripId ? 'trip_id = ?' : null, userId ? 'user_id = ?' : null].filter(Boolean)
  const args = [tripId, userId].filter((v): v is string => Boolean(v))
  const rows = db
    .prepare(`SELECT * FROM memories ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY COALESCE(date, '0000') DESC, created_at DESC`)
    .all(...args) as MemoryRow[]
  return withPhotos(
    db,
    rows.map((r) => ({ ...r })),
  )
}

export function getMemory(db: DB, id: string): Memory {
  const r = db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as MemoryRow | undefined
  if (!r) throw new AppError(404, 'memory_not_found', 'Memory not found')
  return withPhotos(db, [{ ...r }])[0]
}

export type MemoryInput = { tripId: string | null; title: string; date?: string | null; body?: string; rating?: number | null }

/** Someone else's memory (or photo) is "not found". */
export function requireMemoryOwner(db: DB, id: string, userId: string) {
  const r = db.prepare('SELECT user_id FROM memories WHERE id = ?').get(id) as { user_id: string | null } | undefined
  if (!r || r.user_id !== userId) throw new AppError(404, 'memory_not_found', 'Memory not found')
}

export function photoOwner(db: DB, photoId: string): string | null {
  const r = db.prepare('SELECT m.user_id FROM photos p JOIN memories m ON m.id = p.memory_id WHERE p.id = ?').get(photoId) as { user_id: string | null } | undefined
  return r?.user_id ?? null
}

export function photoFileOwner(db: DB, fileName: string): string | null {
  const r = db.prepare('SELECT m.user_id FROM photos p JOIN memories m ON m.id = p.memory_id WHERE p.file_name = ?').get(fileName) as { user_id: string | null } | undefined
  return r?.user_id ?? null
}

export function createMemory(db: DB, input: MemoryInput, userId?: string): Memory {
  if (input.tripId) getTrip(db, input.tripId)
  const id = randomUUID()
  const t = new Date().toISOString()
  db.prepare('INSERT INTO memories (id, trip_id, title, date, body, rating, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    id,
    input.tripId,
    input.title.trim(),
    input.date ?? null,
    input.body ?? '',
    input.rating ?? null,
    t,
    t,
    userId ?? null,
  )
  return getMemory(db, id)
}

export function updateMemory(db: DB, id: string, patch: Partial<MemoryInput>): Memory {
  const cur = getMemory(db, id)
  if (patch.tripId) getTrip(db, patch.tripId)
  const next = { ...cur, ...patch }
  db.transaction(() => {
    db.prepare('UPDATE memories SET trip_id = ?, title = ?, date = ?, body = ?, rating = ?, updated_at = ? WHERE id = ?').run(
      next.tripId,
      next.title.trim(),
      next.date ?? null,
      next.body ?? '',
      next.rating ?? null,
      new Date().toISOString(),
      id,
    )
    // Photos follow their memory to another trip.
    if (patch.tripId !== undefined) db.prepare('UPDATE photos SET trip_id = ? WHERE memory_id = ?').run(next.tripId, id)
  })()
  return getMemory(db, id)
}

export function removeFile(uploadDir: string, fileName: string) {
  try {
    fs.unlinkSync(path.join(uploadDir, path.basename(fileName)))
  } catch {
    // already gone
  }
}

export function deleteMemory(db: DB, uploadDir: string, id: string) {
  const m = getMemory(db, id)
  db.prepare('DELETE FROM memories WHERE id = ?').run(id) // photos rows cascade
  for (const p of m.photos) removeFile(uploadDir, p.fileName)
}

export type UploadedFile = { name: string; data: Buffer }

/** Validate and store uploaded photos for a memory. All files are checked before any is written. */
export function addPhotos(db: DB, uploadDir: string, memoryId: string, files: UploadedFile[]): Photo[] {
  const m = getMemory(db, memoryId)
  if (m.photos.length + files.length > MAX_PHOTOS_PER_MEMORY)
    throw new AppError(400, 'too_many_photos', `A memory can hold up to ${MAX_PHOTOS_PER_MEMORY} photos.`)
  const checked = files.map((f) => {
    if (f.data.length > MAX_PHOTO_BYTES) throw new AppError(413, 'photo_too_large', `“${f.name}” is larger than 15 MB.`)
    const info = inspectImage(f.data)
    if (!info) throw new AppError(415, 'not_an_image', `“${f.name}” is not a JPEG, PNG, GIF or WebP image.`)
    return { f, info }
  })
  fs.mkdirSync(uploadDir, { recursive: true })
  const written: string[] = []
  const t = new Date().toISOString()
  try {
    db.transaction(() => {
      for (const { f, info } of checked) {
        const id = randomUUID()
        const fileName = `${id}.${info.ext}`
        fs.writeFileSync(path.join(uploadDir, fileName), f.data)
        written.push(fileName)
        db.prepare(
          'INSERT INTO photos (id, trip_id, memory_id, file_name, mime, bytes, width, height, caption, taken_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ).run(id, m.tripId, m.id, fileName, info.mime, f.data.length, info.width, info.height, '', info.takenAt, t)
      }
    })()
  } catch (e) {
    for (const w of written) removeFile(uploadDir, w)
    throw e
  }
  return getMemory(db, memoryId).photos
}

export function getPhotoByFile(db: DB, fileName: string): Photo | null {
  const r = db.prepare('SELECT * FROM photos WHERE file_name = ?').get(fileName) as PhotoRow | undefined
  return r ? photoFrom({ ...r }) : null
}

export function updatePhoto(db: DB, id: string, caption: string): Photo {
  const r = db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow | undefined
  if (!r) throw new AppError(404, 'photo_not_found', 'Photo not found')
  db.prepare('UPDATE photos SET caption = ? WHERE id = ?').run(caption.trim(), id)
  return photoFrom({ ...r, caption: caption.trim() })
}

export function deletePhoto(db: DB, uploadDir: string, id: string) {
  const r = db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow | undefined
  if (!r) throw new AppError(404, 'photo_not_found', 'Photo not found')
  db.prepare('DELETE FROM photos WHERE id = ?').run(id)
  removeFile(uploadDir, r.file_name)
}
