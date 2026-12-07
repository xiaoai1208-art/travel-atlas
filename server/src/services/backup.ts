import fs from 'node:fs'
import path from 'node:path'
import type { DB } from '../db/index.js'
import { schemaVersion } from '../db/version.js'
import { AppError } from '../lib/errors.js'

/**
 * JSON backup / restore of everything the user created.
 * Caches (api_cache, api_usage) and derived data (landmark_profiles) are not included — they rebuild themselves.
 * Rows are exported exactly as stored, so a backup restores losslessly.
 */

export const BACKUP_FORMAT = 'travel-atlas-backup'
export const BACKUP_VERSION = 1

/** In foreign-key order: parents before children. */
export const USER_TABLES = ['trips', 'planner_plans', 'assistant_conversations', 'trip_days', 'places', 'activities', 'favourites', 'expenses', 'checklist_items', 'memories', 'photos', 'settings'] as const
export type UserTable = (typeof USER_TABLES)[number]

const PRIMARY_KEY: Record<UserTable, string> = {
  trips: 'id',
  planner_plans: 'id',
  assistant_conversations: 'id',
  trip_days: 'id',
  places: 'id',
  activities: 'id',
  favourites: 'id',
  expenses: 'id',
  checklist_items: 'id',
  memories: 'id',
  photos: 'id',
  settings: 'key',
}

export type Backup = {
  format: typeof BACKUP_FORMAT
  version: number
  schemaVersion: number
  exportedAt: string
  app: string
  tables: Record<UserTable, Array<Record<string, unknown>>>
  /** Uploaded photo files, base64-encoded, keyed by file name (empty until the archive feature stores photos). */
  files: Record<string, string>
}

export type BackupPreview = {
  exportedAt: string
  schemaVersion: number
  counts: Record<UserTable, number>
  existing: Record<UserTable, number>
  /** Rows in the backup whose id already exists here. */
  conflicts: Record<UserTable, number>
  files: number
  warnings: string[]
}

function columns(db: DB, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name)
}

export function exportBackup(db: DB, uploadDir: string): Backup {
  const tables = {} as Backup['tables']
  for (const t of USER_TABLES) tables[t] = db.prepare(`SELECT * FROM ${t}`).all() as Array<Record<string, unknown>>
  const files: Record<string, string> = {}
  for (const p of tables.photos) {
    const name = String(p.file_name)
    const full = path.join(uploadDir, path.basename(name))
    if (fs.existsSync(full)) files[name] = fs.readFileSync(full).toString('base64')
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, schemaVersion: schemaVersion(db), exportedAt: new Date().toISOString(), app: 'Travel Atlas', tables, files }
}

/** Validate shape and compatibility; throws a 400 with a clear reason when the file can't be used. */
export function parseBackup(db: DB, input: unknown): Backup {
  const b = input as Partial<Backup> | null
  if (!b || typeof b !== 'object' || b.format !== BACKUP_FORMAT) throw new AppError(400, 'not_a_backup', 'This file is not a Travel Atlas backup.')
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION)
    throw new AppError(400, 'backup_too_new', 'This backup was made by a newer version of Travel Atlas. Update the app first.')
  if (typeof b.schemaVersion !== 'number' || b.schemaVersion > schemaVersion(db))
    throw new AppError(400, 'backup_schema_too_new', 'This backup uses a newer database schema than this app. Update the app first.')
  if (!b.tables || typeof b.tables !== 'object') throw new AppError(400, 'backup_invalid', 'The backup has no data tables.')
  for (const t of USER_TABLES) {
    const rows = (b.tables as Record<string, unknown>)[t]
    if (rows === undefined) (b.tables as Record<string, unknown>)[t] = []
    else if (!Array.isArray(rows)) throw new AppError(400, 'backup_invalid', `Table "${t}" in the backup is not a list.`)
    else if (rows.some((r) => !r || typeof r !== 'object' || (r as Record<string, unknown>)[PRIMARY_KEY[t]] === undefined))
      throw new AppError(400, 'backup_invalid', `Some "${t}" rows in the backup have no ${PRIMARY_KEY[t]}.`)
  }
  return { ...(b as Backup), files: b.files && typeof b.files === 'object' ? b.files : {} }
}

