import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { DB } from '../db/index.js'
import { AppError } from '../lib/errors.js'

/**
 * Accounts and sign-in sessions.
 * - Passwords: scrypt (node:crypto), random 16-byte salt, stored as scrypt$N$r$p$salt$hash.
 * - Sessions: a random 32-byte token in an httpOnly cookie; only its SHA-256 is stored, so a copy
 *   of the database cannot be used to sign in.
 */

export type User = { id: string; email: string; name: string; isAdmin: boolean; createdAt: string }

type UserRow = { id: string; email: string; name: string; password_hash: string; is_admin: number; created_at: string; updated_at: string }

export const SESSION_DAYS = 30
export const PASSWORD_MIN = 8
const RESET_MINUTES = 60
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 }

const now = () => new Date().toISOString()

export function normEmail(email: string) {
  return email.trim().toLowerCase()
}

export function isEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254
}

export function sha256(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function newToken() {
  return randomBytes(32).toString('base64url')
}

function derive(password: string, salt: Buffer, N: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  )
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const { N, r, p, keylen } = SCRYPT
  const key = await derive(password, salt, N, r, p, keylen)
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [N, r, p] = parts.slice(1, 4).map(Number)
  const salt = Buffer.from(parts[4], 'base64')
  const expected = Buffer.from(parts[5], 'base64')
  const key = await derive(password, salt, N, r, p, expected.length)
  return key.length === expected.length && timingSafeEqual(key, expected)
}

export function checkPassword(password: string) {
  if (password.length < PASSWORD_MIN) throw new AppError(400, 'password_too_short', `The password must be at least ${PASSWORD_MIN} characters.`)
  if (password.length > 200) throw new AppError(400, 'password_too_long', 'The password can be at most 200 characters.')
}

function userFrom(r: UserRow): User {
  return { id: r.id, email: r.email, name: r.name, isAdmin: r.is_admin === 1, createdAt: r.created_at }
}

export function userCount(db: DB): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
}

export function getUser(db: DB, id: string): User | null {
  const r = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined
  return r ? userFrom({ ...r }) : null
}

export function findUserByEmail(db: DB, email: string): User | null {
  const r = db.prepare('SELECT * FROM users WHERE email = ?').get(normEmail(email)) as UserRow | undefined
  return r ? userFrom({ ...r }) : null
}

/** Old global "countries visited before using the app" setting, moved to the first account. */
const LEGACY_VISITED_KEY = 'archive.visitedCountries'

/**
 * Everything made before accounts existed (or restored from a backup without an owner) goes to
 * this person: trips without members become theirs, and plans, conversations and memories
 * without an owner too.
 */
export function claimOwnerless(db: DB, userId: string) {
  const t = now()
  db.prepare(
    `INSERT INTO trip_members (trip_id, user_id, role, added_at)
     SELECT id, ?, 'owner', ? FROM trips WHERE NOT EXISTS (SELECT 1 FROM trip_members m WHERE m.trip_id = trips.id)`,
  ).run(userId, t)
  db.prepare('UPDATE planner_plans SET user_id = ? WHERE user_id IS NULL').run(userId)
  db.prepare('UPDATE assistant_conversations SET user_id = ? WHERE user_id IS NULL').run(userId)
  db.prepare('UPDATE memories SET user_id = ? WHERE user_id IS NULL').run(userId)
  const legacy = db.prepare('SELECT value FROM settings WHERE key = ?').get(LEGACY_VISITED_KEY) as { value: string } | undefined
  if (legacy) {
    db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(`${LEGACY_VISITED_KEY}:${userId}`, legacy.value)
    db.prepare('DELETE FROM settings WHERE key = ?').run(LEGACY_VISITED_KEY)
  }
}

/**
 * Create an account. The very first account is the administrator (backups, landmark tools) and
 * takes over everything that was saved before accounts existed.
 */
export async function createUser(db: DB, input: { email: string; name: string; password: string }): Promise<User> {
  const email = normEmail(input.email)
  if (!isEmail(email)) throw new AppError(400, 'invalid_email', 'Enter a valid e-mail address.')
  const name = input.name.trim().slice(0, 80) || email.split('@')[0]
  checkPassword(input.password)
  const hash = await hashPassword(input.password)
  const id = randomUUID()
  const t = now()
  db.transaction(() => {
    if (findUserByEmail(db, email)) throw new AppError(409, 'email_taken', 'An account with this e-mail already exists.')
    const first = userCount(db) === 0
    db.prepare('INSERT INTO users (id, email, name, password_hash, is_admin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, email, name, hash, first ? 1 : 0, t, t)
    if (first) claimOwnerless(db, id)
  })()
  return getUser(db, id)!
}

/** Check e-mail and password. Always does the same work, so timing does not reveal whether the account exists. */
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64')

export async function authenticate(db: DB, email: string, password: string): Promise<User | null> {
  const r = db.prepare('SELECT * FROM users WHERE email = ?').get(normEmail(email)) as UserRow | undefined
  const ok = await verifyPassword(password, r?.password_hash ?? DUMMY_HASH)
  return r && ok ? userFrom({ ...r }) : null
}

export function updateProfile(db: DB, userId: string, name: string): User {
  const clean = name.trim().slice(0, 80)
  if (!clean) throw new AppError(400, 'validation_error', 'Name is required')
  db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(clean, now(), userId)
  return getUser(db, userId)!
}

/** Change the password and sign out every other browser. */
export async function changePassword(db: DB, userId: string, current: string, next: string, keepTokenHash?: string) {
  const r = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined
  if (!r || !(await verifyPassword(current, r.password_hash))) throw new AppError(400, 'wrong_password', 'The current password is not correct.')
  await setPassword(db, userId, next, keepTokenHash)
}

async function setPassword(db: DB, userId: string, password: string, keepTokenHash?: string) {
  checkPassword(password)
  const hash = await hashPassword(password)
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, now(), userId)
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ?').run(userId, keepTokenHash ?? null)
  })()
}

