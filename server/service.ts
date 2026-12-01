import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { fromMarkdown, toPlainText, type DocNode } from '../shared/markdown.ts'
import { samples } from '../shared/samples.ts'
import type { ChangeEvent, EventType, Library, Note, NoteMeta, Project } from '../shared/types.ts'
import type { Backups } from './backup.ts'
import type { Cache } from './cache.ts'
import { openReadOnly } from './db.ts'
import type { EventBus } from './events.ts'
import { log } from './log.ts'
import { inc } from './metrics.ts'
import type { Mirror } from './mirror.ts'
import * as repo from './repo.ts'

/** A request that can't be served as asked. `status` maps straight to HTTP. */
export class AppError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface NotePatch {
  title?: string
  content?: DocNode | null
  projectId?: string | null
  starred?: boolean
  important?: boolean
  tags?: string[]
  /** The version the writer last saw. A mismatch keeps the other version in history. */
  baseVersion?: number
}

export interface ProjectPatch {
  name?: string
  description?: string
  parentId?: string | null
  starred?: boolean
}

const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max)

/** Tags: trimmed, no "#", no duplicates (ignoring case), at most 20 of 40 characters. */
export function cleanTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of tags) {
    const t = clean(String(raw ?? ''), 40).replace(/^#+/, '').trim()
    if (!t || seen.has(t.toLowerCase())) continue
    seen.add(t.toLowerCase())
    out.push(t)
  }
  return out.slice(0, 20)
}

