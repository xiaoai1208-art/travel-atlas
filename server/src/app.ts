import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { AppContext } from './context.js'
import { AppError } from './lib/errors.js'
import { systemRoutes } from './routes/system.js'
import { exploreRoutes } from './routes/explore.js'
import { landmarkRoutes } from './routes/landmarks.js'
import { tripRoutes } from './routes/trips.js'
import { backupRoutes } from './routes/backup.js'
import { geoRoutes, plannerRoutes } from './routes/planner.js'
import { assistantRoutes } from './routes/assistant.js'
import { budgetRoutes, fxRoutes } from './routes/budget.js'
import { memoryRoutes, uploadRoutes } from './routes/memories.js'
import { authRoutes } from './routes/auth.js'
import { inviteRoutes, memberRoutes } from './routes/members.js'
import { originAllowed, sessionToken, setRequestUser, userOf } from './lib/session.js'
import { userForToken } from './services/auth.js'
import { serveWeb, webDistReady } from './lib/staticWeb.js'
import { requireTripRole, roleForTripRequest } from './services/access.js'

/** Requests anyone may make without signing in. Everything else under /api and /uploads needs an account. */
export function isPublic(method: string, path: string): boolean {
  if (!path.startsWith('/api/') && !path.startsWith('/uploads/')) return true
  if (path.startsWith('/api/auth/')) return true
  if (path === '/api/system/health') return true
  // Opening an invite link shows the trip before signing in; joining needs an account.
  if (method === 'GET' && /^\/api\/invites\/[^/]+$/.test(path)) return true
  return false
}

export function createApp(ctx: AppContext) {
  const app = new Hono()

  // Basic browser protections for every response.
  app.use('*', async (c, next) => {
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
    c.header('X-Frame-Options', 'SAMEORIGIN')
  })

  // Who is signed in, and whether they may make this request at all.
  app.use('*', async (c, next) => {
    const user = userForToken(ctx.db, sessionToken(c))
    if (user) setRequestUser(c, user)
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !originAllowed(c)) {
      throw new AppError(403, 'bad_origin', 'This request did not come from the Travel Atlas app.')
    }
    if (!user && !isPublic(c.req.method, c.req.path)) throw new AppError(401, 'unauthenticated', 'Please sign in.')
    await next()
  })

  // Every /api/trips/:id/… request: only members, and the right role for what is asked.
  app.use('/api/trips/*', async (c, next) => {
    const m = c.req.path.match(/^\/api\/trips\/([^/]+)(\/.*)?$/)
    if (m) requireTripRole(ctx.db, decodeURIComponent(m[1]), userOf(c), roleForTripRequest(c.req.method, m[2] ?? ''))
    await next()
  })

  app.route('/api/auth', authRoutes(ctx))
  app.route('/api/invites', inviteRoutes(ctx))
  app.route('/api/trips', memberRoutes(ctx))
  app.route('/api/system', systemRoutes(ctx))
  app.route('/api/landmarks', landmarkRoutes(ctx))
  app.route('/api/trips', tripRoutes(ctx))
  app.route('/api/backup', backupRoutes(ctx))
  app.route('/api/geo', geoRoutes(ctx))
  app.route('/api/planner', plannerRoutes(ctx))
  app.route('/api/assistant', assistantRoutes(ctx))
  app.route('/api/fx', fxRoutes(ctx))
  app.route('/api/trips', budgetRoutes(ctx))
  app.route('/api', memoryRoutes(ctx))
  app.route('/uploads', uploadRoutes(ctx))
  app.route('/api', exploreRoutes(ctx))

  // The built web app (production): everything that is not /api or /uploads.
  if (webDistReady(ctx.env.WEB_DIST)) app.get('*', serveWeb(ctx.env.WEB_DIST))

  app.notFound((c) => c.json({ error: { code: 'not_found', message: `No route for ${c.req.method} ${c.req.path}` } }, 404))

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as 400)
    }
    if (err instanceof HTTPException) {
      return c.json({ error: { code: 'http_error', message: err.message } }, err.status)
    }
    console.error('[server] unhandled error', err)
    return c.json({ error: { code: 'internal', message: 'Internal server error' } }, 500)
  })

  return app
}