// ---------- sessions ----------

export function createSession(db: DB, userId: string, userAgent?: string | null): { token: string; expiresAt: string } {
  const token = newToken()
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString()
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)').run(
    sha256(token),
    userId,
    now(),
    expiresAt,
    userAgent?.slice(0, 300) ?? null,
  )
  return { token, expiresAt }
}

/** The signed-in person for a cookie token, or null. Expired sessions are removed on the way. */
export function userForToken(db: DB, token: string | undefined | null): User | null {
  if (!token || token.length > 200) return null
  const row = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(sha256(token)) as { user_id: string; expires_at: string } | undefined
  if (!row) return null
  if (row.expires_at < now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
    return null
  }
  return getUser(db, row.user_id)
}

export function deleteSession(db: DB, token: string | undefined | null) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
}

export function pruneSessions(db: DB) {
  const t = now()
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(t)
  db.prepare('DELETE FROM password_resets WHERE expires_at < ? OR used_at IS NOT NULL').run(t)
}

// ---------- password reset ----------

/** A one-hour reset token for this e-mail, or null when there is no such account (the caller must not reveal which). */
export function createPasswordReset(db: DB, email: string): { token: string; user: User } | null {
  const user = findUserByEmail(db, email)
  if (!user) return null
  const token = newToken()
  db.prepare('INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    sha256(token),
    user.id,
    now(),
    new Date(Date.now() + RESET_MINUTES * 60_000).toISOString(),
  )
  return { token, user }
}

/** Set a new password with a reset token. Every existing session is signed out. */
export async function resetPassword(db: DB, token: string, password: string): Promise<User> {
  checkPassword(password)
  const row = db.prepare('SELECT user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?').get(sha256(token)) as
    | { user_id: string; expires_at: string; used_at: string | null }
    | undefined
  if (!row || row.used_at || row.expires_at < now()) throw new AppError(400, 'reset_invalid', 'This reset link is invalid or has expired. Ask for a new one.')
  await setPassword(db, row.user_id, password)
  db.prepare('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(now(), row.user_id)
  return getUser(db, row.user_id)!
}

// ---------- deleting an account ----------

/**
 * Delete an account and everything that is only theirs: their trips (trips are personal now),
 * plans, AI conversations, memories and the photo files on disk. Needs the password.
 * If the administrator leaves while others remain, the oldest other account becomes administrator.
 */
export async function deleteAccount(db: DB, uploadDir: string, userId: string, password: string, removeFile: (dir: string, name: string) => void) {
  const r = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined
  if (!r || !(await verifyPassword(password, r.password_hash))) throw new AppError(400, 'wrong_password', 'The password is not correct.')
  removeAccount(db, uploadDir, userId, removeFile)
}

/** Delete an account without a password check (the administrator removing someone, or after deleteAccount checked it). */
export function removeAccount(db: DB, uploadDir: string, userId: string, removeFile: (dir: string, name: string) => void) {
  const r = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined
  if (!r) throw new AppError(404, 'user_not_found', 'Account not found')
  const files = (
    db.prepare('SELECT p.file_name FROM photos p JOIN memories m ON m.id = p.memory_id WHERE m.user_id = ?').all(userId) as Array<{ file_name: string }>
  ).map((f) => f.file_name)
  db.transaction(() => {
    // Trips nobody else is on go with the account.
    db.prepare(
      `DELETE FROM trips WHERE id IN (
         SELECT trip_id FROM trip_members WHERE user_id = ?
         AND NOT EXISTS (SELECT 1 FROM trip_members o WHERE o.trip_id = trip_members.trip_id AND o.user_id != ?))`,
    ).run(userId, userId)
    db.prepare('DELETE FROM memories WHERE user_id = ?').run(userId) // photo rows cascade
    db.prepare('DELETE FROM settings WHERE key = ?').run(`${LEGACY_VISITED_KEY}:${userId}`)
    db.prepare('DELETE FROM users WHERE id = ?').run(userId) // sessions, plans, conversations, memberships cascade
    if (r.is_admin === 1) {
      const next = db.prepare('SELECT id FROM users ORDER BY created_at LIMIT 1').get() as { id: string } | undefined
      if (next) db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(next.id)
    }
  })()
  for (const f of files) removeFile(uploadDir, f)
}

export type UserListing = User & { trips: number; lastSeen: string | null }

/** All accounts, for the administrator. */
export function listUsers(db: DB): UserListing[] {
  const rows = db
    .prepare(
      `SELECT u.*, (SELECT COUNT(*) FROM trip_members m WHERE m.user_id = u.id) AS trips,
              (SELECT MAX(created_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen
       FROM users u ORDER BY u.created_at`,
    )
    .all() as Array<UserRow & { trips: number; last_seen: string | null }>
  return rows.map((r) => ({ ...userFrom(r), trips: r.trips, lastSeen: r.last_seen }))
}
