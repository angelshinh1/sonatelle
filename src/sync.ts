import Dexie, { type EntityTable } from 'dexie'
import { create } from 'zustand'
import type { DocNode } from '../shared/markdown.ts'
import type { ChangeEvent, Library, Note, NoteMeta, Project } from '../shared/types.ts'
import { api, ApiError, clientId, OfflineError } from './api'

/*
 * The browser side of the data.
 *
 * The server is the source of truth. The browser keeps:
 *   - the last library it saw, so the app opens instantly and works offline;
 *   - an outbox of changes not yet confirmed by the server, saved in
 *     IndexedDB, so nothing typed is lost if the server or network blips.
 *
 * Every change is applied to the screen at once, queued, and sent in order.
 * When a fresh library arrives, changes still in the queue are replayed on
 * top of it, so the screen never jumps back. Live updates (another tab, an
 * agent over MCP) arrive over Server-Sent Events.
 */

/* ------------------------------------------------------------------ */
/* Local cache in IndexedDB                                            */
/* ------------------------------------------------------------------ */

export type Op =
  | { kind: 'createNote'; note: Pick<NoteMeta, 'id' | 'projectId' | 'starred' | 'important'> & { title: string; createdAt: number; tags?: string[] } }
  | { kind: 'patchNote'; id: string; patch: Partial<Pick<NoteMeta, 'title' | 'projectId' | 'starred' | 'important' | 'tags'>> }
  | { kind: 'setTagColor'; name: string; color: string | null }
  | { kind: 'setGlossary'; term: string; definition: string | null }
  | { kind: 'saveBody'; id: string; title?: string; content: DocNode; text: string; baseVersion?: number }
  | { kind: 'trashNote'; id: string }
  | { kind: 'restoreNote'; id: string }
  | { kind: 'deleteNote'; id: string }
  | { kind: 'emptyTrash' }
  | { kind: 'createProject'; project: Pick<Project, 'id' | 'name' | 'parentId' | 'description'> }
  | { kind: 'patchProject'; id: string; patch: Partial<Pick<Project, 'name' | 'description' | 'parentId' | 'starred'>> }
  | { kind: 'deleteProject'; id: string }

interface QueuedOp {
  qid?: number
  op: Op
  at: number
}

const local = new Dexie('sonatelle-cache') as Dexie & {
  kv: EntityTable<{ key: string; value: unknown }, 'key'>
  outbox: EntityTable<QueuedOp, 'qid'>
  bodies: EntityTable<Note, 'id'>
}
local.version(1).stores({ kv: 'key', outbox: '++qid', bodies: 'id' })

/* ------------------------------------------------------------------ */
/* Applying changes locally                                            */
/* ------------------------------------------------------------------ */

interface Data {
  seq: number
  projects: Project[]
  notes: NoteMeta[]
  tagColors: Record<string, string>
  glossary: Record<string, string>
}

function subtree(projects: Project[], root: string) {
  const ids = new Set([root])
  let grew = true
  while (grew) {
    grew = false
    for (const p of projects)
      if (p.parentId && ids.has(p.parentId) && !ids.has(p.id)) {
        ids.add(p.id)
        grew = true
      }
  }
  return ids
}

const words = (t: string) => t.trim().match(/\S+/g)?.length ?? 0

