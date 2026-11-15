import { Redis } from 'ioredis'
import { log } from './log.ts'
import { inc } from './metrics.ts'

/*
 * Two-tier read cache: a small in-process LRU (L1) in front of Redis (L2).
 *
 * Why it can't serve stale data: every key carries the change sequence of
 * what it holds (for example `note:abc:s1042`). A write bumps the sequence,
 * so readers simply ask for a new key. Nothing is ever invalidated or
 * overwritten, so there is no race between a slow reader and a writer.
 * Old keys age out on their TTL.
 *
 * Why it can't take the app down: Redis calls have a short timeout and any
 * error counts as a miss. After a few failures in a row a circuit breaker
 * stops calling Redis for a while. With no REDIS_URL, only L1 is used.
 * Concurrent misses for one key share a single load (no stampede).
 */

const PREFIX = 'sonatelle:'

class Lru<V> {
  private map = new Map<string, { v: V; exp: number }>()
  private max: number
  private ttlMs: number
  constructor(max: number, ttlMs: number) {
    this.max = max
    this.ttlMs = ttlMs
  }
  get(k: string): V | undefined {
    const e = this.map.get(k)
    if (!e) return undefined
    if (e.exp < Date.now()) {
      this.map.delete(k)
      return undefined
    }
    this.map.delete(k)
    this.map.set(k, e)
    return e.v
  }
  set(k: string, v: V) {
    this.map.delete(k)
    this.map.set(k, { v, exp: Date.now() + this.ttlMs })
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!)
  }
  clear() {
    this.map.clear()
  }
}

class Breaker {
  private failures = 0
  private openUntil = 0
  private threshold = 5
  private coolMs = 15_000
  get open() {
    return Date.now() < this.openUntil
  }
  ok() {
    this.failures = 0
  }
  fail() {
    if (++this.failures >= this.threshold) {
      this.openUntil = Date.now() + this.coolMs
      this.failures = 0
      log.warn({ coolMs: this.coolMs }, 'redis circuit opened, using the database directly for a while')
    }
  }
}

export class Cache {
  readonly redis: Redis | null
  private l1: Lru<string>
  private breaker = new Breaker()
  private inflight = new Map<string, Promise<unknown>>()
  private ttlSec: number

  constructor(opts: { redisUrl: string | null; ttlSec: number; l1Size?: number }) {
    this.ttlSec = opts.ttlSec
    this.l1 = new Lru(opts.l1Size ?? 500, Math.min(opts.ttlSec, 60) * 1000)
    this.redis = opts.redisUrl
      ? new Redis(opts.redisUrl, {
          lazyConnect: false,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 0,
          commandTimeout: 150,
          connectTimeout: 2000,
          retryStrategy: (n) => Math.min(n * 500, 10_000),
        })
      : null
    this.redis?.on('error', (e) => log.debug({ err: e.message }, 'redis error'))
    this.redis?.on('ready', () => log.info('redis connected'))
  }

  get status(): 'up' | 'down' | 'disabled' {
    if (!this.redis) return 'disabled'
    return this.redis.status === 'ready' && !this.breaker.open ? 'up' : 'down'
  }

  private usable() {
    return !!this.redis && this.redis.status === 'ready' && !this.breaker.open
  }

  private async l2get(k: string): Promise<string | null> {
    if (!this.usable()) return null
    try {
      const v = await this.redis!.get(PREFIX + k)
      this.breaker.ok()
      return v
    } catch {
      this.breaker.fail()
      return null
    }
  }

  private l2set(k: string, v: string) {
    if (!this.usable()) return
    this.redis!.set(PREFIX + k, v, 'EX', this.ttlSec).then(
      () => this.breaker.ok(),
      () => this.breaker.fail(),
    )
  }

  /**
   * Read-through: L1, then Redis, then `load()`. A null from load is not
   * cached, so a missing record is looked up again next time.
   */
  async read<T>(key: string, load: () => T | null | Promise<T | null>): Promise<T | null> {
    const hit1 = this.l1.get(key)
    if (hit1 !== undefined) {
      inc('sonatelle_cache_requests_total', { tier: 'l1', result: 'hit' })
      return JSON.parse(hit1) as T
    }
    const pending = this.inflight.get(key)
    if (pending) return pending as Promise<T | null>

    const p = (async () => {
      const hit2 = await this.l2get(key)
      if (hit2 !== null) {
        inc('sonatelle_cache_requests_total', { tier: 'redis', result: 'hit' })
        this.l1.set(key, hit2)
        return JSON.parse(hit2) as T
      }
      inc('sonatelle_cache_requests_total', { tier: 'all', result: 'miss' })
      const value = await load()
      if (value !== null && value !== undefined) {
        const s = JSON.stringify(value)
        this.l1.set(key, s)
        this.l2set(key, s)
      }
      return value
    })()
    this.inflight.set(key, p)
    try {
      return await p
    } finally {
      this.inflight.delete(key)
    }
  }

  /** Drops L1 only. Used after a bulk import, where keys are rebuilt anyway. */
  resetLocal() {
    this.l1.clear()
  }

  async close() {
    await this.redis?.quit().catch(() => {})
  }
}
