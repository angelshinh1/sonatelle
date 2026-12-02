import type { DocNode } from './markdown.ts'

/** Shapes shared by the server, the browser and the MCP tools. */

export interface Project {
  id: string
  name: string
  description: string
  parentId: string | null
  starred: boolean
  createdAt: number
  updatedAt: number
  version: number
}

/** A note without its body: what lists and the sidebar need. */
export interface NoteMeta {
  id: string
  title: string
  excerpt: string
  words: number
  projectId: string | null
  starred: boolean
  important: boolean
  tags: string[]
  createdAt: number
  /** Order inside its project, when you have dragged it; otherwise creation time decides. */
  position?: number
  updatedAt: number
  deletedAt: number | null
  version: number
}

export interface Note extends NoteMeta {
  content: DocNode | null
  text: string
}

export interface Library {
  /** Highest event sequence this snapshot includes. */
  seq: number
  projects: Project[]
  notes: NoteMeta[]
  /** Colour per tag name (lower case). Tags without one get a default. */
  tagColors: Record<string, string>
}

export interface Revision {
  id: number
  noteId: string
  title: string
  words: number
  source: string
  createdAt: number
}

export type EventType =
  | 'project.created'
  | 'project.updated'
  | 'project.deleted'
  | 'note.created'
  | 'note.updated'
  | 'note.trashed'
  | 'note.restored'
  | 'note.deleted'
  | 'library.imported'
  | 'tag.updated'

export interface ChangeEvent {
  seq: number
  type: EventType
  entity: 'project' | 'note' | 'library'
  entityId: string
  /** Who made the change: a browser client id, "mcp", "import", "system". */
  source: string
  at: number
}

export interface Health {
  status: 'ok' | 'degraded'
  version: string
  db: { primary: 'ok' | 'failed'; replica: 'ok' | 'stale' | 'failed'; recoveredFrom: string | null }
  cache: { l1: 'ok'; redis: 'up' | 'down' | 'disabled' }
  events: { redisStream: 'up' | 'down' | 'disabled'; unpublished: number }
  backups: {
    snapshots: { last: number | null; count: number; dir: string }
    mirror: { last: number | null; enabled: boolean; remote: boolean; lastError: string | null }
  }
}
