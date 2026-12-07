import type { DB } from '../db/index.js'
import { AppError } from '../lib/errors.js'
import type { User } from './auth.js'

/** Who may do what with a shared trip. */

export type Role = 'owner' | 'editor' | 'viewer'

const RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 }

export function roleOf(db: DB, tripId: string, userId: string): Role | null {
  const r = db.prepare('SELECT role FROM trip_members WHERE trip_id = ? AND user_id = ?').get(tripId, userId) as { role: Role } | undefined
  return r?.role ?? null
}

export function atLeast(role: Role | null, min: Role): boolean {
  return role !== null && RANK[role] >= RANK[min]
}

/**
 * The person's role on the trip, if it is at least `min`.
 * Someone who is not a member gets "not found" (the trip's existence is not revealed);
 * a member without enough rights gets "forbidden".
 */
export function requireTripRole(db: DB, tripId: string, user: User, min: Role): Role {
  const role = roleOf(db, tripId, user.id)
  if (!role) throw new AppError(404, 'trip_not_found', 'Trip not found')
  if (!atLeast(role, min)) {
    throw new AppError(403, 'forbidden', min === 'owner' ? 'Only the trip owner can do this.' : 'You can view this trip but not change it.')
  }
  return role
}

/** Add someone to a trip, or raise their role. An existing higher role is kept. */
export function addMember(db: DB, tripId: string, userId: string, role: Role) {
  const current = roleOf(db, tripId, userId)
  if (current && RANK[current] >= RANK[role]) return current
  db.prepare(
    `INSERT INTO trip_members (trip_id, user_id, role, added_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(trip_id, user_id) DO UPDATE SET role = excluded.role`,
  ).run(tripId, userId, role, new Date().toISOString())
  return role
}

/** The required role for a request on /api/trips/:id/…, from its method and the rest of the path. */
export function roleForTripRequest(method: string, rest: string): Role {
  const m = method.toUpperCase()
  if (m === 'GET' || m === 'HEAD') return 'viewer'
  // Leaving a trip yourself: any member (checked again in the members route).
  if (m === 'DELETE' && /^\/members\/me\/?$/.test(rest)) return 'viewer'
  if (m === 'DELETE' && (rest === '' || rest === '/')) return 'owner'
  // Inviting people and changing who can do what: owners only.
  if (/^\/(members|links)(\/|$)/.test(rest)) return 'owner'
  return 'editor'
}
