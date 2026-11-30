import { DatabaseSync } from 'node:sqlite'
import { migrations } from '../src/db/migrations.ts'
import type { DB } from '../src/db/index.ts'

/**
 * In-memory database for tests. node:sqlite stands in for better-sqlite3 (no native build needed);
 * the small `transaction` shim gives it the better-sqlite3 API our repositories use.
 */
export function testDb(): DB {
  const db = new DatabaseSync(':memory:') as unknown as DatabaseSync & { transaction: (fn: () => void) => () => void }
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of migrations) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(m.version, m.name, new Date().toISOString())
  }
  db.transaction = (fn: () => void) => () => {
    db.exec('BEGIN')
    try {
      fn()
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  return db as unknown as DB
}
