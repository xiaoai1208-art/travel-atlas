import path from 'node:path'
import { Hono } from 'hono'
import type { AppContext } from '../context.js'
import { AppError } from '../lib/errors.js'
import { requireAdmin } from '../lib/session.js'
import { claimOwnerless } from '../services/auth.js'
import { exportBackup, listSnapshots, parseBackup, previewBackup, restoreBackup, snapshot } from '../services/backup.js'

export function snapshotDir(ctx: AppContext) {
  return path.join(path.dirname(path.resolve(ctx.env.DATABASE_PATH)), 'backups')
}

export function backupRoutes(ctx: AppContext) {
  const r = new Hono()
  // The backup holds everyone's data, so only the administrator (the first account) may use it.
  r.use('*', async (c, next) => {
    requireAdmin(c)
    await next()
  })

  r.get('/export', (c) => {
    const backup = exportBackup(ctx.db, ctx.env.UPLOAD_DIR)
    const day = backup.exportedAt.slice(0, 10)
    c.header('Content-Disposition', `attachment; filename="travel-atlas-backup-${day}.json"`)
    return c.json(backup)
  })

  r.post('/preview', async (c) => {
    const body = await c.req.json().catch(() => {
      throw new AppError(400, 'invalid_json', 'The file is not valid JSON.')
    })
    return c.json(previewBackup(ctx.db, parseBackup(ctx.db, body)))
  })

  r.post('/restore', async (c) => {
    const body = (await c.req.json().catch(() => {
      throw new AppError(400, 'invalid_json', 'The file is not valid JSON.')
    })) as { mode?: string; backup?: unknown }
    if (body.mode !== 'replace' && body.mode !== 'merge') throw new AppError(400, 'invalid_mode', 'mode must be "replace" or "merge"')
    const backup = parseBackup(ctx.db, body.backup)
    // Safety net: a full copy of the database is taken before anything changes.
    const safety = await snapshot(ctx.db, snapshotDir(ctx), 'pre-restore', 10)
    const result = restoreBackup(ctx.db, backup, body.mode, ctx.env.UPLOAD_DIR)
    // Restored trips nobody is on, and plans / conversations / memories without an owner, go to the administrator.
    claimOwnerless(ctx.db, requireAdmin(c).id)
    return c.json({ ...result, safetySnapshot: safety.name })
  })

  r.get('/snapshots', (c) => c.json({ directory: snapshotDir(ctx), snapshots: listSnapshots(snapshotDir(ctx)) }))

  return r
}