/** What a change looks like on screen before the server confirms it. */
export function applyOp(d: Data, op: Op): Data {
  const now = Date.now()
  const notes = (fn: (n: NoteMeta) => NoteMeta) => ({ ...d, notes: d.notes.map(fn) })
  switch (op.kind) {
    case 'createNote':
      if (d.notes.some((n) => n.id === op.note.id)) return d
      return {
        ...d,
        notes: [
          { tags: [], ...op.note, excerpt: '', words: 0, updatedAt: op.note.createdAt, deletedAt: null, version: 0 },
          ...d.notes,
        ],
      }
    case 'patchNote':
      return notes((n) => (n.id === op.id ? { ...n, ...op.patch, updatedAt: 'title' in op.patch || 'projectId' in op.patch ? now : n.updatedAt } : n))
    case 'saveBody':
      return notes((n) =>
        n.id === op.id
          ? { ...n, title: op.title ?? n.title, excerpt: op.text.replace(/\s+/g, ' ').trim().slice(0, 240), words: words(op.text), updatedAt: now }
          : n,
      )
    case 'trashNote':
      return notes((n) => (n.id === op.id ? { ...n, deletedAt: now } : n))
    case 'restoreNote':
      return notes((n) => (n.id === op.id ? { ...n, deletedAt: null, projectId: n.projectId && d.projects.some((p) => p.id === n.projectId) ? n.projectId : null } : n))
    case 'deleteNote':
      return { ...d, notes: d.notes.filter((n) => n.id !== op.id) }
    case 'emptyTrash':
      return { ...d, notes: d.notes.filter((n) => n.deletedAt === null) }
    case 'createProject':
      if (d.projects.some((p) => p.id === op.project.id)) return d
      return { ...d, projects: [...d.projects, { ...op.project, starred: false, createdAt: now, updatedAt: now, version: 0 }] }
    case 'setTagColor': {
      const tagColors = { ...d.tagColors }
      if (op.color) tagColors[op.name.toLowerCase()] = op.color
      else delete tagColors[op.name.toLowerCase()]
      return { ...d, tagColors }
    }
    case 'setGlossary': {
      const k = op.term.toLowerCase()
      const glossary = Object.fromEntries(Object.entries(d.glossary).filter(([t]) => t.toLowerCase() !== k))
      if (op.definition) glossary[op.term] = op.definition
      return { ...d, glossary }
    }
    case 'patchProject':
      return { ...d, projects: d.projects.map((p) => (p.id === op.id ? { ...p, ...op.patch, updatedAt: now } : p)) }
    case 'deleteProject': {
      const ids = subtree(d.projects, op.id)
      return {
        projects: d.projects.filter((p) => !ids.has(p.id)),
        notes: d.notes.map((n) => (n.projectId && ids.has(n.projectId) && n.deletedAt === null ? { ...n, deletedAt: now } : n)),
        seq: d.seq,
        tagColors: d.tagColors,
        glossary: d.glossary,
      }
    }
  }
}

function request(op: Op): [string, string, unknown?] {
  switch (op.kind) {
    case 'createNote':
      return ['POST', '/notes', op.note]
    case 'patchNote':
      return ['PATCH', `/notes/${op.id}`, op.patch]
    case 'saveBody':
      return ['PATCH', `/notes/${op.id}`, { content: op.content, ...(op.title !== undefined ? { title: op.title } : {}), baseVersion: op.baseVersion }]
    case 'trashNote':
      return ['POST', `/notes/${op.id}/trash`]
    case 'restoreNote':
      return ['POST', `/notes/${op.id}/restore`]
    case 'deleteNote':
      return ['DELETE', `/notes/${op.id}`]
    case 'emptyTrash':
      return ['DELETE', '/trash']
    case 'createProject':
      return ['POST', '/projects', op.project]
    case 'patchProject':
      return ['PATCH', `/projects/${op.id}`, op.patch]
    case 'setGlossary':
      return ['PUT', `/glossary/${encodeURIComponent(op.term)}`, { definition: op.definition }]
    case 'setTagColor':
      return ['PUT', `/tags/${encodeURIComponent(op.name)}`, { color: op.color }]
    case 'deleteProject':
      return ['DELETE', `/projects/${op.id}`]
  }
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

export type Status = 'loading' | 'online' | 'offline' | 'locked'

interface SyncState extends Data {
  ready: boolean
  status: Status
  pending: number
  lastError: string | null
}

export const useSync = create<SyncState>(() => ({
  ready: false,
  status: 'loading',
  pending: 0,
  lastError: null,
  seq: 0,
  projects: [],
  notes: [],
  tagColors: {},
  glossary: {},
}))

let server: Data = { seq: 0, projects: [], notes: [], tagColors: {}, glossary: {} }
let queue: QueuedOp[] = []
/** Resolves once a queued change is safely in IndexedDB. */
const saved = new WeakMap<QueuedOp, Promise<number | undefined>>()

function recompute() {
  const d = queue.reduce((acc, q) => applyOp(acc, q.op), server)
  useSync.setState({ ...d, pending: queue.length })
}

/** Fired with a change event that came from somewhere else (another tab, an agent). */
export const remote = new EventTarget()

/* ------------------------------------------------------------------ */
/* Fetching                                                            */
/* ------------------------------------------------------------------ */

let fetching: Promise<void> | null = null

export function refresh(): Promise<void> {
  if (fetching) return fetching
  fetching = (async () => {
    try {
      const lib = await api<Library>('GET', '/library')
      // An older server sends no tags; treat that as none.
      server = { ...lib, tagColors: lib.tagColors ?? {}, glossary: lib.glossary ?? {}, notes: lib.notes.map((n) => ({ ...n, tags: n.tags ?? [] })) }
      useSync.setState({ status: 'online', ready: true, lastError: null })
      recompute()
      local.kv.put({ key: 'library', value: lib }).catch(() => {})
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) useSync.setState({ status: 'locked', ready: true })
      else useSync.setState({ status: 'offline', ready: true })
    } finally {
      fetching = null
    }
  })()
  return fetching
}