const COLOR = /^(#[0-9a-f]{3,8}|[a-z]+)$/i

export class Service {
  private seq = 0
  /** Last change sequence per entity id, for cache keys. */
  private entitySeq = new Map<string, number>()
  /** Everything before this sequence is invalid (set by imports). */
  private floor = 0
  /** Differs per boot, for entities with no change history left in the outbox. */
  private readonly epoch = Date.now().toString(36)
  readonly db: DatabaseSync
  private replicaPath: string
  private cache: Cache
  private bus: EventBus
  private backups: Backups
  private mirror: Mirror
  private opts: { revisionsPerNote: number; revisionEveryMs: number }

  constructor(
    db: DatabaseSync,
    replicaPath: string,
    cache: Cache,
    bus: EventBus,
    backups: Backups,
    mirror: Mirror,
    opts: { revisionsPerNote: number; revisionEveryMs: number },
  ) {
    this.db = db
    this.replicaPath = replicaPath
    this.cache = cache
    this.bus = bus
    this.backups = backups
    this.mirror = mirror
    this.opts = opts
    this.seq = repo.maxSeq(db)
    this.entitySeq = repo.entitySeqs(db)
  }

  get currentSeq() {
    return this.seq
  }

  /* ---------------------------------------------------------------- */
  /* Reading: cache, then primary, then replica                        */
  /* ---------------------------------------------------------------- */

  private readDb<T>(what: string, fn: (db: DatabaseSync) => T): T {
    try {
      const out = fn(this.db)
      inc('sonatelle_db_reads_total', { source: 'primary' })
      return out
    } catch (e) {
      log.error({ err: e, what }, 'primary read failed, trying the replica')
      const replica = openReadOnly(this.replicaPath)
      if (!replica) throw e
      try {
        const out = fn(replica)
        inc('sonatelle_db_reads_total', { source: 'replica' })
        return out
      } finally {
        replica.close()
      }
    }
  }

  private keyFor(id: string) {
    const s = Math.max(this.entitySeq.get(id) ?? 0, this.floor)
    return s ? `s${s}` : `b${this.epoch}`
  }

  library(): Promise<Library> {
    const seq = this.seq
    return this.cache.read<Library>(`lib:s${seq}`, () =>
      this.readDb('library', (db) => ({ seq, projects: repo.listProjects(db), notes: repo.listNoteMeta(db), tagColors: repo.listTagColors(db), glossary: repo.listGlossary(db) })),
    ) as Promise<Library>
  }

  async note(id: string): Promise<Note> {
    const n = await this.cache.read<Note>(`note:${id}:${this.keyFor(id)}`, () => this.readDb('note', (db) => repo.getNote(db, id)))
    if (!n) throw new AppError(404, 'Note not found')
    return n
  }

  async project(id: string): Promise<Project> {
    const lib = await this.library()
    const p = lib.projects.find((x) => x.id === id)
    if (!p) throw new AppError(404, 'Project not found')
    return p
  }

  async search(q: string, limit = 30): Promise<(NoteMeta & { snippet: string })[]> {
    const hits = this.readDb('search', (db) => repo.search(db, q, limit))
    const lib = await this.library()
    const byId = new Map(lib.notes.map((n) => [n.id, n]))
    const out: (NoteMeta & { snippet: string })[] = []
    for (const h of hits) {
      const m = byId.get(h.id)
      if (m) out.push({ ...m, snippet: h.snippet })
    }
    // Title matches the FTS index may rank low: lift exact title hits to the top.
    const ql = q.trim().toLowerCase()
    return out.sort((a, b) => Number(b.title.toLowerCase().includes(ql)) - Number(a.title.toLowerCase().includes(ql)))
  }

  async backlinks(id: string): Promise<NoteMeta[]> {
    const ids = this.readDb('backlinks', (db) => repo.backlinks(db, id))
    const byId = new Map((await this.library()).notes.map((n) => [n.id, n]))
    return ids.map((i) => byId.get(i)).filter((n): n is NoteMeta => !!n)
  }

  setTagColor(name: string, color: string | null, source: string) {
    const tag = cleanTags([name])[0]
    if (!tag) throw new AppError(400, 'A tag needs a name')
    if (color && !COLOR.test(color)) throw new AppError(400, 'Colours are hex codes like #a1b2c3')
    this.write(source, (emit) => {
      repo.setTagColor(this.db, tag, color)
      emit('tag.updated', 'library', tag.toLowerCase())
    })
  }

  /** Adds or changes a term; an empty definition removes it. */
  setGlossaryTerm(term: string, definition: string | null, source: string) {
    const t = term.trim().replace(/\s+/g, ' ')
    if (!t || t.length > 80) throw new AppError(400, 'A term needs 1 to 80 characters')
    const d = definition?.trim() || null
    if (d && d.length > 2000) throw new AppError(400, 'Keep a definition under 2000 characters')
    this.write(source, (emit) => {
      repo.setGlossaryTerm(this.db, t, d)
      emit('glossary.updated', 'library', t.toLowerCase())
    })
  }

  revisions(noteId: string) {
    return this.readDb('revisions', (db) => repo.listRevisions(db, noteId))
  }

  revision(id: number) {
    const r = this.readDb('revision', (db) => repo.getRevision(db, id))
    if (!r) throw new AppError(404, 'Revision not found')
    return r
  }

  /** Full dump for the git mirror and exports. Straight from the primary. */
  everything(): { projects: Project[]; notes: Note[] } {
    const projects = repo.listProjects(this.db)
    const notes = (this.db.prepare('SELECT id FROM notes').all() as { id: string }[]).map((r) => repo.getNote(this.db, r.id)!)
    return { projects, notes }
  }

  /* ---------------------------------------------------------------- */
  /* Writing                                                           */
  /* ---------------------------------------------------------------- */

  /** One transaction; events recorded alongside; side effects after commit. */
  private write<T>(source: string, fn: (emit: (type: EventType, entity: ChangeEvent['entity'], id: string) => void) => T): T {
    const events: ChangeEvent[] = []
    const emit = (type: EventType, entity: ChangeEvent['entity'], id: string) => {
      const seq = repo.addEvent(this.db, type, entity, id, source)
      events.push({ seq, type, entity, entityId: id, source, at: Date.now() })
    }
    this.db.exec('BEGIN IMMEDIATE')
    let out: T
    try {
      out = fn(emit)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    for (const e of events) {
      this.seq = Math.max(this.seq, e.seq)
      this.entitySeq.set(e.entityId, e.seq)
    }
    if (events.length) {
      this.bus.emitLocal(events)
      this.backups.touched()
      this.mirror.touched()
    }
    return out
  }

  private requireProject(id: string | null | undefined) {
    if (id && !repo.getProject(this.db, id)) throw new AppError(400, 'That project does not exist')
  }

  private subtree(rootId: string): string[] {
    const projects = repo.listProjects(this.db)
    const ids = new Set([rootId])
    let grew = true
    while (grew) {
      grew = false
      for (const p of projects)
        if (p.parentId && ids.has(p.parentId) && !ids.has(p.id)) {
          ids.add(p.id)
          grew = true
        }
    }
    return [...ids]
  }

  createProject(input: { id?: string; name: string; description?: string; parentId?: string | null; starred?: boolean }, source: string): Project {
    const name = clean(input.name, 120)
    if (!name) throw new AppError(400, 'A project needs a name')
    return this.write(source, (emit) => {
      this.requireProject(input.parentId)
      const id = input.id ?? randomUUID()
      if (repo.getProject(this.db, id)) throw new AppError(409, 'A project with that id already exists')
      const now = Date.now()
      const p: Project = {
        id,
        name,
        description: (input.description ?? '').trim().slice(0, 4000),
        parentId: input.parentId ?? null,
        starred: !!input.starred,
        createdAt: now,
        updatedAt: now,
        version: 1,
      }
      repo.insertProject(this.db, p)
      emit('project.created', 'project', id)
      return p
    })
  }

  updateProject(id: string, patch: ProjectPatch, source: string): Project {
    return this.write(source, (emit) => {
      const cur = repo.getProject(this.db, id)
      if (!cur) throw new AppError(404, 'Project not found')
      const next = { ...cur }
      if (patch.name !== undefined) {
        next.name = clean(patch.name, 120)
        if (!next.name) throw new AppError(400, 'A project needs a name')
      }
      if (patch.description !== undefined) next.description = patch.description.trim().slice(0, 4000)
      if (patch.starred !== undefined) next.starred = patch.starred
      if (patch.parentId !== undefined && patch.parentId !== cur.parentId) {
        if (patch.parentId) {
          this.requireProject(patch.parentId)
          if (this.subtree(id).includes(patch.parentId)) throw new AppError(400, "A project can't go inside itself")
        }
        next.parentId = patch.parentId
      }
      next.updatedAt = Date.now()
      next.version = cur.version + 1
      repo.updateProjectRow(this.db, next)
      emit('project.updated', 'project', id)
      return next
    })
  }

  /** Removes a project and everything under it. Notes go to the Trash, never lost. */
  deleteProject(id: string, source: string): { projects: number; notes: number } {
    return this.write(source, (emit) => {
      if (!repo.getProject(this.db, id)) throw new AppError(404, 'Project not found')
      const ids = this.subtree(id)
      const now = Date.now()
      let trashed = 0
      for (const pid of ids) {
        const rows = this.db.prepare('SELECT id FROM notes WHERE project_id = ? AND deleted_at IS NULL').all(pid) as { id: string }[]
        for (const r of rows) {
          const n = repo.getNote(this.db, r.id)!
          repo.upsertNote(this.db, { ...n, deletedAt: now, version: n.version + 1 })
          emit('note.trashed', 'note', n.id)
          trashed++
        }
      }
      repo.deleteProjectRows(this.db, ids)
      for (const pid of ids) emit('project.deleted', 'project', pid)
      return { projects: ids.length, notes: trashed }
    })
  }

  createNote(
    input: { id?: string; title?: string; content?: DocNode | null; markdown?: string; projectId?: string | null; starred?: boolean; important?: boolean; tags?: string[]; createdAt?: number },
    source: string,
  ): Note {
    return this.write(source, (emit) => {
      this.requireProject(input.projectId)
      const id = input.id ?? randomUUID()
      const existing = repo.getNote(this.db, id)
      if (existing) return existing // idempotent: a retried create is fine
      const content = input.markdown !== undefined ? fromMarkdown(input.markdown) : (input.content ?? null)
      const now = input.createdAt ?? Date.now()
      const n: Note = {
        id,
        title: clean(input.title ?? '', 300),
        content,
        text: toPlainText(content),
        excerpt: '',
        words: 0,
        projectId: input.projectId ?? null,
        starred: !!input.starred,
        important: !!input.important,
        tags: cleanTags(input.tags),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        version: 1,
      }
      repo.upsertNote(this.db, n)
      emit('note.created', 'note', id)
      return repo.getNote(this.db, id)!
    })
  }

  updateNote(id: string, patch: NotePatch, source: string): Note {
    return this.write(source, (emit) => {
      const cur = repo.getNote(this.db, id)
      if (!cur) throw new AppError(404, 'Note not found')
      const next: Note = { ...cur }
      const bodyChange = patch.content !== undefined || (patch.title !== undefined && clean(patch.title, 300) !== cur.title)

      if (patch.title !== undefined) next.title = clean(patch.title, 300)
      if (patch.content !== undefined) {
        next.content = patch.content
        next.text = toPlainText(patch.content)
      }
      if (patch.projectId !== undefined) {
        this.requireProject(patch.projectId)
        next.projectId = patch.projectId
      }
      if (patch.starred !== undefined) next.starred = patch.starred
      if (patch.important !== undefined) next.important = patch.important
      if (patch.tags !== undefined) next.tags = cleanTags(patch.tags)

      // History: keep the old words when someone else changes them, when the
      // writer was looking at an older version, or every few minutes of typing.
      const hasBody = !!cur.text.trim() || (cur.content?.content ?? []).some((b) => b.type !== 'paragraph' || !!b.content?.length)
      if (bodyChange && hasBody) {
        const last = repo.lastRevisionAt(this.db, id)
        const conflict = patch.baseVersion !== undefined && patch.baseVersion < cur.version
        const why = conflict ? 'conflict' : source === 'mcp' ? 'agent' : 'edit'
        const due = !last || Date.now() - last.at > this.opts.revisionEveryMs || conflict || last.source !== why || why === 'agent'
        if (due) repo.insertRevision(this.db, cur, why, this.opts.revisionsPerNote)
      }

      const metaOnly = !bodyChange && patch.projectId === undefined
      next.updatedAt = metaOnly ? cur.updatedAt : Date.now()
      next.version = cur.version + 1
      repo.upsertNote(this.db, next)
      emit('note.updated', 'note', id)
      return repo.getNote(this.db, id)!
    })
  }

  trashNote(id: string, source: string): Note {
    return this.write(source, (emit) => {
      const cur = repo.getNote(this.db, id)
      if (!cur) throw new AppError(404, 'Note not found')
      if (cur.deletedAt) return cur
      repo.upsertNote(this.db, { ...cur, deletedAt: Date.now(), version: cur.version + 1 })
      emit('note.trashed', 'note', id)
      return repo.getNote(this.db, id)!
    })
  }

  restoreNote(id: string, source: string): Note {
    return this.write(source, (emit) => {
      const cur = repo.getNote(this.db, id)
      if (!cur) throw new AppError(404, 'Note not found')
      const projectId = cur.projectId && repo.getProject(this.db, cur.projectId) ? cur.projectId : null
      repo.upsertNote(this.db, { ...cur, deletedAt: null, projectId, version: cur.version + 1 })
      emit('note.restored', 'note', id)
      return repo.getNote(this.db, id)!
    })
  }

  deleteNote(id: string, source: string) {
    this.write(source, (emit) => {
      if (!repo.getNote(this.db, id)) throw new AppError(404, 'Note not found')
      repo.deleteNoteRow(this.db, id)
      emit('note.deleted', 'note', id)
    })
  }

  emptyTrash(source: string): number {
    return this.write(source, (emit) => {
      const ids = (this.db.prepare('SELECT id FROM notes WHERE deleted_at IS NOT NULL').all() as { id: string }[]).map((r) => r.id)
      for (const id of ids) {
        repo.deleteNoteRow(this.db, id)
        emit('note.deleted', 'note', id)
      }
      return ids.length
    })
  }

  restoreRevision(noteId: string, revisionId: number, source: string): Note {
    const rev = this.revision(revisionId)
    if (rev.noteId !== noteId) throw new AppError(400, 'That revision belongs to another note')
    return this.write(source, (emit) => {
      const cur = repo.getNote(this.db, noteId)
      if (!cur) throw new AppError(404, 'Note not found')
      repo.insertRevision(this.db, cur, 'restore', this.opts.revisionsPerNote)
      repo.upsertNote(this.db, {
        ...cur,
        title: rev.title,
        content: rev.content,
        text: rev.text,
        deletedAt: null,
        updatedAt: Date.now(),
        version: cur.version + 1,
      })
      emit('note.updated', 'note', noteId)
      return repo.getNote(this.db, noteId)!
    })
  }

  /* ---------------------------------------------------------------- */
  /* Import / export / samples                                         */
  /* ---------------------------------------------------------------- */

  exportAll() {
    const { projects, notes } = this.everything()
    const tags = Object.entries(repo.listTagColors(this.db)).map(([name, color]) => ({ name, color }))
    return { app: 'sonatelle', version: 2, exportedAt: new Date().toISOString(), projects, notes, tags }
  }

  /**
   * Accepts a v2 server export or a v1 browser backup. "merge" adds what is
   * missing and keeps everything already here; "replace" swaps the library
   * (after a safety snapshot).
   */
  async importAll(data: unknown, mode: 'merge' | 'replace', source: string) {
    const d = data as Record<string, unknown>
    if (!d || d.app !== 'sonatelle' || !Array.isArray(d.projects) || !Array.isArray(d.notes)) throw new AppError(400, 'This file is not a Sonatelle backup')
    const bodies = new Map<string, DocNode | null>()
    if (Array.isArray(d.bodies)) for (const b of d.bodies as { id: string; content: DocNode | null }[]) bodies.set(b.id, b.content)

    if (mode === 'replace') await this.backups.snapshot('before-import')

    const result = this.write(source, (emit) => {
      if (mode === 'replace') repo.clearAll(this.db)
      let projects = 0
      let notes = 0
      for (const raw of d.projects as Record<string, unknown>[]) {
        const id = String(raw.id)
        if (repo.getProject(this.db, id)) continue
        repo.insertProject(this.db, {
          id,
          name: clean(String(raw.name ?? 'Untitled project'), 120) || 'Untitled project',
          description: String(raw.description ?? ''),
          parentId: (raw.parentId as string | null) ?? null,
          starred: !!raw.starred,
          createdAt: Number(raw.createdAt) || Date.now(),
          updatedAt: Number(raw.updatedAt) || Date.now(),
          version: 1,
        })
        projects++
      }
      for (const raw of d.notes as Record<string, unknown>[]) {
        const id = String(raw.id)
        if (repo.getNote(this.db, id)) continue
        const content = (raw.content as DocNode | null | undefined) ?? bodies.get(id) ?? null
        repo.upsertNote(this.db, {
          id,
          title: clean(String(raw.title ?? ''), 300),
          content,
          text: toPlainText(content),
          excerpt: '',
          words: 0,
          projectId: (raw.projectId as string | null) ?? null,
          starred: !!raw.starred,
          important: !!raw.important,
          tags: cleanTags(raw.tags),
          createdAt: Number(raw.createdAt) || Date.now(),
          updatedAt: Number(raw.updatedAt) || Date.now(),
          deletedAt: raw.deletedAt == null ? null : Number(raw.deletedAt),
          version: 1,
        })
        notes++
      }
      if (Array.isArray(d.tags))
        for (const t of d.tags as { name?: unknown; color?: unknown }[]) {
          const name = cleanTags([t?.name])[0]
          const known = repo.listTagColors(this.db)
          if (name && typeof t.color === 'string' && COLOR.test(t.color) && !known[name.toLowerCase()]) repo.setTagColor(this.db, name, t.color)
        }
      emit('library.imported', 'library', '*')
      return { projects, notes }
    })
    this.floor = this.seq
    this.cache.resetLocal()
    return result
  }

  seedSamples() {
    const { projects, notes } = samples()
    const ids = new Map<string, string>()
    for (const p of projects) {
      const created = this.createProject({ name: p.name, description: p.description, parentId: p.parent ? ids.get(p.parent) : null }, 'system')
      ids.set(p.key, created.id)
    }
    for (const n of notes) {
      this.createNote(
        {
          title: n.title,
          content: n.content,
          projectId: n.project ? ids.get(n.project) : null,
          starred: n.starred,
          important: n.important,
          createdAt: Date.now() - n.ageHours * 3_600_000,
        },
        'system',
      )
    }
  }
}
