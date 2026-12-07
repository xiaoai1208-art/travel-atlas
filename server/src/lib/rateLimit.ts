import { AppError } from './errors.js'

/**
 * Simple in-memory limiter: at most `max` hits per key within `windowMs`.
 * Used for sign-in attempts, sign-ups, password-reset and invitation e-mails.
 */
export class RateLimiter {
  private hits = new Map<string, number[]>()
  constructor(
    private max: number,
    private windowMs: number,
  ) {}

  private recent(key: string, now: number) {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs)
    if (list.length) this.hits.set(key, list)
    else this.hits.delete(key)
    return list
  }

  /** Throws 429 when the key is over its limit; otherwise counts this hit. */
  hit(key: string, now = Date.now()) {
    this.check(key, now)
    const list = this.recent(key, now)
    list.push(now)
    this.hits.set(key, list)
  }

  /** Throws 429 when the key is over its limit, without counting. */
  check(key: string, now = Date.now()) {
    const list = this.recent(key, now)
    if (list.length >= this.max) {
      const wait = Math.ceil((this.windowMs - (now - list[0])) / 60_000)
      throw new AppError(429, 'too_many_attempts', `Too many attempts. Try again in ${wait} minute${wait === 1 ? '' : 's'}.`)
    }
  }

  reset(key: string) {
    this.hits.delete(key)
  }
}
