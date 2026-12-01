import type { DatabaseSync } from 'node:sqlite'
import type { DocNode } from '../shared/markdown.ts'
import type { EventType, Note, NoteMeta, Project, Revision } from '../shared/types.ts'

/*
 * Plain SQL over one connection. No caching, no events: the service layer
 * adds those. Every function here works the same on primary and replica.
 */

type Row = Record<string, unknown>

const EXCERPT = 240

function words(text: string) {
  const m = text.trim().match(/\S+/g)
  return m ? m.length : 0
}

/** First lines as one sentence-y line: "This week. Thirty minutes a day..." */
function excerptOf(text: string) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/[.!?:,;]$/.test(l) ? l : l + '.'))
    .join(' ')
    .slice(0, EXCERPT)
}

const toProject = (r: Row): Project => ({
  id: r.id as string,
  name: r.name as string,
  description: r.description as string,
  parentId: (r.parent_id as string | null) ?? null,
  starred: !!r.starred,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
  version: Number(r.version),
})

const toMeta = (r: Row): NoteMeta => {
  const text = (r.text as string) ?? ''
  return {
    id: r.id as string,
    title: r.title as string,
    excerpt: excerptOf(text),
    words: words(text),
    projectId: (r.project_id as string | null) ?? null,
    starred: !!r.starred,
    important: !!r.important,
    tags: parseTags(r.tags),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    deletedAt: r.deleted_at == null ? null : Number(r.deleted_at),
    version: Number(r.version),
  }
}