let refreshTimer: number | undefined
let refreshDue = 0
/** Debounced refresh, but never later than 2s after the first request. */
function refreshSoon() {
  const now = Date.now()
  if (!refreshDue) refreshDue = now + 2000
  window.clearTimeout(refreshTimer)
  refreshTimer = window.setTimeout(
    () => {
      refreshDue = 0
      refresh()
    },
    Math.min(250, Math.max(0, refreshDue - now)),
  )
}

/* ------------------------------------------------------------------ */
/* Sending                                                             */
/* ------------------------------------------------------------------ */

let flushing = false
let retryTimer: number | undefined
let backoff = 1000

async function flush() {
  if (flushing) return
  flushing = true
  try {
    while (queue.length) {
      const item = queue[0]
      const [method, path, body] = request(item.op)
      try {
        const res = await api<Note | undefined>(method, path, body)
        // The server's version of an edited note becomes the new base.
        if (item.op.kind === 'saveBody' && res && typeof res === 'object' && 'version' in res) {
          bodyVersions.set(item.op.id, res.version)
          local.bodies.put(res).catch(() => {})
        }
        // Keep the confirmed change on screen until the next library fetch includes it.
        server = applyOp(server, item.op)
        backoff = 1000
        if (useSync.getState().status !== 'online') useSync.setState({ status: 'online' })
      } catch (e) {
        if (e instanceof OfflineError || (e instanceof ApiError && (e.status >= 500 || e.status === 429 || e.status === 408))) {
          // A gateway error means a proxy is up but Sonatelle behind it is not.
          const down = e instanceof OfflineError || (e instanceof ApiError && [502, 503, 504].includes(e.status))
          useSync.setState({ status: down ? 'offline' : useSync.getState().status })
          window.clearTimeout(retryTimer)
          retryTimer = window.setTimeout(flush, backoff)
          backoff = Math.min(backoff * 2, 30_000)
          return
        }
        if (e instanceof ApiError && e.status === 401) {
          useSync.setState({ status: 'locked' })
          return
        }
        // The server refused this change for good (it no longer applies). Drop it.
        useSync.setState({ lastError: e instanceof Error ? e.message : String(e) })
        window.dispatchEvent(new CustomEvent('sonatelle:rejected', { detail: (e as Error).message }))
      }
      queue.shift()
      const qid = item.qid ?? (await saved.get(item))
      if (qid !== undefined) local.outbox.delete(qid).catch(() => {})
      recompute()
    }
    refreshSoon()
  } finally {
    flushing = false
  }
}

/** Applies a change now and queues it for the server. */
export function mutate(op: Op) {
  // Typing produces many body saves; while one waits, newer ones replace it.
  if (op.kind === 'saveBody') {
    const i = queue.findIndex((q, idx) => idx > 0 && q.op.kind === 'saveBody' && q.op.id === op.id)
    if (i > 0) {
      const old = queue[i]
      old.op = op
      const q = old.qid !== undefined ? Promise.resolve(old.qid) : saved.get(old)
      q?.then((id) => { if (id !== undefined) local.outbox.update(id, { op }) }).catch(() => {})
      recompute()
      return
    }
  }
  const item: QueuedOp = { op, at: Date.now() }
  queue.push(item)
  saved.set(
    item,
    local.outbox.add({ op: item.op, at: item.at }).then(
      (qid) => (item.qid = qid as number),
      () => undefined,
    ),
  )
  recompute()
  flush()
}

