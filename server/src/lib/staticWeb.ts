import fs from 'node:fs'
import path from 'node:path'
import type { Context } from 'hono'

/**
 * Serves the built web app (web/dist) from this server, so one program on one port is the whole
 * Travel Atlas — needed when it is put online (a tunnel points at a single address).
 * Unknown paths get index.html (the React router handles them).
 */

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

export function webDistReady(dir: string | undefined): boolean {
  // No folder configured (tests, or the API running on its own): nothing to serve.
  return !!dir && fs.existsSync(path.join(dir, 'index.html'))
}

/** The file for a request path inside `dir`, or null. Never leaves `dir`. */
export function resolveWebFile(dir: string, urlPath: string): string | null {
  let rel: string
  try {
    rel = decodeURIComponent(urlPath.split('?')[0])
  } catch {
    return null
  }
  if (rel.includes('\0')) return null
  const root = path.resolve(dir)
  const full = path.resolve(root, '.' + path.posix.normalize('/' + rel))
  if (full !== root && !full.startsWith(root + path.sep)) return null
  try {
    return fs.statSync(full).isFile() ? full : null
  } catch {
    return null
  }
}

export function serveWeb(dir: string) {
  const root = path.resolve(dir)
  const index = path.join(root, 'index.html')
  return (c: Context) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return c.notFound()
    const p = c.req.path
    if (p.startsWith('/api/') || p.startsWith('/uploads/')) return c.notFound()
    const file = resolveWebFile(root, p)
    // A path that looks like a file (has an extension) but does not exist is a real 404, not the app.
    if (!file && path.extname(p)) return c.notFound()
    const target = file ?? index
    const type = TYPES[path.extname(target).toLowerCase()] ?? 'application/octet-stream'
    // Built assets have content hashes in their names: cache for a year. index.html: always fresh.
    const cache = file && p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    const body = new Uint8Array(fs.readFileSync(target))
    return c.body(c.req.method === 'HEAD' ? null : body, 200, { 'Content-Type': type, 'Cache-Control': cache, 'Content-Length': String(body.length) })
  }
}
