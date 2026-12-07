import { Hono } from 'hono'
import type { Context } from 'hono'
import { z } from 'zod'
import type { AppContext } from '../context.js'
import { AppError } from '../lib/errors.js'
import { RateLimiter } from '../lib/rateLimit.js'
import { currentUser, userOf } from '../lib/session.js'
import { roleOf } from '../services/access.js'
import { activeLinks, createLink, joinByLink, listMembers, previewLink, removeMember, revokeLink, setMemberRole } from '../services/invites.js'

async function body<T extends z.ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T>> {
  const raw = await c.req.json().catch(() => ({}))
  const r = schema.safeParse(raw)
  if (!r.success) {
    const issue = r.error.issues[0]
    throw new AppError(400, 'validation_error', `${issue.path.join('.') || 'body'}: ${issue.message}`)
  }
  return r.data
}

/**
 * People on one trip and its invite links (/api/trips/:id/…). Role checks happen for every
 * /api/trips/:id request in app.ts: reading needs viewer, managing people and links needs owner.
 */
export function memberRoutes(ctx: AppContext) {
  const r = new Hono()
  const { db } = ctx
  const linksMade = new RateLimiter(30, 60 * 60_000)

  r.get('/:id/members', (c) => {
    const user = userOf(c)
    const tripId = c.req.param('id')
    const myRole = roleOf(db, tripId, user.id)
    return c.json({
      myRole,
      members: listMembers(db, tripId).map((m) => ({ ...m, isYou: m.userId === user.id })),
      // Only owners see (and can copy) the invite links.
      links: myRole === 'owner' ? activeLinks(db, tripId) : [],
    })
  })

  /** A new link for "can edit" or "can view" (an older one for the same role stops working). */
  r.post('/:id/links', async (c) => {
    const user = userOf(c)
    const { role } = await body(c, z.object({ role: z.enum(['editor', 'viewer']) }))
    linksMade.hit(user.id)
    return c.json({ link: createLink(db, c.req.param('id'), user, role) }, 201)
  })

  r.delete('/:id/links/:linkId', (c) => {
    revokeLink(db, c.req.param('id'), c.req.param('linkId'))
    return c.body(null, 204)
  })

  r.patch('/:id/members/:userId', async (c) => {
    const { role } = await body(c, z.object({ role: z.enum(['owner', 'editor', 'viewer']) }))
    return c.json({ members: setMemberRole(db, c.req.param('id'), c.req.param('userId'), role) })
  })

  /** Owners remove people; anyone can leave with /members/me. */
  r.delete('/:id/members/:userId', (c) => {
    const user = userOf(c)
    const tripId = c.req.param('id')
    const target = c.req.param('userId') === 'me' ? user.id : c.req.param('userId')
    if (target !== user.id && roleOf(db, tripId, user.id) !== 'owner') throw new AppError(403, 'forbidden', 'Only the trip owner can do this.')
    removeMember(db, tripId, target)
    return c.body(null, 204)
  })

  return r
}

/** Opening and using an invite link (/api/invites/:token). Looking at it works before signing in. */
export function inviteRoutes(ctx: AppContext) {
  const r = new Hono()
  const { db } = ctx

  r.get('/:token', (c) => {
    const preview = previewLink(db, c.req.param('token'))
    const user = currentUser(c)
    return c.json({ ...preview, signedIn: Boolean(user), alreadyMember: user ? roleOf(db, preview.trip.id, user.id) !== null : false })
  })

  r.post('/:token/accept', (c) => c.json(joinByLink(db, c.req.param('token'), userOf(c))))

  return r
}
