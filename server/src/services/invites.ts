import { randomUUID } from 'node:crypto'
import type { DB } from '../db/index.js'
import { AppError } from '../lib/errors.js'
import { addMember, roleOf } from './access.js'
import type { Role } from './access.js'
import { newToken, sha256 } from './auth.js'
import type { User } from './auth.js'

/**
 * Trip members and invite links. The owner creates a link ("can edit" or "can view"), sends it any
 * way they like (WhatsApp, WeChat …); whoever opens it while signed in joins the trip with that
 * role. A link works for several people until it expires or the owner turns it off.
 */

export const LINK_DAYS = 14

export type LinkRole = 'editor' | 'viewer'
export type LinkStatus = 'active' | 'revoked' | 'expired'

export type InviteLink = { id: string; tripId: string; role: LinkRole; token: string; createdAt: string; expiresAt: string; uses: number }

export type Member = { userId: string; name: string; email: string; role: Role; addedAt: string }

type Row = {
  id: string
  trip_id: string
  role: LinkRole
  link_token: string | null
  invited_by: string | null
  created_at: string
  expires_at: string
  revoked_at: string | null
  uses: number
}

const now = () => new Date().toISOString()

function statusOf(r: Row): LinkStatus {
  if (r.revoked_at) return 'revoked'
  if (r.expires_at < now()) return 'expired'
  return 'active'
}

function linkFrom(r: Row): InviteLink {
  return { id: r.id, tripId: r.trip_id, role: r.role, token: r.link_token ?? '', createdAt: r.created_at, expiresAt: r.expires_at, uses: r.uses }
}

export function listMembers(db: DB, tripId: string): Member[] {
  const rows = db
    .prepare(
      `SELECT m.user_id, m.role, m.added_at, u.name, u.email FROM trip_members m JOIN users u ON u.id = m.user_id
       WHERE m.trip_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, m.added_at`,
    )
    .all(tripId) as Array<{ user_id: string; role: Role; added_at: string; name: string; email: string }>
  return rows.map((r) => ({ userId: r.user_id, name: r.name, email: r.email, role: r.role, addedAt: r.added_at }))
}

/** The trip's links that still work (at most one per role). */
export function activeLinks(db: DB, tripId: string): InviteLink[] {
  const rows = db
    .prepare("SELECT * FROM trip_invites WHERE trip_id = ? AND link_token IS NOT NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY role")
    .all(tripId, now()) as Row[]
  return rows.map((r) => linkFrom({ ...r }))
}

/** A new link for this role; an older link for the same role stops working. */
export function createLink(db: DB, tripId: string, owner: User, role: LinkRole): InviteLink {
  const token = newToken()
  const id = randomUUID()
  const t = now()
  db.transaction(() => {
    db.prepare('UPDATE trip_invites SET revoked_at = ? WHERE trip_id = ? AND role = ? AND link_token IS NOT NULL AND revoked_at IS NULL').run(t, tripId, role)
    db.prepare(
      "INSERT INTO trip_invites (id, trip_id, email, role, token_hash, invited_by, created_at, expires_at, link_token, uses) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, 0)",
    ).run(id, tripId, role, sha256(token), owner.id, t, new Date(Date.now() + LINK_DAYS * 86400_000).toISOString(), token)
  })()
  return linkFrom(db.prepare('SELECT * FROM trip_invites WHERE id = ?').get(id) as Row)
}

/** Turn a link off: people already on the trip stay. */
export function revokeLink(db: DB, tripId: string, linkId: string) {
  const r = db.prepare('UPDATE trip_invites SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND trip_id = ?').run(now(), linkId, tripId)
  if (r.changes === 0) throw new AppError(404, 'invite_not_found', 'Invite link not found')
}

function rowForToken(db: DB, token: string): Row {
  const r = token && token.length <= 200 ? (db.prepare('SELECT * FROM trip_invites WHERE token_hash = ? AND link_token IS NOT NULL').get(sha256(token)) as Row | undefined) : undefined
  if (!r) throw new AppError(404, 'invite_not_found', 'This invite link is not valid. Ask for a new one.')
  return { ...r }
}

