import { DatabaseSync, backup } from 'node:sqlite'
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { log } from './log.ts'
import { upgradeCallouts, type DocNode } from '../shared/markdown.ts'

/*
 * Storage: SQLite, in two files.
 *
 *   primary   the live database. Every write goes here, in a transaction.
 *   replica   a copy refreshed a couple of seconds after writes. Reads fall
 *             back to it if the primary throws.
 *
 * Opening follows a recovery chain: primary, then replica, then the newest
 * healthy snapshot, then a brand new empty database. Whatever was broken is
 * moved aside, never deleted.
 */

type Migration = string | ((db: DatabaseSync) => void)

const MIGRATIONS: Migration[] = [
  /* 1 */ `
  CREATE TABLE projects (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    parent_id   TEXT,
    starred     INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    version     INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX projects_parent ON projects(parent_id);

  CREATE TABLE notes (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL DEFAULT '',
    text        TEXT NOT NULL DEFAULT '',
    content     TEXT,
    project_id  TEXT,
    starred     INTEGER NOT NULL DEFAULT 0,
    important   INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    deleted_at  INTEGER,
    version     INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX notes_project ON notes(project_id);
  CREATE INDEX notes_updated ON notes(updated_at);

  CREATE TABLE revisions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    note_id    TEXT NOT NULL,
    title      TEXT NOT NULL,
    content    TEXT,
    text       TEXT NOT NULL,
    source     TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX revisions_note ON revisions(note_id, created_at);

  -- Outbox: one row per change, written in the same transaction as the change.
  CREATE TABLE events (
    seq        INTEGER PRIMARY KEY AUTOINCREMENT,
    type       TEXT NOT NULL,
    entity     TEXT NOT NULL,
    entity_id  TEXT NOT NULL,
    source     TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    published  INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX events_unpublished ON events(published) WHERE published = 0;

  CREATE VIRTUAL TABLE notes_fts USING fts5(note_id UNINDEXED, title, text, tokenize = 'porter unicode61');
  `,
  /* 2: tags on notes, and a colour per tag */ `
  ALTER TABLE notes ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
  CREATE TABLE tags (
    name  TEXT PRIMARY KEY COLLATE NOCASE,
    color TEXT NOT NULL
  );
  `,
  /* 3: agent-written "> **Title**" quotes become callouts. The old version goes to history first. */
  (db) => {
    const rows = db.prepare("SELECT * FROM notes WHERE content LIKE '%\"blockquote\"%'").all() as Record<string, unknown>[]
    const now = Date.now()
    for (const r of rows) {
      const next = upgradeCallouts(JSON.parse(r.content as string) as DocNode)
      if (!next) continue
      db.prepare('INSERT INTO revisions (note_id, title, content, text, source, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(r.id as string, r.title as string, r.content as string, r.text as string, 'upgrade', now)
      db.prepare('UPDATE notes SET content = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(next), r.id as string)
      // An event moves the note's cache key on, so no cache serves the old version.
      db.prepare('INSERT INTO events (type, entity, entity_id, source, created_at) VALUES (?, ?, ?, ?, ?)').run('note.updated', 'note', r.id as string, 'system', now)
    }
  },
  /* 4: glossary (feature removed; table kept so the version order holds) */ `
  CREATE TABLE IF NOT EXISTS glossary (
    term       TEXT PRIMARY KEY COLLATE NOCASE,
    definition TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  /* 5: notes can be put in your own order inside a project (null: by creation) */
  (db: DatabaseSync) => {
    const cols = db.prepare('PRAGMA table_info(notes)').all() as { name: string }[]
    if (!cols.some((c) => c.name === 'position')) db.exec('ALTER TABLE notes ADD COLUMN position REAL')
  },
]

function migrate(db: DatabaseSync) {
  const current = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN')
    try {
      const m = MIGRATIONS[v]
      if (typeof m === 'string') db.exec(m)
      else m(db)
      db.exec(`PRAGMA user_version = ${v + 1}`)
      db.exec('COMMIT')
      log.info({ version: v + 1 }, 'database migrated')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
}

function tune(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = OFF;
  `)
}

/** Opens a file and proves it is a healthy SQLite database, or throws. */
function openChecked(path: string, readOnly = false): DatabaseSync {
  const db = new DatabaseSync(path, { readOnly })
  try {
    const row = db.prepare('PRAGMA quick_check').get() as Record<string, string>
    if (Object.values(row)[0] !== 'ok') throw new Error(`integrity check failed: ${Object.values(row)[0]}`)
    return db
  } catch (e) {
    db.close()
    throw e
  }
}

function moveAside(path: string, why: string) {
  if (!existsSync(path)) return
  const dest = `${path}.${why}-${Date.now()}`
  renameSync(path, dest)
  for (const ext of ['-wal', '-shm']) if (existsSync(path + ext)) renameSync(path + ext, dest + ext)
  log.warn({ path, dest }, 'moved damaged database aside')
}

export function newestSnapshots(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => join(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
}

function isHealthy(path: string) {
  try {
    openChecked(path, true).close()
    return true
  } catch {
    return false
  }
}

export interface Opened {
  db: DatabaseSync
  /** Where the primary came from if it had to be rebuilt; null when it was fine. */
  recoveredFrom: string | null
  created: boolean
}

/** The recovery chain: primary, replica, newest healthy snapshot, new. */
export function openPrimary(opts: { primary: string; replica: string; snapshotDir: string }): Opened {
  mkdirSync(join(opts.primary, '..'), { recursive: true })
  const existed = existsSync(opts.primary)

  if (existed) {
    try {
      const db = openChecked(opts.primary)
      tune(db)
      migrate(db)
      return { db, recoveredFrom: null, created: false }
    } catch (e) {
      log.error({ err: e }, 'primary database failed its check')
      moveAside(opts.primary, 'damaged')
    }
  }

  const candidates = [opts.replica, ...newestSnapshots(opts.snapshotDir)]
  for (const source of candidates) {
    if (!existsSync(source) || !isHealthy(source)) continue
    copyFileSync(source, opts.primary)
    const db = openChecked(opts.primary)
    tune(db)
    migrate(db)
    log.warn({ source }, existed ? 'primary restored from fallback' : 'primary was missing, restored from fallback')
    return { db, recoveredFrom: source, created: false }
  }

  const db = new DatabaseSync(opts.primary)
  tune(db)
  migrate(db)
  log.info({ path: opts.primary }, 'created a new database')
  return { db, recoveredFrom: existed ? 'new' : null, created: true }
}

/** Copies the live database to a file, online and consistent. */
export async function copyDatabase(db: DatabaseSync, dest: string) {
  const tmp = dest + '.tmp'
  const clean = (p: string) => ['-wal', '-shm', '-journal'].forEach((x) => rmSync(p + x, { force: true }))
  clean(tmp)
  await backup(db, tmp)
  // Prove the copy is good, and make it a single self-contained file.
  const check = openChecked(tmp)
  check.exec('PRAGMA journal_mode = DELETE')
  check.close()
  clean(tmp)
  clean(dest)
  renameSync(tmp, dest)
}

export function openReadOnly(path: string): DatabaseSync | null {
  if (!existsSync(path)) return null
  try {
    return openChecked(path, true)
  } catch {
    return null
  }
}

export { DatabaseSync }
