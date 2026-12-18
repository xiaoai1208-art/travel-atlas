import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { z } from 'zod'
import type { AppContext } from '../context.js'
import { AppError } from '../lib/errors.js'
import { RateLimiter } from '../lib/rateLimit.js'
import { removeFile } from '../repos/memories.js'
import { isActiveLink, joinByLink } from '../services/invites.js'
import { clearSessionCookie, clientIp, currentUser, originOf, requireAdmin, sessionToken, setSessionCookie, userOf } from '../lib/session.js'
import {
  authenticate,
  changePassword,
  createPasswordReset,
  createSession,
  createUser,
  deleteAccount,
  listUsers,
  removeAccount,
  deleteSession,
  normEmail,
  resetPassword,
  sha256,
  updateProfile,
  userCount,
} from '../services/auth.js'

async function body<T extends z.ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T>> {
  const raw = await c.req.json().catch(() => {
    throw new AppError(400, 'invalid_json', 'Request body must be JSON')
  })
  const r = schema.safeParse(raw)
  if (!r.success) {
    const issue = r.error.issues[0]
    throw new AppError(400, 'validation_error', `${issue.path.join('.') || 'body'}: ${issue.message}`)
  }
  return r.data
}

/** Constant-time comparison of the sign-up code. */
function sameCode(given: string, expected: string): boolean {
  const a = sha256(given.trim())
  const b = sha256(expected.trim())
  return timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

export function authRoutes(ctx: AppContext) {
  const r = new Hono()
  const { db, env } = ctx
  // Failed sign-ins: per address and e-mail, and per address overall.
  const loginFails = new RateLimiter(8, 15 * 60_000)
  const loginFailsIp = new RateLimiter(30, 15 * 60_000)
  const signups = new RateLimiter(10, 60 * 60_000)
  const resetsByEmail = new RateLimiter(3, 60 * 60_000)
  const resetsByIp = new RateLimiter(10, 60 * 60_000)

  const startSession = (c: Context, userId: string) => {
    const s = createSession(db, userId, c.req.header('user-agent'))
    setSessionCookie(c, s.token)
  }

  r.get('/me', (c) =>
    c.json({
      user: currentUser(c),
      firstAccount: userCount(db) === 0,
      // Whether sign-up asks for the code from SIGNUP_CODE (the code itself is never sent).
      signupCode: Boolean(env.SIGNUP_CODE),
      // Public address for invite links (APP_URL), when set.
      appUrl: env.APP_URL?.replace(/\/+$/, '') ?? null,
    }),
  )

  r.post('/signup', async (c) => {
    const input = await body(
      c,
      z.object({ email: z.string().max(254), name: z.string().max(80).default(''), password: z.string().max(400), code: z.string().max(200).optional(), inviteToken: z.string().max(200).optional() }),
    )
    signups.hit(clientIp(c))
    // A working invite link counts as an invitation; the first account (the owner, on their own
    // computer) never needs the code either.
    const invited = isActiveLink(db, input.inviteToken)
    if (env.SIGNUP_CODE && userCount(db) > 0 && !invited && !sameCode(input.code ?? '', env.SIGNUP_CODE)) {
      throw new AppError(403, 'signup_code', 'The sign-up code is not correct. Ask the person who runs this Travel Atlas for it.')
    }
    const user = await createUser(db, input)
    startSession(c, user.id)
    // Opened from an invite link: join that trip right away.
    const joinedTripId = invited && input.inviteToken ? joinByLink(db, input.inviteToken, user).tripId : null
    return c.json({ user, joinedTripId }, 201)
  })

  r.post('/login', async (c) => {
    const input = await body(c, z.object({ email: z.string().max(254), password: z.string().max(400) }))
    const ip = clientIp(c)
    const key = `${ip}|${normEmail(input.email)}`
    loginFails.check(key)
    loginFailsIp.check(ip)
    const user = await authenticate(db, input.email, input.password)
    if (!user) {
      loginFails.hit(key)
      loginFailsIp.hit(ip)
      throw new AppError(401, 'invalid_credentials', 'The e-mail or password is not correct.')
    }
    loginFails.reset(key)
    startSession(c, user.id)
    return c.json({ user })
  })

  r.post('/logout', (c) => {
    deleteSession(db, sessionToken(c))
    clearSessionCookie(c)
    return c.body(null, 204)
  })

  r.patch('/me', async (c) => {
    const { name } = await body(c, z.object({ name: z.string().max(80) }))
    return c.json({ user: updateProfile(db, userOf(c).id, name) })
  })

  /** Delete my account and everything only I have (needs the password). */
  r.delete('/me', async (c) => {
    const { password } = await body(c, z.object({ password: z.string().max(400) }))
    const user = userOf(c)
    const ip = clientIp(c)
    loginFails.check(`${ip}|${user.email}`)
    try {
      await deleteAccount(db, env.UPLOAD_DIR, user.id, password, removeFile)
    } catch (e) {
      if (e instanceof AppError && e.code === 'wrong_password') loginFails.hit(`${ip}|${user.email}`)
      throw e
    }
    clearSessionCookie(c)
    return c.body(null, 204)
  })

  /** Administrator: every account, and removing one (e.g. someone who should not be here). */
  r.get('/users', (c) => {
    requireAdmin(c)
    return c.json({ users: listUsers(db) })
  })
  r.delete('/users/:id', (c) => {
    const admin = requireAdmin(c)
    if (c.req.param('id') === admin.id) throw new AppError(400, 'delete_self', 'Delete your own account from the account page.')
    removeAccount(db, env.UPLOAD_DIR, c.req.param('id'), removeFile)
    return c.body(null, 204)
  })

  r.post('/password', async (c) => {
    const input = await body(c, z.object({ current: z.string().max(400), next: z.string().max(400) }))
    const user = userOf(c)
    const ip = clientIp(c)
    loginFails.check(`${ip}|${user.email}`)
    try {
      const token = sessionToken(c)
      await changePassword(db, user.id, input.current, input.next, token ? sha256(token) : undefined)
    } catch (e) {
      if (e instanceof AppError && e.code === 'wrong_password') loginFails.hit(`${ip}|${user.email}`)
      throw e
    }
    return c.body(null, 204)
  })

  /**
   * There is no e-mail sending: the reset link is printed in the terminal of the computer running
   * the server. Always answers the same way, so it cannot be used to find out who has an account.
   */
  r.post('/forgot', async (c) => {
    const input = await body(c, z.object({ email: z.string().max(254) }))
    const email = normEmail(input.email)
    resetsByIp.hit(clientIp(c))
    resetsByEmail.hit(email)
    const reset = createPasswordReset(db, email)
    if (reset) console.log(`[auth] password reset link for ${reset.user.email} (valid 1 hour): ${originOf(c)}/reset-password/${reset.token}`)
    return c.json({ ok: true })
  })

  r.post('/reset', async (c) => {
    const input = await body(c, z.object({ token: z.string().max(200), password: z.string().max(400) }))
    const user = await resetPassword(db, input.token, input.password)
    startSession(c, user.id)
    return c.json({ user })
  })

  return r
}
