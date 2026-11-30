import type { DB } from './index.js'

/** Highest applied migration. Kept apart from index.ts so it can be used without the native driver (tests). */
export function schemaVersion(db: DB): number {
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number | null }
  return row.v ?? 0
}
