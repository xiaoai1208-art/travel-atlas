/**
 * Token bucket. `take()` resolves once a token is available, so callers
 * queue up instead of hammering a provider and getting 429s.
 */
export class TokenBucket {
  private tokens: number
  private last: number
  private queue: Promise<void> = Promise.resolve()
  private readonly capacity: number
  private readonly refillPerMs: number
  private readonly now: () => number

  constructor(ratePerSecond: number, capacity = Math.max(1, Math.floor(ratePerSecond)), now: () => number = Date.now) {
    if (ratePerSecond <= 0) throw new Error('ratePerSecond must be > 0')
    this.capacity = capacity
    this.refillPerMs = ratePerSecond / 1000
    this.tokens = capacity
    this.now = now
    this.last = now()
  }

  private refill() {
    const t = this.now()
    this.tokens = Math.min(this.capacity, this.tokens + (t - this.last) * this.refillPerMs)
    this.last = t
  }

  /** Milliseconds until a token is available (0 if one is available now). */
  waitTime(): number {
    this.refill()
    return this.tokens >= 1 ? 0 : Math.ceil((1 - this.tokens) / this.refillPerMs)
  }

  take(): Promise<void> {
    // Chain so concurrent callers are served in order.
    const next = this.queue.then(async () => {
      let wait = this.waitTime()
      while (wait > 0) {
        await new Promise((r) => setTimeout(r, wait))
        wait = this.waitTime()
      }
      this.tokens -= 1
    })
    this.queue = next.catch(() => undefined)
    return next
  }
}
