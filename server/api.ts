import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Hono, type Context } from 'hono'
import { setCookie, deleteCookie } from 'hono/cookie'
import { streamSSE } from 'hono/streaming'
import { bodyLimit } from 'hono/body-limit'
import { z, ZodError } from 'zod'
import type { DocNode } from '../shared/markdown.ts'
import type { Health } from '../shared/types.ts'
import { PdfOptions, renderPdf } from './pdf.ts'
import { checkToken, isAuthed, requireAuth, sessionValue, SESSION_COOKIE } from './auth.ts'
import type { Backups } from './backup.ts'
import type { Cache } from './cache.ts'
import type { Config } from './config.ts'
import { rowToEvent, type EventBus } from './events.ts'
import { rateLimit } from './limits.ts'
import { unfurl } from './unfurl.ts'
import { log } from './log.ts'
import { inc, render } from './metrics.ts'
import type { Mirror } from './mirror.ts'
import * as repo from './repo.ts'
import { AppError, type Service } from './service.ts'

export interface Deps {
  config: Config
  service: Service
  cache: Cache
  bus: EventBus
  backups: Backups
  mirror: Mirror
  recoveredFrom: string | null
}

/* Request bodies. Content is the editor's JSON tree; checked for shape, not deeply. */
const doc = z.custom<DocNode>((v) => !!v && typeof v === 'object' && (v as DocNode).type === 'doc', 'content must be an editor document')
const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/)

const tags = z.array(z.string().max(60)).max(30)

const ProjectCreate = z.object({
  id: id.optional(),
  name: z.string().min(1).max(200),
  description: z.string().max(4000).optional(),
  parentId: id.nullable().optional(),
  starred: z.boolean().optional(),
})
const ProjectPatch = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(4000).optional(),
  parentId: id.nullable().optional(),
  starred: z.boolean().optional(),
})
const NoteCreate = z.object({
  id: id.optional(),
  title: z.string().max(400).optional(),
  content: doc.nullable().optional(),
  markdown: z.string().max(2_000_000).optional(),
  projectId: id.nullable().optional(),
  starred: z.boolean().optional(),
  important: z.boolean().optional(),
  tags: tags.optional(),
})
const NotePatch = z.object({
  title: z.string().max(400).optional(),
  content: doc.nullable().optional(),
  projectId: id.nullable().optional(),
  starred: z.boolean().optional(),
  important: z.boolean().optional(),
  tags: tags.optional(),
  baseVersion: z.number().int().optional(),
})

/** Who made a change: the browser tab's id, or the kind of client. */
const sourceOf = (c: Context) => {
  const cid = c.req.header('x-client-id')
  return cid && /^[A-Za-z0-9_-]{4,64}$/.test(cid) ? `web:${cid}` : 'api'
}

