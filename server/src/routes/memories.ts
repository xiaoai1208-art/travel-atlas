import fs from 'node:fs'
import path from 'node:path'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { z } from 'zod'
import type { AppContext } from '../context.js'
import { AppError } from '../lib/errors.js'
import { addPhotos, createMemory, deleteMemory, deletePhoto, getMemory, getPhotoByFile, listMemories, photoFileOwner, photoOwner, requireMemoryOwner, updateMemory, updatePhoto } from '../repos/memories.js'
import { userOf } from '../lib/session.js'
import { requireTripRole } from '../services/access.js'
import type { UploadedFile } from '../repos/memories.js'
import { isoDate } from '../lib/validators.js'
import { buildArchive, manualCountries, setManualCountries } from '../services/archive.js'

const date = isoDate
const memoryInput = z.object({
  tripId: z.string().min(1).nullable(),
  title: z.string().trim().min(1, 'Title is required').max(160),
  date: date.nullable().optional(),
  body: z.string().max(50_000).optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
})

const MAX_FILES_PER_UPLOAD = 6

async function filesFrom(c: Context, field = 'photos'): Promise<{ fields: Record<string, string>; files: UploadedFile[] }> {
  const body = await c.req.parseBody({ all: true }).catch(() => {
    throw new AppError(400, 'invalid_form', 'Expected a multipart form upload')
  })
  const fields: Record<string, string> = {}
  const files: UploadedFile[] = []
  for (const [k, v] of Object.entries(body)) {
    const list = Array.isArray(v) ? v : [v]
    for (const item of list) {
      if (typeof item === 'string') fields[k] = item
      else if (k === field && item instanceof File && item.size > 0) files.push({ name: item.name, data: Buffer.from(await item.arrayBuffer()) })
    }
  }
  if (files.length > MAX_FILES_PER_UPLOAD) throw new AppError(400, 'too_many_files', `Upload up to ${MAX_FILES_PER_UPLOAD} photos at a time.`)
  return { fields, files }
}

function parseMemoryFields(fields: Record<string, string>) {
  const r = memoryInput.safeParse({
    tripId: fields.tripId || null,
    title: fields.title ?? '',
    date: fields.date || null,
    body: fields.body ?? '',
    rating: fields.rating ? Number(fields.rating) : null,
  })
  if (!r.success) throw new AppError(400, 'validation_error', `${r.error.issues[0].path.join('.')}: ${r.error.issues[0].message}`)
  return r.data
}

export function memoryRoutes(ctx: AppContext) {
  const r = new Hono()
  const dir = ctx.env.UPLOAD_DIR

  // Memories and photos are personal. Linking one to a trip needs access to that trip.
  r.use('/memories/:id/*', async (c, next) => {
    requireMemoryOwner(ctx.db, c.req.param('id')!, userOf(c).id)
    await next()
  })
  r.use('/memories/:id', async (c, next) => {
    requireMemoryOwner(ctx.db, c.req.param('id')!, userOf(c).id)
    await next()
  })
  r.use('/photos/:id', async (c, next) => {
    if (photoOwner(ctx.db, c.req.param('id')!) !== userOf(c).id) throw new AppError(404, 'photo_not_found', 'Photo not found')
    await next()
  })

  r.get('/memories', (c) => {
    const user = userOf(c)
    const tripId = c.req.query('tripId') || null
    if (tripId) requireTripRole(ctx.db, tripId, user, 'viewer')
    return c.json({ memories: listMemories(ctx.db, tripId, user.id) })
  })
  r.get('/memories/:id', (c) => c.json(getMemory(ctx.db, c.req.param('id'))))

  /** Multipart: title, date, body, rating, tripId + up to 6 files in "photos". */
  r.post('/memories', async (c) => {
    const { fields, files } = await filesFrom(c)
    const input = parseMemoryFields(fields)
    const user = userOf(c)
    if (input.tripId) requireTripRole(ctx.db, input.tripId, user, 'viewer')
    const m = createMemory(ctx.db, input, user.id)
    if (files.length) {
      try {
        addPhotos(ctx.db, dir, m.id, files)
      } catch (e) {
        deleteMemory(ctx.db, dir, m.id) // all or nothing
        throw e
      }
    }
    return c.json(getMemory(ctx.db, m.id), 201)
  })

  r.patch('/memories/:id', async (c) => {
    const body = await c.req.json().catch(() => {
      throw new AppError(400, 'invalid_json', 'Request body must be JSON')
    })
    const p = memoryInput.partial().safeParse(body)
    if (!p.success) throw new AppError(400, 'validation_error', `${p.error.issues[0].path.join('.')}: ${p.error.issues[0].message}`)
    if (p.data.tripId) requireTripRole(ctx.db, p.data.tripId, userOf(c), 'viewer')
    return c.json(updateMemory(ctx.db, c.req.param('id'), p.data))
  })

  r.delete('/memories/:id', (c) => {
    deleteMemory(ctx.db, dir, c.req.param('id'))
    return c.body(null, 204)
  })

  r.post('/memories/:id/photos', async (c) => {
    const { files } = await filesFrom(c)
    if (!files.length) throw new AppError(400, 'no_files', 'Choose at least one photo.')
    return c.json({ photos: addPhotos(ctx.db, dir, c.req.param('id'), files) }, 201)
  })

  r.patch('/photos/:id', async (c) => {
    const p = z.object({ caption: z.string().max(500) }).safeParse(await c.req.json().catch(() => null))
    if (!p.success) throw new AppError(400, 'validation_error', 'caption (up to 500 characters) is required')
    return c.json(updatePhoto(ctx.db, c.req.param('id'), p.data.caption))
  })

  r.delete('/photos/:id', (c) => {
    deletePhoto(ctx.db, dir, c.req.param('id'))
    return c.body(null, 204)
  })

  // ----- archive -----
  r.get('/archive', (c) => {
    const user = userOf(c)
    return c.json({ ...buildArchive(ctx.db, undefined, user.id), manual: manualCountries(ctx.db, user.id) })
  })
  r.put('/archive/visited', async (c) => {
    const p = z.object({ codes: z.array(z.string().length(2)).max(300) }).safeParse(await c.req.json().catch(() => null))
    if (!p.success) throw new AppError(400, 'validation_error', 'codes must be a list of 2-letter country codes')
    return c.json({ manual: setManualCountries(ctx.db, p.data.codes, userOf(c).id) })
  })

  return r
}

/** Serves the signed-in person's own photos. Only files registered in the photos table are served. */
export function uploadRoutes(ctx: AppContext) {
  const r = new Hono()
  r.get('/:name', (c) => {
    const name = path.basename(decodeURIComponent(c.req.param('name')))
    const photo = getPhotoByFile(ctx.db, name)
    if (photo && photoFileOwner(ctx.db, name) !== userOf(c).id) throw new AppError(404, 'file_not_found', 'File not found')
    const full = path.join(ctx.env.UPLOAD_DIR, name)
    if (!photo || !fs.existsSync(full)) throw new AppError(404, 'file_not_found', 'File not found')
    // Not "immutable": a browser must ask again each time, so after signing out (or on a shared computer)
    // the photo is not shown from its cache. Unchanged files answer 304 without the bytes.
    const st = fs.statSync(full)
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`
    const headers = { 'Cache-Control': 'private, no-cache', ETag: etag, 'X-Content-Type-Options': 'nosniff', Vary: 'Cookie' }
    if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers })
    return new Response(fs.readFileSync(full), { headers: { ...headers, 'Content-Type': photo.mime } })
  })
  return r
}
