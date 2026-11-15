import { EventEmitter } from 'node:events'
import type { DatabaseSync } from 'node:sqlite'
import type { Redis } from 'ioredis'
import type { ChangeEvent } from '../shared/types.ts'
import * as repo from './repo.ts'
import { log } from './log.ts'
import { inc } from './metrics.ts'

/*
 * Change events, using the transactional outbox pattern.
 *
 * A write and its event row commit together in SQLite, so an event can't be
 * lost or invented. After commit the event goes to:
 *   - in-process listeners: live browser updates (SSE), the replica and the
 *     git mirror schedulers;
 *   - a Redis Stream (`sonatelle:events`), when Redis is configured, so other
 *     processes can follow along. Rows stay unpublished until Redis accepts
 *     them, and a retry loop drains them after an outage.
 *
 * Kafka was considered and left out on purpose: a broker cluster for one
 * person's notes adds a JVM and a lot of moving parts for no gain. Redis
 * Streams give the same append-only log with consumer groups. If Kafka is
 * ever wanted, it is one more sink in `drain()`.
 */

export const STREAM = 'sonatelle:events'

export function rowToEvent(r: Record<string, unknown>): ChangeEvent {
  return {
    seq: Number(r.seq),
    type: r.type as ChangeEvent['type'],
    entity: r.entity as ChangeEvent['entity'],
    entityId: r.entity_id as string,
    source: r.source as string,
    at: Number(r.created_at),
  }
}

export class EventBus extends EventEmitter {
  private timer: NodeJS.Timeout | null = null
  private draining = false
  streamStatus: 'up' | 'down' | 'disabled'
  private db: DatabaseSync
  private redis: Redis | null

  constructor(db: DatabaseSync, redis: Redis | null) {
    super()
    this.db = db
    this.redis = redis
    this.setMaxListeners(1000)
    this.streamStatus = redis ? 'down' : 'disabled'
  }

  /** Called right after a commit with the events it wrote. */
  emitLocal(events: ChangeEvent[]) {
    for (const e of events) this.emit('change', e)
    this.drainSoon()
  }

  start() {
    this.timer = setInterval(() => this.drain(), 5_000)
    this.timer.unref()
    this.drain()
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
  }

  unpublished(): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM events WHERE published = 0').get() as { n: number }).n)
  }

  private drainSoon() {
    setImmediate(() => this.drain())
  }

  async drain() {
    if (this.draining) return
    this.draining = true
    try {
      const rows = repo.unpublishedEvents(this.db)
      if (!rows.length) return
      const seqs = rows.map((r) => Number(r.seq))
      if (this.redis) {
        if (this.redis.status !== 'ready') {
          this.streamStatus = 'down'
          return
        }
        const pipe = this.redis.pipeline()
        for (const r of rows) {
          const e = rowToEvent(r)
          pipe.xadd(STREAM, 'MAXLEN', '~', '10000', '*', 'seq', String(e.seq), 'type', e.type, 'entity', e.entity, 'id', e.entityId, 'source', e.source, 'at', String(e.at))
        }
        const res = await pipe.exec()
        if (res?.some(([err]) => err)) throw new Error('xadd failed')
        this.streamStatus = 'up'
        inc('sonatelle_events_published_total', { sink: 'redis_stream' }, rows.length)
      }
      repo.markPublished(this.db, seqs)
      if (Math.max(...seqs) % 500 < rows.length) repo.pruneEvents(this.db)
    } catch (e) {
      this.streamStatus = 'down'
      log.warn({ err: (e as Error).message }, 'event publish failed, will retry')
    } finally {
      this.draining = false
    }
  }
}
