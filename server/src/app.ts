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

export function createApp(ctx: AppContext) {
  const app = new Hono()

  app.route('/api/system', systemRoutes(ctx))
  app.route('/api/landmarks', landmarkRoutes(ctx))
  app.route('/api/trips', tripRoutes(ctx))
  app.route('/api/backup', backupRoutes(ctx))
  app.route('/api/geo', geoRoutes(ctx))
  app.route('/api/planner', plannerRoutes(ctx))
  app.route('/api', exploreRoutes(ctx))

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