export function previewBackup(db: DB, backup: Backup): BackupPreview {
  const counts = {} as Record<UserTable, number>
  const existing = {} as Record<UserTable, number>
  const conflicts = {} as Record<UserTable, number>
  for (const t of USER_TABLES) {
    const rows = backup.tables[t]
    counts[t] = rows.length
    existing[t] = (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n
    const has = db.prepare(`SELECT 1 FROM ${t} WHERE ${PRIMARY_KEY[t]} = ?`)
    conflicts[t] = rows.filter((r) => has.get(r[PRIMARY_KEY[t]] as string)).length
  }
  const warnings: string[] = []
  if (backup.schemaVersion < schemaVersion(db)) warnings.push('older-schema')
  return { exportedAt: backup.exportedAt, schemaVersion: backup.schemaVersion, counts, existing, conflicts, files: Object.keys(backup.files).length, warnings }
}

/**
 * Restore a backup.
 * - replace: everything currently stored is removed first, then the backup is loaded.
 * - merge: rows whose id already exists are kept as they are; only new rows are added.
 * Runs in one transaction: either all of it is applied or nothing is.
 */
export function restoreBackup(db: DB, backup: Backup, mode: 'replace' | 'merge', uploadDir: string): { inserted: Record<UserTable, number>; skipped: Record<UserTable, number> } {
  const inserted = {} as Record<UserTable, number>
  const skipped = {} as Record<UserTable, number>
  // Accounts are not part of a backup. Owners that do not exist here are dropped; the route
  // then gives those rows to the administrator who restores.
  const userIds = new Set((db.prepare('SELECT id FROM users').all() as Array<{ id: string }>).map((u) => u.id))
  const run = db.transaction(() => {
    if (mode === 'replace') for (const t of [...USER_TABLES].reverse()) db.prepare(`DELETE FROM ${t}`).run()
    for (const t of USER_TABLES) {
      const cols = columns(db, t)
      inserted[t] = 0
      skipped[t] = 0
      for (const original of backup.tables[t]) {
        const row = 'user_id' in original && !userIds.has(original.user_id as string) ? { ...original, user_id: null } : original
        const keys = cols.filter((c) => c in row)
        const sql = `INSERT ${mode === 'merge' ? 'OR IGNORE ' : ''}INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`
        const res = db.prepare(sql).run(...keys.map((k) => row[k] as never))
        if (res.changes > 0) inserted[t]++
        else skipped[t]++
      }
    }
    const fk = db.prepare('PRAGMA foreign_key_check').all()
    if (fk.length) throw new AppError(400, 'backup_inconsistent', `The backup has ${fk.length} rows that point to missing records; nothing was restored.`)
  })
  try {
    run()
  } catch (e) {
    if (e instanceof AppError) throw e
    const msg = e instanceof Error ? e.message : String(e)
    if (/FOREIGN KEY/i.test(msg)) throw new AppError(400, 'backup_inconsistent', 'The backup has rows that point to missing records; nothing was restored.')
    if (/CHECK|NOT NULL|UNIQUE/i.test(msg)) throw new AppError(400, 'backup_invalid', `The backup contains invalid data (${msg}); nothing was restored.`)
    throw e
  }
  fs.mkdirSync(uploadDir, { recursive: true })
  for (const [name, b64] of Object.entries(backup.files)) {
    const target = path.join(uploadDir, path.basename(name))
    if (mode === 'replace' || !fs.existsSync(target)) fs.writeFileSync(target, Buffer.from(b64, 'base64'))
  }
  return { inserted, skipped }
}

// ---------- automatic database snapshots ----------

export type Snapshot = { name: string; bytes: number; createdAt: string }

export function listSnapshots(dir: string): Snapshot[] {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const st = fs.statSync(path.join(dir, f))
      return { name: f, bytes: st.size, createdAt: st.mtime.toISOString() }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** Copy of the whole database file (SQLite online backup). Keeps the newest `keep` automatic snapshots. */
export async function snapshot(db: DB, dir: string, label: string, keep = 7): Promise<Snapshot> {
  fs.mkdirSync(dir, { recursive: true })
  const name = `${label}-${new Date().toISOString().replace(/[:.]/g, '-')}.db`
  await (db as unknown as { backup: (p: string) => Promise<unknown> }).backup(path.join(dir, name))
  const auto = listSnapshots(dir).filter((s) => s.name.startsWith(`${label}-`))
  for (const old of auto.slice(keep)) fs.unlinkSync(path.join(dir, old.name))
  return listSnapshots(dir).find((s) => s.name === name)!
}
