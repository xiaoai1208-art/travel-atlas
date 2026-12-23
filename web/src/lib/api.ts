/** Error thrown for any non-2xx response from our own backend. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

type Json = Record<string, unknown> | unknown[]

/**
 * Thin wrapper over fetch for calls to /api (proxied to the local server by Vite).
 * The browser never talks to third-party data providers directly — keys stay on the server.
 */
export async function api<T>(path: string, init?: Omit<RequestInit, 'body'> & { body?: Json | FormData }): Promise<T> {
  const body = init?.body
  const isForm = body instanceof FormData
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: isForm || body === undefined ? init?.headers : { 'Content-Type': 'application/json', ...init?.headers },
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new ApiError(0, 'timeout', 'The server took too long to answer.')
    throw new ApiError(0, 'network', 'Cannot reach the Travel Atlas server. Is it running (npm run dev in /server)?')
  }

  if (res.status === 204) return undefined as T
  const text = await res.text()
  const data: unknown = text ? safeParse(text) : undefined

  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | undefined)?.error
    throw new ApiError(res.status, err?.code ?? 'http_error', err?.message ?? `Request failed (${res.status})`)
  }
  return data as T
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/**
 * Weather and climate answer `{ pending: true }` after a few seconds while a slow first lookup finishes
 * on the server: ask again a few times, then give up (null) instead of spinning for ever.
 */
export async function untilReady<T extends object>(get: () => Promise<T & { pending?: boolean }>, tries = 6, waitMs = 4_000): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    const r = await get()
    if (!r.pending) return r
    await new Promise((res) => setTimeout(res, waitMs))
  }
  return null
}

/**
 * Run at most `max` of these requests at once. Browsers open only ~6 connections to one server; slow
 * look-ups (a day's directions) must not take them all, or the handbook's maps and photos wait behind them.
 */
export function limited(max: number) {
  let running = 0
  const queue: Array<() => void> = []
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (running >= max) await new Promise<void>((res) => queue.push(res))
    running++
    try {
      return await fn()
    } finally {
      running--
      queue.shift()?.()
    }
  }
}