/* ------------------------------------------------------------------ */
/* Note bodies                                                         */
/* ------------------------------------------------------------------ */

/** The version each open note was loaded at, sent back as baseVersion on save. */
export const bodyVersions = new Map<string, number>()

export function pendingBody(id: string) {
  for (let i = queue.length - 1; i >= 0; i--) {
    const op = queue[i].op
    if (op.kind === 'saveBody' && op.id === id) return op
  }
  return null
}

export async function loadBody(id: string): Promise<{ content: DocNode | null; text: string; version: number } | null> {
  const pending = pendingBody(id)
  if (pending) return { content: pending.content, text: pending.text, version: bodyVersions.get(id) ?? 0 }
  try {
    const n = await api<Note>('GET', `/notes/${id}`)
    bodyVersions.set(id, n.version)
    local.bodies.put(n).catch(() => {})
    return { content: n.content, text: n.text, version: n.version }
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      // Created here and not on the server yet.
      if (queue.some((q) => q.op.kind === 'createNote' && q.op.note.id === id)) return { content: null, text: '', version: 0 }
      return null
    }
    const cached = await local.bodies.get(id).catch(() => undefined)
    return cached ? { content: cached.content, text: cached.text, version: cached.version } : { content: null, text: '', version: 0 }
  }
}

/* ------------------------------------------------------------------ */
/* Live updates                                                        */
/* ------------------------------------------------------------------ */

let source: EventSource | null = null
let lastHeard = Date.now()
let watchdog: number | undefined

function connect() {
  source?.close()
  lastHeard = Date.now()
  source = new EventSource(`./api/events?after=${server.seq}`)
  // The server pings every 25s. Silence for longer means a dead connection
  // that the browser hasn't noticed (a proxy holding it open, a sleeping laptop).
  window.clearInterval(watchdog)
  watchdog = window.setInterval(() => {
    if (Date.now() - lastHeard > 70_000) {
      connect()
      refresh()
    }
  }, 15_000)
  const heard = () => (lastHeard = Date.now())
  for (const ev of ['ping', 'hello', 'change', 'resync']) source.addEventListener(ev, heard)
  source.addEventListener('change', (msg) => {
    const e = JSON.parse((msg as MessageEvent).data) as ChangeEvent
    if (e.source !== 'web:' + clientId) remote.dispatchEvent(new CustomEvent('change', { detail: e }))
    refreshSoon()
  })
  source.addEventListener('resync', () => refresh())
  source.addEventListener('hello', () => refreshSoon())
  source.onopen = () => {
    if (useSync.getState().status === 'offline') useSync.setState({ status: 'online' })
    flush()
  }
  source.onerror = () => {
    if (source?.readyState === EventSource.CLOSED) window.setTimeout(connect, 5000)
  }
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

let started = false

export async function start() {
  if (started) return
  started = true
  // Show the last known library straight away.
  try {
    const cached = (await local.kv.get('library'))?.value as Library | undefined
    queue = await local.outbox.orderBy('qid').toArray()
    if (cached) {
      server = { ...cached, tagColors: cached.tagColors ?? {}, glossary: cached.glossary ?? {}, notes: cached.notes.map((n) => ({ ...n, tags: n.tags ?? [] })) }
      useSync.setState({ ready: true })
    }
    recompute()
  } catch {
    /* no IndexedDB (private mode): run without the local cache */
  }
  await refresh()
  if (useSync.getState().status === 'locked') return
  connect()
  flush()
  window.addEventListener('online', () => {
    refresh()
    flush()
  })
}

export async function unlock(token: string) {
  await api('POST', '/session', { token })
  started = false
  useSync.setState({ status: 'loading' })
  await start()
}

/** Wipes the local cache (not the server). Used after an import. */
export async function resetLocal() {
  await local.bodies.clear().catch(() => {})
  bodyVersions.clear()
  await refresh()
}