function parseTags(v: unknown): string[] {
  try {
    const t = JSON.parse(String(v ?? '[]'))
    return Array.isArray(t) ? t.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

const toNote = (r: Row): Note => ({
  ...toMeta(r),
  text: (r.text as string) ?? '',
  content: r.content ? (JSON.parse(r.content as string) as DocNode) : null,
})

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export function listProjects(db: DatabaseSync): Project[] {
  return (db.prepare('SELECT * FROM projects ORDER BY name COLLATE NOCASE').all() as Row[]).map(toProject)
}

export function listNoteMeta(db: DatabaseSync): NoteMeta[] {
  return (
    db
      .prepare('SELECT id, title, text, project_id, starred, important, tags, created_at, updated_at, deleted_at, version FROM notes ORDER BY updated_at DESC')
      .all() as Row[]
  ).map(toMeta)
}

export function getProject(db: DatabaseSync, id: string): Project | null {
  const r = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as Row | undefined
  return r ? toProject(r) : null
}

export function getNote(db: DatabaseSync, id: string): Note | null {
  const r = db.prepare('SELECT * FROM notes WHERE id = ?').get(id) as Row | undefined
  return r ? toNote(r) : null
}

export function listTagColors(db: DatabaseSync): Record<string, string> {
  return Object.fromEntries((db.prepare('SELECT name, color FROM tags').all() as Row[]).map((r) => [String(r.name).toLowerCase(), r.color as string]))
}

export function setTagColor(db: DatabaseSync, name: string, color: string | null) {
  if (color) db.prepare('INSERT INTO tags (name, color) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET color = excluded.color').run(name, color)
  else db.prepare('DELETE FROM tags WHERE name = ?').run(name)
}

/** Term (as written) to definition. */
export function listGlossary(db: DatabaseSync): Record<string, string> {
  return Object.fromEntries((db.prepare('SELECT term, definition FROM glossary ORDER BY term').all() as Row[]).map((r) => [r.term as string, r.definition as string]))
}

export function setGlossaryTerm(db: DatabaseSync, term: string, definition: string | null) {
  if (definition) db.prepare('INSERT INTO glossary (term, definition, updated_at) VALUES (?, ?, ?) ON CONFLICT(term) DO UPDATE SET term = excluded.term, definition = excluded.definition, updated_at = excluded.updated_at').run(term, definition, Date.now())
  else db.prepare('DELETE FROM glossary WHERE term = ?').run(term)
}

/** Live notes whose body links to this one. */
export function backlinks(db: DatabaseSync, id: string): string[] {
  return (db.prepare('SELECT id FROM notes WHERE deleted_at IS NULL AND id != ? AND instr(content, ?) > 0 ORDER BY updated_at DESC').all(id, `sonatelle:note/${id}`) as Row[]).map(
    (r) => r.id as string,
  )
}

export function maxSeq(db: DatabaseSync): number {
  return Number((db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM events').get() as Row).s)
}

/** Last change sequence per entity, used to build cache keys that never go stale. */
export function entitySeqs(db: DatabaseSync): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of db.prepare('SELECT entity_id, MAX(seq) AS s FROM events GROUP BY entity_id').all() as Row[])
    out.set(r.entity_id as string, Number(r.s))
  return out
}

export function search(db: DatabaseSync, q: string, limit = 30): { id: string; snippet: string }[] {
  const terms = q
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.slice(0, 8)
    .map((w) => `"${w}"*`)
  if (!terms?.length) return []
  const rows = db
    .prepare(
      `SELECT f.note_id AS id, snippet(notes_fts, 2, '[[', ']]', ' … ', 14) AS snippet
       FROM notes_fts f JOIN notes n ON n.id = f.note_id
       WHERE notes_fts MATCH ? AND n.deleted_at IS NULL
       ORDER BY bm25(notes_fts, 0, 8, 1) LIMIT ?`,
    )
    .all(terms.join(' '), limit) as Row[]
  return rows.map((r) => ({ id: r.id as string, snippet: r.snippet as string }))
}

export function listRevisions(db: DatabaseSync, noteId: string): Revision[] {
  return (
    db.prepare('SELECT id, note_id, title, text, source, created_at FROM revisions WHERE note_id = ? ORDER BY created_at DESC, id DESC').all(noteId) as Row[]
  ).map((r) => ({
    id: Number(r.id),
    noteId: r.note_id as string,
    title: r.title as string,
    words: words((r.text as string) ?? ''),
    source: r.source as string,
    createdAt: Number(r.created_at),
  }))
}

export function getRevision(db: DatabaseSync, id: number) {
  const r = db.prepare('SELECT * FROM revisions WHERE id = ?').get(id) as Row | undefined
  if (!r) return null
  return {
    id: Number(r.id),
    noteId: r.note_id as string,
    title: r.title as string,
    text: r.text as string,
    content: r.content ? (JSON.parse(r.content as string) as DocNode) : null,
    createdAt: Number(r.created_at),
  }
}

export function lastRevisionAt(db: DatabaseSync, noteId: string): { at: number; source: string } | null {
  const r = db.prepare('SELECT created_at, source FROM revisions WHERE note_id = ? ORDER BY created_at DESC, id DESC LIMIT 1').get(noteId) as Row | undefined
  return r ? { at: Number(r.created_at), source: r.source as string } : null
}

export function unpublishedEvents(db: DatabaseSync, limit = 500) {
  return db.prepare('SELECT * FROM events WHERE published = 0 ORDER BY seq LIMIT ?').all(limit) as Row[]
}

export function eventsAfter(db: DatabaseSync, seq: number, limit = 1000) {
  return db.prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT ?').all(seq, limit) as Row[]
}

/* ------------------------------------------------------------------ */
/* Writes (call inside a transaction)                                  */
/* ------------------------------------------------------------------ */

export function addEvent(db: DatabaseSync, type: EventType, entity: string, entityId: string, source: string): number {
  const r = db
    .prepare('INSERT INTO events (type, entity, entity_id, source, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(type, entity, entityId, source, Date.now())
  return Number(r.lastInsertRowid)
}

export function insertProject(db: DatabaseSync, p: Project) {
  db.prepare(
    'INSERT INTO projects (id, name, description, parent_id, starred, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(p.id, p.name, p.description, p.parentId, p.starred ? 1 : 0, p.createdAt, p.updatedAt, p.version)
}

export function updateProjectRow(db: DatabaseSync, p: Project) {
  db.prepare('UPDATE projects SET name = ?, description = ?, parent_id = ?, starred = ?, updated_at = ?, version = ? WHERE id = ?').run(
    p.name,
    p.description,
    p.parentId,
    p.starred ? 1 : 0,
    p.updatedAt,
    p.version,
    p.id,
  )
}

export function deleteProjectRows(db: DatabaseSync, ids: string[]) {
  const stmt = db.prepare('DELETE FROM projects WHERE id = ?')
  for (const id of ids) stmt.run(id)
}

export function upsertNote(db: DatabaseSync, n: Note) {
  db.prepare(
    `INSERT INTO notes (id, title, text, content, project_id, starred, important, tags, created_at, updated_at, deleted_at, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, text = excluded.text, content = excluded.content,
       project_id = excluded.project_id, starred = excluded.starred, important = excluded.important, tags = excluded.tags,
       updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, version = excluded.version`,
  ).run(
    n.id,
    n.title,
    n.text,
    n.content ? JSON.stringify(n.content) : null,
    n.projectId,
    n.starred ? 1 : 0,
    n.important ? 1 : 0,
    JSON.stringify(n.tags ?? []),
    n.createdAt,
    n.updatedAt,
    n.deletedAt,
    n.version,
  )
  db.prepare('DELETE FROM notes_fts WHERE note_id = ?').run(n.id)
  db.prepare('INSERT INTO notes_fts (note_id, title, text) VALUES (?, ?, ?)').run(n.id, n.title, n.text)
}

export function deleteNoteRow(db: DatabaseSync, id: string) {
  db.prepare('DELETE FROM notes WHERE id = ?').run(id)
  db.prepare('DELETE FROM notes_fts WHERE note_id = ?').run(id)
  db.prepare('DELETE FROM revisions WHERE note_id = ?').run(id)
}

export function insertRevision(db: DatabaseSync, n: Pick<Note, 'id' | 'title' | 'content' | 'text'>, source: string, keep: number) {
  db.prepare('INSERT INTO revisions (note_id, title, content, text, source, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    n.id,
    n.title,
    n.content ? JSON.stringify(n.content) : null,
    n.text,
    source,
    Date.now(),
  )
  db.prepare(
    `DELETE FROM revisions WHERE note_id = ? AND id NOT IN (
       SELECT id FROM revisions WHERE note_id = ? ORDER BY created_at DESC, id DESC LIMIT ?)`,
  ).run(n.id, n.id, keep)
}

export function markPublished(db: DatabaseSync, seqs: number[]) {
  const stmt = db.prepare('UPDATE events SET published = 1 WHERE seq = ?')
  for (const s of seqs) stmt.run(s)
}

/** Old, already-published outbox rows are only needed for SSE catch-up. */
export function pruneEvents(db: DatabaseSync, keep = 20_000) {
  db.prepare('DELETE FROM events WHERE published = 1 AND seq < (SELECT COALESCE(MAX(seq), 0) - ? FROM events)').run(keep)
}

export function clearAll(db: DatabaseSync) {
  db.exec('DELETE FROM projects; DELETE FROM notes; DELETE FROM notes_fts; DELETE FROM revisions; DELETE FROM tags;')
}
