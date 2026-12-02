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

  it('keeps a dragged note order without touching when it was edited', async () => {
    const { svc } = boot()
    const n = svc.createNote({ title: 'a' }, 'test')
    expect(n.position).toBeUndefined()
    svc.updateNote(n.id, { position: 1.5 }, 'test')
    const meta = (await svc.library()).notes[0]
    expect(meta.position).toBe(1.5)
    expect(meta.updatedAt).toBe(n.updatedAt)
    // An export carries it, and a full re-import (library wiped first) keeps it.
    const file = JSON.parse(JSON.stringify(svc.exportAll()))
    await svc.importAll(file, 'replace', 'test')
    expect((await svc.library()).notes.find((x) => x.id === n.id)?.position).toBe(1.5)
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

describe('tags and links', () => {
  it('stores tags, cleans them, and keeps tag colours', async () => {
    const { svc } = boot()
    const n = svc.createNote({ title: 'a', tags: ['#Uni', 'uni', ' ml ', ''] }, 't')
    expect(n.tags).toEqual(['Uni', 'ml'])
    svc.updateNote(n.id, { tags: ['ml'] }, 't')
    svc.setTagColor('ml', '#dbeddb', 't')
    const lib = await svc.library()
    expect(lib.notes[0].tags).toEqual(['ml'])
    expect(lib.tagColors).toEqual({ ml: '#dbeddb' })
    expect(() => svc.setTagColor('ml', 'url(javascript:x)', 't')).toThrow(AppError)
    const exp = svc.exportAll()
    expect(exp.tags).toEqual([{ name: 'ml', color: '#dbeddb' }])
  })

  it('finds backlinks', async () => {
    const { svc } = boot()
    const target = svc.createNote({ title: 'Target' }, 't')
    const from = svc.createNote({ title: 'From', markdown: `See [Target](sonatelle:note/${target.id}).` }, 't')
    svc.createNote({ title: 'Unrelated', markdown: 'nothing' }, 't')
    expect((await svc.backlinks(target.id)).map((n) => n.id)).toEqual([from.id])
    svc.trashNote(from.id, 't')
    expect(await svc.backlinks(target.id)).toEqual([])
  })
})

describe('pdf', () => {
  it('validates options and says clearly when Chromium is missing', async () => {
    const { PdfOptions, renderPdf } = await import('../server/pdf.ts')
    expect(PdfOptions.parse({})).toMatchObject({ paper: 'A4', margins: 'normal', title: true })
    expect(() => PdfOptions.parse({ paper: 'A3' })).toThrow()
    const note = { id: 'x', title: 'T', content: null, tags: [] } as never
    await expect(renderPdf({ chromiumPath: '/nowhere/chromium', port: 1 } as never, note, PdfOptions.parse({}))).rejects.toMatchObject({ status: 503 })
  })
})

describe('migrations', () => {
  it('turns agent-written quote callouts into callouts and keeps the old version in history', async () => {
    const { svc, opened } = boot()
    const n = svc.createNote({ title: 'Session', markdown: '> **Exam scope**\n>\n> Not in the exam.\n\n> A real quote.' }, 'mcp')
    // Pretend this database predates the migration.
    opened.db.exec('PRAGMA user_version = 2')
    opened.db.close()
    const again = boot()
    const note = await again.svc.note(n.id)
    expect(note.content!.content!.map((b) => b.type)).toEqual(['callout', 'blockquote'])
    expect(note.text).toContain('Not in the exam.')
    expect(again.svc.revisions(n.id)[0].source).toBe('upgrade')
  })
})

describe('mcp', () => {
  it('reads, writes and appends rich Markdown through the real protocol', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
    const { buildMcpServer } = await import('../server/mcp.ts')
    const { svc } = boot()
    const server = buildMcpServer(svc, { version: 'test' } as never)
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 't', version: '1' })
    await client.connect(b)
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
      expect(r.isError).toBeFalsy()
      return r.content[0].text
    }

    const md = '> [!TIP]\n> Use $e^{i\\pi} + 1 = 0$.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\n<u>under</u> and <span style="color: #e03e3e">red</span>'
    const created = JSON.parse(await call('create_note', { title: 'Maths', markdown: md, tags: ['uni'] }))
    const id = created.created.id
    const note = await svc.note(id)
    expect(note.content!.content!.map((x) => x.type)).toEqual(['callout', 'blockMath', 'paragraph'])
    expect(note.tags).toEqual(['uni'])

    await call('update_note', { id, append_markdown: '- [ ] later' })
    const read = await call('get_note', { id })
    expect(read).toContain('tags: uni')
    expect(read).toContain(md)
    expect(read).toContain('- [ ] later')

    const listed = JSON.parse(await call('list_notes', { tag: 'UNI' }))
    expect(listed.map((n: { id: string }) => n.id)).toEqual([id])
    expect(JSON.parse(await call('list_tags', {}))).toEqual([{ name: 'uni', notes: 1 }])
    expect(JSON.parse(await call('search_notes', { query: 'later', tag: 'uni' }))).toHaveLength(1)
    expect(JSON.parse(await call('search_notes', { query: 'later', tag: 'other' }))).toHaveLength(0)
    const revs = JSON.parse(await call('list_revisions', { id }))
    expect(revs[0].reason).toBe('agent')
    expect(await call('get_revision', { revisionId: revs[0].revisionId })).toContain(md)
    await call('restore_revision', { id, revisionId: revs[0].revisionId })
    expect(await call('get_note', { id })).not.toContain('later')

    await client.close()
  })
})

describe('link previews', () => {
  it('refuses private addresses and reads page metadata', async () => {
    const { isPrivate, parseMeta, unfurl } = await import('../server/unfurl.ts')
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.4', '172.20.0.1', '169.254.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '100.100.1.1']) expect(isPrivate(ip)).toBe(true)
    expect(isPrivate('93.184.216.34')).toBe(false)
    await expect(unfurl('http://127.0.0.1:8787/')).rejects.toThrow()
    await expect(unfurl('file:///etc/passwd')).rejects.toThrow()
    const m = parseMeta('<head><title>Plain &amp; simple</title><meta property="og:description" content="A &quot;page&quot;"><meta property="og:image" content="/i.png"></head>', 'https://example.com/a')
    expect(m).toEqual({ title: 'Plain & simple', description: 'A "page"', image: 'https://example.com/i.png' })
  })
})

describe('export and import', () => {
  it('carries rich content, tags and tag colours into a fresh library', async () => {
    const { svc } = boot()
    const md = '> [!TIP]\n> Use $x^2$.\n\n<!-- sonatelle {"width":300,"align":"right"} -->\n![a](./api/files/abc.png "cap")\n\n<details>\n<summary>More</summary>\n\nInside\n\n</details>\n'
    const n = svc.createNote({ title: 'Rich', markdown: md, tags: ['uni'] }, 't')
    svc.setTagColor('uni', '#448361', 't')
    const dump = JSON.parse(JSON.stringify(svc.exportAll()))
    dir = mkdtempSync(join(tmpdir(), 'sonatelle-test-'))
    const other = boot().svc
    await other.importAll(dump, 'merge', 'import')
    const back = await other.note(n.id)
    expect(back.content).toEqual(n.content)
    expect(back.tags).toEqual(['uni'])
    expect((await other.library()).tagColors).toEqual({ uni: '#448361' })
    expect(toMarkdown(back.content)).toBe(md)
  })
})
