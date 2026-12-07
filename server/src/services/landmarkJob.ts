import type { AppContext } from '../context.js'
import { countries } from '../data/countries.js'
import { cityLandmarks, countryLandmarks } from '../data/landmarkMap.js'
import { getCountryMedia } from './countryMedia.js'
import { buildProfile, getProfile, saveProfile } from './landmarks.js'
import { ProviderError } from '../lib/errors.js'

const RATE_LIMIT_PAUSE_MS = 120_000

type Task = { type: 'country'; code: string } | { type: 'city'; qid: string; latlng: [number, number]; population: number }

const keyOf = (t: Task) => (t.type === 'country' ? `country:${t.code}` : `city:${t.qid}`)

/**
 * Builds landmark profiles one at a time in the background, so the server stays
 * responsive and the Wikidata rate limits are respected.
 */
export class LandmarkJob {
  private readonly ctx: AppContext
  private queue: Task[] = []
  private queued = new Set<string>()
  private running = false
  current: string | null = null
  /** Interactive features (the planner) ask the background job to step aside so they get the Wikidata quota. */
  private holdUntil = 0
  done = 0
  failed: Array<{ key: string; error: string; at: string }> = []

  constructor(ctx: AppContext) {
    this.ctx = ctx
  }

  /** Pause before the next task for `ms` (the task already running finishes). */
  yieldFor(ms: number) {
    this.holdUntil = Math.max(this.holdUntil, Date.now() + ms)
  }

  /** Let the background job continue right away. */
  resume() {
    this.holdUntil = 0
  }

  status() {
    return { running: this.running, current: this.current, queued: this.queue.length, doneThisRun: this.done, recentErrors: this.failed.slice(-10) }
  }

  enqueue(tasks: Task[], front = false) {
    const fresh = tasks.filter((t) => !this.queued.has(keyOf(t)))
    for (const t of fresh) this.queued.add(keyOf(t))
    this.queue = front ? [...fresh, ...this.queue] : [...this.queue, ...fresh]
    void this.run()
    return fresh.length
  }

  /** Countries with no profile yet, or whose curated mapping changed. Curated ones go first. */
  enqueueStaleCountries(all = false) {
    const curatedFirst = [...countries].sort((a, b) => Number(!!countryLandmarks[b.code]) - Number(!!countryLandmarks[a.code]) || Number(b.unMember) - Number(a.unMember))
    const tasks: Task[] = []
    for (const c of curatedFirst) {
      const p = getProfile(this.ctx.db, 'country', c.code)
      const mapping = countryLandmarks[c.code]
      const lowRes = !!p?.image && Math.max(p.image.width ?? 0, p.image.height ?? 0) < 1200
      const portrait = !!p?.image && (p.image.width ?? 1) < (p.image.height ?? 0) && p.updatedAt < '2026-12-07T08:25:00.000Z'
      // Found by a Commons search before licence plates and flags were filtered out: look once more.
      const oldSearch = !!p && p.method.startsWith('commons-') && p.updatedAt < '2026-12-07T09:00:00.000Z'
      const stale = all || !p || !p.image || portrait || oldSearch || p.method === 'error' || (lowRes && !p.method.includes('low resolution')) || (mapping && (p.status !== 'curated' || ![mapping.primary, ...(mapping.secondary ?? [])].includes(p.primary?.qid ?? ''))) || (!mapping && p.status === 'curated')
      if (stale) tasks.push({ type: 'country', code: c.code })
    }
    return this.enqueue(tasks)
  }

  private async run() {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length) {
        while (Date.now() < this.holdUntil) {
          this.current = 'paused (planner is using Wikidata)'
          await new Promise((r) => setTimeout(r, Math.min(5_000, this.holdUntil - Date.now())))
        }
        const task = this.queue.shift()!
        const key = keyOf(task)
        this.current = key
        try {
          await this.process(task)
          this.done++
        } catch (e) {
          if (e instanceof ProviderError && (e.code === 'provider_rate_limited' || e.code === 'provider_quota_exceeded')) {
            // Back off and try this task again later instead of recording a failure.
            console.warn(`[landmarks] ${e.provider} is rate limiting; pausing ${RATE_LIMIT_PAUSE_MS / 1000}s`)
            this.failed.push({ key, error: `${e.message} (will retry)`, at: new Date().toISOString() })
            this.queue.push(task)
            this.queued.add(key)
            this.current = `paused (rate limited by ${e.provider})`
            await new Promise((r) => setTimeout(r, RATE_LIMIT_PAUSE_MS))
            continue
          }
          const error = e instanceof Error ? e.message : String(e)
          this.failed.push({ key, error, at: new Date().toISOString() })
          console.warn(`[landmarks] ${key} failed:`, error)
          // A rebuild that fails keeps the photo it already had (a network hiccup must not blank a card).
          // With nothing to keep, record the failure so pages stop waiting; it is retried on the next "missing" rebuild or server start.
          const subjectKey = task.type === 'country' ? task.code : task.qid
          const previous = getProfile(this.ctx.db, task.type, subjectKey)
          if (previous && previous.method !== 'error' && previous.image) {
            this.queued.delete(key)
            continue
          }
          saveProfile(this.ctx.db, {
            subjectType: task.type,
            subjectKey: task.type === 'country' ? task.code : task.qid,
            status: 'none',
            method: 'error',
            note: error,
            primary: null,
            secondary: [],
            image: null,
            updatedAt: new Date().toISOString(),
          })
        }
        this.queued.delete(key)
      }
    } finally {
      this.running = false
      this.current = null
    }
  }

  private async process(task: Task) {
    const { fetcher, db } = this.ctx
    if (task.type === 'country') {
      const media = (await getCountryMedia(fetcher)).get(task.code)
      if (!media) throw new Error('Country not found on Wikidata')
      const profile = await buildProfile(fetcher, { type: 'country', key: task.code, countryQid: media.wikidataId }, countryLandmarks[task.code])
      saveProfile(db, profile)
    } else {
      const profile = await buildProfile(
        fetcher,
        { type: 'city', key: task.qid, latlng: task.latlng, population: task.population },
        cityLandmarks[task.qid],
      )
      saveProfile(db, profile)
    }
  }
}
