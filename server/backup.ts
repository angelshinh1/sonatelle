import { mkdirSync, rmSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { copyDatabase, newestSnapshots } from './db.ts'
import { log } from './log.ts'
import { gauge } from './metrics.ts'

/*
 * Backup option 1: SQLite snapshots.
 *
 * A consistent copy of the whole database, taken online, checked, then kept
 * under a rotation: the newest N copies plus one per day for D days. Point
 * BACKUP_DIR at a synced folder (Dropbox, Drive, a NAS) and the copies leave
 * the machine too. Restore with `npm run restore -- <file>`.
 *
 * The replica (used as a live read fallback) is refreshed here as well.
 */

const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)

export class Backups {
  private dirty = false
  private replicaTimer: NodeJS.Timeout | null = null
  private snapTimer: NodeJS.Timeout | null = null
  replicaStatus: 'ok' | 'stale' | 'failed' = 'stale'
  lastSnapshot: number | null = null
  private db: DatabaseSync
  private opts: { replica: string; dir: string; everyMin: number; keepRecent: number; keepDays: number; replicaDelayMs: number }

  constructor(db: DatabaseSync, opts: Backups['opts']) {
    this.db = db
    this.opts = opts
    mkdirSync(opts.dir, { recursive: true })
    const newest = newestSnapshots(opts.dir)[0]
    this.lastSnapshot = newest ? statSync(newest).mtimeMs : null
  }

  start() {
    this.syncReplica()
    this.snapTimer = setInterval(() => this.dirty && this.snapshot('scheduled'), this.opts.everyMin * 60_000)
    this.snapTimer.unref()
    // First run of the day or after a long gap: take one now.
    if (!this.lastSnapshot || Date.now() - this.lastSnapshot > this.opts.everyMin * 60_000) this.snapshot('startup')
  }

  stop() {
    if (this.snapTimer) clearInterval(this.snapTimer)
    if (this.replicaTimer) clearTimeout(this.replicaTimer)
  }

  get isDirty() {
    return this.dirty
  }

  /** Call after every committed write. */
  touched() {
    this.dirty = true
    this.replicaStatus = 'stale'
    if (this.replicaTimer) clearTimeout(this.replicaTimer)
    this.replicaTimer = setTimeout(() => this.syncReplica(), this.opts.replicaDelayMs)
  }

  async syncReplica() {
    try {
      await copyDatabase(this.db, this.opts.replica)
      this.replicaStatus = 'ok'
    } catch (e) {
      this.replicaStatus = 'failed'
      log.error({ err: e }, 'replica refresh failed')
    }
  }

  async snapshot(reason: string): Promise<string | null> {
    const dest = join(this.opts.dir, `sonatelle-${stamp()}.db`)
    try {
      await copyDatabase(this.db, dest)
      this.dirty = false
      this.lastSnapshot = Date.now()
      gauge('sonatelle_backup_last_success_seconds', Math.floor(Date.now() / 1000), { kind: 'snapshot' })
      log.info({ dest, reason }, 'snapshot written')
      this.rotate()
      return dest
    } catch (e) {
      log.error({ err: e, reason }, 'snapshot failed')
      return null
    }
  }

  list() {
    return newestSnapshots(this.opts.dir).map((p) => ({ file: basename(p), bytes: statSync(p).size, at: statSync(p).mtimeMs }))
  }

  private rotate() {
    const all = newestSnapshots(this.opts.dir)
    const keep = new Set(all.slice(0, this.opts.keepRecent))
    const days = new Set<string>()
    const cutoff = Date.now() - this.opts.keepDays * 86_400_000
    for (const p of all) {
      const at = statSync(p).mtimeMs
      const day = new Date(at).toISOString().slice(0, 10)
      if (at >= cutoff && !days.has(day)) {
        days.add(day)
        keep.add(p)
      }
    }
    for (const p of all) if (!keep.has(p)) rmSync(p, { force: true })
  }
}
