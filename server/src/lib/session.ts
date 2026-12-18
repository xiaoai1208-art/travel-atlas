import type { Context } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { AppError } from './errors.js'
import { SESSION_DAYS } from '../services/auth.js'
import type { User } from '../services/auth.js'

/** The signed-in person for the current request (set by the session middleware in app.ts). */

export const SESSION_COOKIE = 'ta_session'

const users = new WeakMap<Request, User>()

export function setRequestUser(c: Context, user: User) {
  users.set(c.req.raw, user)
}

export function currentUser(c: Context): User | null {
  return users.get(c.req.raw) ?? null
}

/** The signed-in person, or a 401 error. */
export function userOf(c: Context): User {
  const u = users.get(c.req.raw)
  if (!u) throw new AppError(401, 'unauthenticated', 'Please sign in.')
  return u
}

export function requireAdmin(c: Context): User {
  const u = userOf(c)
  if (!u.isAdmin) throw new AppError(403, 'admin_only', 'Only the administrator (the first account) can do this.')
  return u
}

export function sessionToken(c: Context): string | undefined {
  return getCookie(c, SESSION_COOKIE)
}

/** Whether the browser reached us over HTTPS (directly or through a tunnel / proxy). */
function isHttps(c: Context) {
  const proto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim()
  if (proto) return proto === 'https'
  return new URL(c.req.url).protocol === 'https:'
}

export function setSessionCookie(c: Context, token: string) {
  setCookie(c, SESSION_COOKIE, token, { httpOnly: true, sameSite: 'Lax', path: '/', secure: isHttps(c), maxAge: SESSION_DAYS * 86400 })
}

export function clearSessionCookie(c: Context) {
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
}

/** The address the browser used for the app, e.g. http://localhost:5173 (through the dev proxy). */
export function originOf(c: Context): string {
  const origin = c.req.header('origin')
  if (origin && origin !== 'null') return origin.replace(/\/+$/, '')
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host')
  const proto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim() ?? new URL(c.req.url).protocol.replace(':', '')
  return host ? `${proto}://${host}` : new URL(c.req.url).origin
}


/**
 * Changes must come from the app's own pages. Browsers always send Origin with POST/PATCH/DELETE;
 * it has to match the host the request was sent to. Requests without Origin
 * (curl, scripts on this computer) are allowed.
 */
function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host
  } catch {
    return undefined
  }
}

export function originAllowed(c: Context): boolean {
  const origin = c.req.header('origin')
  if (!origin) return true
  if (origin === 'null') return false
  let host: string
  try {
    host = new URL(origin).host
  } catch {
    return false
  }
  // Same computer: the app on localhost talking to this server on localhost (any port, e.g. through the dev proxy).
  const loopback = (h: string | undefined) => Boolean(h && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(h))
  // The Host header, or the host of the request URL when a client did not send one.
  const ownHost = c.req.header('host') ?? hostOf(c.req.url)
  if (loopback(host) && loopback(ownHost)) return true
  const allowed = new Set<string>()
  for (const h of [ownHost, c.req.header('x-forwarded-host')?.split(',')[0]?.trim()]) if (h) allowed.add(h)
  return allowed.has(host)
}

/** Client address, for rate limits. */
export function clientIp(c: Context): string {
  const fwd = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('cf-connecting-ip')
  if (fwd) return fwd
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming
  return incoming?.socket?.remoteAddress ?? 'local'
}
