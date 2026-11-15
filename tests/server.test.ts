import { mkdtempSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fromMarkdown, toMarkdown, toPlainText } from '../shared/markdown.ts'
import { Backups } from '../server/backup.ts'
import { Cache } from '../server/cache.ts'
import { copyDatabase, openPrimary } from '../server/db.ts'
import { EventBus } from '../server/events.ts'
import { Mirror } from '../server/mirror.ts'
import { AppError, Service } from '../server/service.ts'

let dir: string

function boot() {
  const opened = openPrimary({ primary: join(dir, 'p.db'), replica: join(dir, 'r.db'), snapshotDir: join(dir, 'snaps') })
  const cache = new Cache({ redisUrl: null, ttlSec: 60 })
  const bus = new EventBus(opened.db, null)
  const backups = new Backups(opened.db, { replica: join(dir, 'r.db'), dir: join(dir, 'snaps'), everyMin: 30, keepRecent: 3, keepDays: 2, replicaDelayMs: 10 })
  let svc!: Service
  const mirror = new Mirror({ dir: join(dir, 'mirror'), remote: null, delayMs: 10, enabled: false }, () => svc.everything())
  svc = new Service(opened.db, join(dir, 'r.db'), cache, bus, backups, mirror, { revisionsPerNote: 5, revisionEveryMs: 60_000 })
  return { opened, svc, backups, bus, cache }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sonatelle-test-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('markdown', () => {
  it('round-trips everything the editor can make', () => {
    const md = '## Heading\n\nSome **bold**, _italic_, ~~gone~~, ==marked==, `code` and [a link](https://example.com).\n\n- one\n- two\n\n1. first\n2. second\n\n- [x] done\n- [ ] todo\n\n> a quote\n\n---\n\n```ts\nconst x = 1\n```\n'
    const back = toMarkdown(fromMarkdown(md))
    expect(back).toBe(md)
    expect(toMarkdown(fromMarkdown(back))).toBe(back)
  })

  it('round-trips tables and images', () => {
    const md = '| Song | Tuning |\n| --- | --- |\n| Blackbird | Standard |\n| Song idea | Drop D |\n\n![a horse](./api/files/abc.png)\n'
    const doc = fromMarkdown(md)
    expect(doc.content?.map((n) => n.type)).toEqual(['table', 'image'])
    expect(toMarkdown(doc)).toBe(md)
  })

  it('keeps plain text one block per line', () => {
    expect(toPlainText(fromMarkdown('# A\n\nB\n\n- c\n- d'))).toBe('A\nB\nc\nd')
  })
})

describe('database recovery chain', () => {
  it('creates a new database when nothing exists', () => {
    const { opened } = boot()
    expect(opened.created).toBe(true)
    expect(opened.recoveredFrom).toBeNull()
  })

  it('restores a damaged primary from the replica and keeps the damaged file', async () => {
    const a = boot()
    a.svc.createNote({ title: 'Keep me', markdown: 'Precious words' }, 'test')
    await copyDatabase(a.opened.db, join(dir, 'r.db'))
    a.opened.db.close()

    writeFileSync(join(dir, 'p.db'), 'this is not a database at all, just garbage '.repeat(200))
    const b = boot()
    expect(b.opened.recoveredFrom).toBe(join(dir, 'r.db'))
    const lib = await b.svc.library()
    expect(lib.notes.map((n) => n.title)).toContain('Keep me')
    expect(readdirSync(dir).some((f) => f.startsWith('p.db.damaged-'))).toBe(true)
  })

  it('falls back to the newest snapshot when the replica is gone too', async () => {
    const a = boot()
    a.svc.createNote({ title: 'From snapshot' }, 'test')
    await a.backups.snapshot('test')
    a.opened.db.close()
    writeFileSync(join(dir, 'p.db'), 'garbage '.repeat(500))
    const b = boot()
    expect(b.opened.recoveredFrom).toMatch(/snaps/)
    expect((await b.svc.library()).notes[0].title).toBe('From snapshot')
  })
})

describe('service', () => {
  it('never serves stale data from the cache', async () => {
    const { svc } = boot()
    const n = svc.createNote({ title: 'v1' }, 'test')
    expect((await svc.note(n.id)).title).toBe('v1')
    expect((await svc.library()).notes[0].title).toBe('v1')
    svc.updateNote(n.id, { title: 'v2' }, 'test')
    expect((await svc.note(n.id)).title).toBe('v2')
    expect((await svc.library()).notes[0].title).toBe('v2')
  })

  it('works with Redis configured but unreachable', async () => {
    const opened = openPrimary({ primary: join(dir, 'p.db'), replica: join(dir, 'r.db'), snapshotDir: join(dir, 's') })
    const cache = new Cache({ redisUrl: 'redis://127.0.0.1:1', ttlSec: 60 })
    const bus = new EventBus(opened.db, cache.redis)
    const backups = new Backups(opened.db, { replica: join(dir, 'r.db'), dir: join(dir, 's'), everyMin: 30, keepRecent: 3, keepDays: 2, replicaDelayMs: 10 })
    let svc!: Service
    const mirror = new Mirror({ dir: join(dir, 'm'), remote: null, delayMs: 10, enabled: false }, () => svc.everything())
    svc = new Service(opened.db, join(dir, 'r.db'), cache, bus, backups, mirror, { revisionsPerNote: 5, revisionEveryMs: 60_000 })
    const n = svc.createNote({ title: 'offline cache' }, 'test')
    expect((await svc.note(n.id)).title).toBe('offline cache')
    expect(cache.status).toBe('down')
    expect(bus.unpublished()).toBeGreaterThan(0) // waits in the outbox for Redis
    await cache.close()
  })

  it('keeps history before an agent rewrites a note', () => {
    const { svc } = boot()
    const n = svc.createNote({ title: 'Song', markdown: 'my own words' }, 'web:abc')
    svc.updateNote(n.id, { content: fromMarkdown('the agent rewrote it') }, 'mcp')
    const revs = svc.revisions(n.id)
    expect(revs).toHaveLength(1)
    expect(revs[0].source).toBe('agent')
    const restored = svc.restoreRevision(n.id, revs[0].id, 'web:abc')
    expect(restored.text).toBe('my own words')
  })

  it('treats an edit from an older version as a conflict and keeps both', () => {
    const { svc } = boot()
    const n = svc.createNote({ title: 'Shared', markdown: 'base' }, 'web:a')
    svc.updateNote(n.id, { content: fromMarkdown('tab A'), baseVersion: 1 }, 'web:a')
    svc.updateNote(n.id, { content: fromMarkdown('tab B'), baseVersion: 1 }, 'web:b')
    expect(svc.revisions(n.id).some((r) => r.source === 'conflict')).toBe(true)
  })

  it('moves notes of a deleted project to the trash, never deletes them', async () => {
    const { svc } = boot()
    const p = svc.createProject({ name: 'Parent' }, 't')
    const c = svc.createProject({ name: 'Child', parentId: p.id }, 't')
    const n = svc.createNote({ title: 'inside', projectId: c.id }, 't')
    svc.deleteProject(p.id, 't')
    const lib = await svc.library()
    expect(lib.projects).toHaveLength(0)
    expect(lib.notes.find((x) => x.id === n.id)?.deletedAt).not.toBeNull()
    const back = svc.restoreNote(n.id, 't')
    expect(back.projectId).toBeNull()
  })

  it('refuses to put a project inside itself', () => {
    const { svc } = boot()
    const a = svc.createProject({ name: 'A' }, 't')
    const b = svc.createProject({ name: 'B', parentId: a.id }, 't')
    expect(() => svc.updateProject(a.id, { parentId: b.id }, 't')).toThrow(AppError)
  })

  it('finds notes with full-text search', async () => {
    const { svc } = boot()
    svc.createNote({ title: 'Legendary animals', markdown: 'The white bison at Lake Isabella' }, 't')
    svc.createNote({ title: 'Other', markdown: 'nothing here' }, 't')
    const hits = await svc.search('bison')
    expect(hits).toHaveLength(1)
    expect(hits[0].snippet).toContain('[[bison]]')
  })

  it('imports a browser backup without touching what is already there', async () => {
    const { svc } = boot()
    svc.createNote({ title: 'existing' }, 't')
    const r = await svc.importAll(
      {
        app: 'sonatelle',
        version: 1,
        projects: [{ id: 'p1', name: 'Old project', parentId: null }],
        notes: [{ id: 'n1', title: 'Old note', projectId: 'p1', deletedAt: null }],
        bodies: [{ id: 'n1', content: fromMarkdown('from the browser') }],
      },
      'merge',
      'import',
    )
    expect(r).toEqual({ projects: 1, notes: 1 })
    const lib = await svc.library()
    expect(lib.notes.map((n) => n.title).sort()).toEqual(['Old note', 'existing'])
    expect((await svc.note('n1')).text).toBe('from the browser')
  })

  it('records every change in the outbox, in order', () => {
    const { svc, opened } = boot()
    const n = svc.createNote({ title: 'a' }, 't')
    svc.trashNote(n.id, 't')
    svc.restoreNote(n.id, 't')
    const types = (opened.db.prepare('SELECT type FROM events ORDER BY seq').all() as { type: string }[]).map((r) => r.type)
    expect(types).toEqual(['note.created', 'note.trashed', 'note.restored'])
  })
})

describe('snapshots', () => {
  it('rotates old copies away', async () => {
    const { svc, backups } = boot()
    svc.createNote({ title: 'x' }, 't')
    for (let i = 0; i < 5; i++) {
      await backups.snapshot('t')
      await new Promise((r) => setTimeout(r, 1100))
    }
    expect(backups.list().length).toBeLessThanOrEqual(4) // 3 recent + 1 for today
    expect(existsSync(join(dir, 'snaps'))).toBe(true)
  }, 15_000)
})