export function apiRoutes(d: Deps) {
  const { service: svc, config } = d
  const api = new Hono()

  api.onError((err, c) => {
    if (err instanceof AppError) return c.json({ error: err.message }, err.status as 400)
    if (err instanceof ZodError) return c.json({ error: 'Invalid request', issues: err.issues.slice(0, 5) }, 400)
    if (err instanceof SyntaxError) return c.json({ error: 'Invalid JSON' }, 400)
    log.error({ err, path: c.req.path }, 'request failed')
    return c.json({ error: 'Something went wrong on the server' }, 500)
  })

  /* Public: liveness and the unlock handshake ---------------------- */

  api.get('/health/live', (c) => c.json({ ok: true }))

  api.get('/session', (c) => c.json({ required: !!config.token, ok: isAuthed(c, config.token) }))

  const unlockLimit = rateLimit({ perSec: 0.1, burst: 5, key: (c) => 'unlock:' + (c.req.header('x-forwarded-for') ?? 'local') })
  api.post('/session', unlockLimit, async (c) => {
    if (!config.token) return c.body(null, 204)
    const { token } = z.object({ token: z.string().max(500) }).parse(await c.req.json())
    if (!checkToken(token, config.token)) return c.json({ error: 'That token is not right' }, 401)
    const https = c.req.header('x-forwarded-proto') === 'https' || c.req.url.startsWith('https:')
    setCookie(c, SESSION_COOKIE, sessionValue(config.token), {
      httpOnly: true,
      sameSite: 'Strict',
      secure: https,
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    })
    return c.body(null, 204)
  })
  api.delete('/session', (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.body(null, 204)
  })

  /* Everything below needs the token, when one is set -------------- */

  api.use('*', requireAuth(config.token))
  api.use('*', async (c, next) => {
    const max = c.req.path.endsWith('/uploads') ? 10 * 1024 * 1024 : config.bodyLimitBytes
    return bodyLimit({ maxSize: max, onError: (cc) => cc.json({ error: 'That is too big to save in one go' }, 413) })(c, next)
  })
  api.use(
    '*',
    rateLimit({
      perSec: config.writeRatePerSec,
      burst: config.writeRatePerSec * 2,
      key: (c) => c.req.header('x-client-id') ?? c.req.header('x-forwarded-for') ?? 'local',
      only: (m) => m !== 'GET' && m !== 'HEAD',
    }),
  )

  api.get('/health', (c) => {
    const h: Health = {
      status: 'ok',
      version: config.version,
      db: { primary: 'ok', replica: d.backups.replicaStatus, recoveredFrom: d.recoveredFrom },
      cache: { l1: 'ok', redis: d.cache.status },
      events: { redisStream: d.bus.streamStatus, unpublished: d.bus.unpublished() },
      backups: {
        snapshots: { last: d.backups.lastSnapshot, count: d.backups.list().length, dir: config.snapshotDir },
        mirror: { last: d.mirror.lastRun, enabled: d.mirror.enabled, remote: !!config.mirrorRemote, lastError: d.mirror.lastError },
      },
    }
    try {
      svc.db.prepare('SELECT 1').get()
    } catch {
      h.db.primary = 'failed'
    }
    if (h.db.primary !== 'ok' || h.db.replica === 'failed' || (d.cache.redis && h.cache.redis === 'down') || h.backups.mirror.lastError) h.status = 'degraded'
    return c.json(h)
  })

  /* Library ------------------------------------------------------- */

  api.get('/library', async (c) => c.json(await svc.library()))

  api.get('/search', async (c) => {
    const q = (c.req.query('q') ?? '').slice(0, 200)
    return c.json(q.trim() ? await svc.search(q, Math.min(50, Number(c.req.query('limit')) || 30)) : [])
  })

  /* Projects ------------------------------------------------------ */

  api.post('/projects', async (c) => c.json(svc.createProject(ProjectCreate.parse(await c.req.json()), sourceOf(c)), 201))
  api.get('/projects/:id', async (c) => c.json(await svc.project(c.req.param('id'))))
  api.patch('/projects/:id', async (c) => c.json(svc.updateProject(c.req.param('id'), ProjectPatch.parse(await c.req.json()), sourceOf(c))))
  api.delete('/projects/:id', (c) => c.json(svc.deleteProject(c.req.param('id'), sourceOf(c))))

  /* Notes --------------------------------------------------------- */

  api.post('/notes', async (c) => c.json(svc.createNote(NoteCreate.parse(await c.req.json()), sourceOf(c)), 201))
  api.get('/notes/:id', async (c) => c.json(await svc.note(c.req.param('id'))))
  api.post('/notes/:id/pdf', async (c) => {
    const opts = PdfOptions.parse(await c.req.json())
    const note = await svc.note(c.req.param('id'))
    const pdf = await renderPdf(config, note, opts)
    const name = (note.title || 'Untitled').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 120) || 'Untitled'
    c.header('Content-Type', 'application/pdf')
    c.header('Content-Disposition', `attachment; filename="note.pdf"; filename*=UTF-8''${encodeURIComponent(name)}.pdf`)
    return c.body(pdf as Uint8Array<ArrayBuffer>)
  })
  api.patch('/notes/:id', async (c) => c.json(svc.updateNote(c.req.param('id'), NotePatch.parse(await c.req.json()), sourceOf(c))))
  api.post('/notes/:id/trash', (c) => c.json(svc.trashNote(c.req.param('id'), sourceOf(c))))
  api.post('/notes/:id/restore', (c) => c.json(svc.restoreNote(c.req.param('id'), sourceOf(c))))
  api.delete('/notes/:id', (c) => {
    svc.deleteNote(c.req.param('id'), sourceOf(c))
    return c.body(null, 204)
  })
  api.delete('/trash', (c) => c.json({ deleted: svc.emptyTrash(sourceOf(c)) }))

  api.get('/notes/:id/backlinks', async (c) => c.json(await svc.backlinks(c.req.param('id'))))
  api.put('/tags/:name', async (c) => {
    const { color } = z.object({ color: z.string().max(40).nullable() }).parse(await c.req.json())
    svc.setTagColor(decodeURIComponent(c.req.param('name')), color, sourceOf(c))
    return c.body(null, 204)
  })

  api.put('/glossary/:term', async (c) => {
    const { definition } = z.object({ definition: z.string().max(2000).nullable() }).parse(await c.req.json())
    svc.setGlossaryTerm(decodeURIComponent(c.req.param('term')), definition, sourceOf(c))
    return c.body(null, 204)
  })

  api.get('/notes/:id/revisions', (c) => c.json(svc.revisions(c.req.param('id'))))
  api.get('/revisions/:rid', (c) => c.json(svc.revision(Number(c.req.param('rid')))))
  api.post('/notes/:id/revisions/:rid/restore', (c) => c.json(svc.restoreRevision(c.req.param('id'), Number(c.req.param('rid')), sourceOf(c))))

  /* Images ------------------------------------------------------- */

  // Stored by content hash, so the same image is kept once. SVG is refused:
  // it can carry script.
  const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif' }
  api.post('/uploads', async (c) => {
    const ext = TYPES[(c.req.header('content-type') ?? '').split(';')[0].trim()]
    if (!ext) throw new AppError(415, 'Only PNG, JPEG, GIF, WebP and AVIF images')
    const buf = Buffer.from(await c.req.arrayBuffer())
    if (!buf.length) throw new AppError(400, 'Empty file')
    const name = createHash('sha256').update(buf).digest('hex').slice(0, 32) + '.' + ext
    mkdirSync(config.uploadsDir, { recursive: true })
    const file = join(config.uploadsDir, name)
    if (!existsSync(file)) writeFileSync(file, buf)
    d.mirror.touched()
    return c.json({ url: `./api/files/${name}` }, 201)
  })
  api.get('/files/:name', (c) => {
    const name = c.req.param('name')
    const m = /^[a-f0-9]{32}\.(png|jpg|gif|webp|avif)$/.exec(name)
    const file = join(config.uploadsDir, name)
    if (!m || !existsSync(file)) throw new AppError(404, 'Image not found')
    const type = Object.entries(TYPES).find(([, e]) => e === m[1])![0]
    return c.body(readFileSync(file), 200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000, immutable' })
  })

  /* Link previews for bookmarks ---------------------------------- */

  api.get('/unfurl', async (c) => {
    const url = c.req.query('url') ?? ''
    try {
      return c.json(await unfurl(url))
    } catch (e) {
      throw new AppError(400, (e as Error).message || 'Could not read that page')
    }
  })

  /* Backups ------------------------------------------------------- */

  api.get('/export', (c) => {
    c.header('Content-Disposition', `attachment; filename="sonatelle-${new Date().toISOString().slice(0, 10)}.json"`)
    return c.json(svc.exportAll())
  })
  api.post('/import', async (c) => {
    const mode = c.req.query('mode') === 'replace' ? 'replace' : 'merge'
    return c.json(await svc.importAll(await c.req.json(), mode, sourceOf(c)))
  })
  api.get('/backups', (c) =>
    c.json({
      snapshots: d.backups.list(),
      snapshotDir: config.snapshotDir,
      mirror: { enabled: d.mirror.enabled, dir: config.mirrorDir, remote: config.mirrorRemote ? 'configured' : null, last: d.mirror.lastRun, lastError: d.mirror.lastError },
    }),
  )
  api.post('/backups/snapshot', async (c) => {
    const file = await d.backups.snapshot('manual')
    if (!file) throw new AppError(500, 'Snapshot failed, see the server log')
    return c.json({ file })
  })
  api.post('/backups/mirror', async (c) => {
    await d.mirror.flush()
    return c.json({ last: d.mirror.lastRun, lastError: d.mirror.lastError })
  })

  /* Live changes (Server-Sent Events) ----------------------------- */

  api.get('/events', (c) =>
    streamSSE(c, async (stream) => {
      const from = Number(c.req.header('last-event-id') ?? c.req.query('after') ?? NaN)
      const send = (e: ReturnType<typeof rowToEvent>) => stream.writeSSE({ id: String(e.seq), event: 'change', data: JSON.stringify(e) })
      const queue: ReturnType<typeof rowToEvent>[] = []
      let ready = false
      const onChange = (e: ReturnType<typeof rowToEvent>) => (ready ? send(e) : queue.push(e))
      d.bus.on('change', onChange)

      if (Number.isFinite(from)) {
        const rows = repo.eventsAfter(svc.db, from, 2000)
        const oldest = Number((svc.db.prepare('SELECT COALESCE(MIN(seq), 0) AS s FROM events').get() as { s: number }).s)
        if (rows.length === 2000 || (from > 0 && from < oldest - 1)) await stream.writeSSE({ event: 'resync', data: '{}' })
        else for (const r of rows) await send(rowToEvent(r))
      } else {
        await stream.writeSSE({ event: 'hello', data: JSON.stringify({ seq: svc.currentSeq }) })
      }
      ready = true
      for (const e of queue) await send(e)

      const ping = setInterval(() => stream.writeSSE({ event: 'ping', data: '' }).catch(() => {}), 25_000)
      await new Promise<void>((resolve) => stream.onAbort(resolve))
      clearInterval(ping)
      d.bus.off('change', onChange)
    }),
  )

  return api
}

export function metricsRoute(token: string | null) {
  const app = new Hono()
  app.get('/', requireAuth(token), (c) => c.text(render(), 200, { 'Content-Type': 'text/plain; version=0.0.4' }))
  return app
}

export function countRequests(): Parameters<Hono['use']>[1] {
  return async (c, next) => {
    await next()
    const route = c.req.routePath || c.req.path
    inc('sonatelle_http_requests_total', { route, method: c.req.method, status: c.res.status })
  }
}