export type LinkPreview = {
  status: LinkStatus
  role: LinkRole
  trip: { id: string; name: string; destinationName: string; countryCode: string | null; startDate: string; endDate: string }
  invitedBy: string | null
  members: number
}

/** What the invite page shows, before signing in. Only someone holding the link can see it. */
export function previewLink(db: DB, token: string): LinkPreview {
  const r = rowForToken(db, token)
  const trip = db.prepare('SELECT id, name, destination_name, country_code, start_date, end_date FROM trips WHERE id = ?').get(r.trip_id) as {
    id: string
    name: string
    destination_name: string
    country_code: string | null
    start_date: string
    end_date: string
  }
  const inviter = r.invited_by ? (db.prepare('SELECT name FROM users WHERE id = ?').get(r.invited_by) as { name: string } | undefined) : undefined
  const members = (db.prepare('SELECT COUNT(*) AS n FROM trip_members WHERE trip_id = ?').get(r.trip_id) as { n: number }).n
  return {
    status: statusOf(r),
    role: r.role,
    trip: { id: trip.id, name: trip.name, destinationName: trip.destination_name, countryCode: trip.country_code, startDate: trip.start_date, endDate: trip.end_date },
    invitedBy: inviter?.name ?? null,
    members,
  }
}

/** Join the trip through a link. Someone already on the trip keeps their role (or gets the higher one). */
export function joinByLink(db: DB, token: string, user: User): { tripId: string; role: Role } {
  const r = rowForToken(db, token)
  const status = statusOf(r)
  const current = roleOf(db, r.trip_id, user.id)
  if (status !== 'active') {
    if (current) return { tripId: r.trip_id, role: current }
    throw new AppError(410, status === 'revoked' ? 'invite_revoked' : 'invite_expired', status === 'revoked' ? 'This invite link was turned off.' : 'This invite link has expired. Ask for a new one.')
  }
  let role: Role = current ?? r.role
  db.transaction(() => {
    role = addMember(db, r.trip_id, user.id, r.role)
    if (!current) db.prepare('UPDATE trip_invites SET uses = uses + 1 WHERE id = ?').run(r.id)
  })()
  return { tripId: r.trip_id, role }
}

/** Whether a token is a working invite link (used to let invited people sign up without the sign-up code). */
export function isActiveLink(db: DB, token: string | undefined): boolean {
  if (!token) return false
  try {
    return statusOf(rowForToken(db, token)) === 'active'
  } catch {
    return false
  }
}

function ownerCount(db: DB, tripId: string) {
  return (db.prepare("SELECT COUNT(*) AS n FROM trip_members WHERE trip_id = ? AND role = 'owner'").get(tripId) as { n: number }).n
}

export function setMemberRole(db: DB, tripId: string, userId: string, role: Role): Member[] {
  const current = roleOf(db, tripId, userId)
  if (!current) throw new AppError(404, 'member_not_found', 'This person is not on the trip.')
  if (current === 'owner' && role !== 'owner' && ownerCount(db, tripId) <= 1) {
    throw new AppError(409, 'last_owner', 'A trip needs at least one owner. Make someone else an owner first.')
  }
  db.prepare('UPDATE trip_members SET role = ? WHERE trip_id = ? AND user_id = ?').run(role, tripId, userId)
  return listMembers(db, tripId)
}

/** Remove someone from the trip (or leave it yourself). The last owner cannot leave. */
export function removeMember(db: DB, tripId: string, userId: string) {
  const current = roleOf(db, tripId, userId)
  if (!current) throw new AppError(404, 'member_not_found', 'This person is not on the trip.')
  if (current === 'owner' && ownerCount(db, tripId) <= 1) {
    throw new AppError(409, 'last_owner', 'A trip needs at least one owner. Make someone else an owner first, or delete the trip.')
  }
  db.prepare('DELETE FROM trip_members WHERE trip_id = ? AND user_id = ?').run(tripId, userId)
}
