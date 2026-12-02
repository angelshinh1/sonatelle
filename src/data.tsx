import { useMemo } from 'react'
import type { NoteMeta, Project } from '../shared/types.ts'
import { useSync } from './sync'


export const orderOf = (n: NoteMeta) => n.position ?? n.createdAt
export type { NoteMeta, Project }

export interface Library {
  ready: boolean
  projects: Project[]
  notes: NoteMeta[]
  /** Live (not trashed) notes, most recently edited first. */
  live: NoteMeta[]
  trashed: NoteMeta[]
  projectById: Map<string, Project>
  noteById: Map<string, NoteMeta>
  /** Child projects of each project, by name. Key '' holds the top level. */
  children: Map<string, Project[]>
  /** Live notes directly inside each project, most recent first. */
  notesIn: Map<string, NoteMeta[]>
  /** Tags in use, by lower-case name. */
  tags: Map<string, TagInfo>
}

export interface TagInfo {
  name: string
  color: string
  count: number
}

/** Tag colours: a strong colour for text; chips tint their background from it. */
export const TAG_PALETTE = ['#9f6b53', '#d9730d', '#cb912f', '#448361', '#337ea9', '#9065b0', '#c14c8a', '#d44c47', '#787774']

export function tagColor(name: string, colors: Record<string, string>) {
  const key = name.toLowerCase()
  if (colors[key]) return colors[key]
  let h = 0
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return TAG_PALETTE[h % TAG_PALETTE.length]
}

const byName = (a: Project, b: Project) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

export function useLibrary(): Library {
  const projects = useSync((s) => s.projects)
  const notes = useSync((s) => s.notes)
  const ready = useSync((s) => s.ready)
  const tagColors = useSync((s) => s.tagColors)

  return useMemo(() => {
    const children = new Map<string, Project[]>()
    for (const p of projects) {
      const key = p.parentId ?? ''
      if (!children.has(key)) children.set(key, [])
      children.get(key)!.push(p)
    }
    for (const list of children.values()) list.sort(byName)

    const live = notes.filter((n) => n.deletedAt === null).sort((a, b) => b.updatedAt - a.updatedAt)
    const trashed = notes.filter((n) => n.deletedAt !== null).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
    const notesIn = new Map<string, NoteMeta[]>()
    for (const n of live) {
      if (!n.projectId) continue
      if (!notesIn.has(n.projectId)) notesIn.set(n.projectId, [])
      notesIn.get(n.projectId)!.push(n)
    }
    // Inside a project, notes keep the order you dragged them into (else creation order), so edits do not reshuffle them.
    for (const list of notesIn.values()) list.sort((a, b) => orderOf(a) - orderOf(b))
    const tags = new Map<string, TagInfo>()
    for (const n of live)
      for (const t of n.tags ?? []) {
        const k = t.toLowerCase()
        const cur = tags.get(k)
        if (cur) cur.count++
        else tags.set(k, { name: t, color: tagColor(t, tagColors), count: 1 })
      }
    return {
      ready,
      tags: new Map([...tags].sort((a, b) => a[1].name.localeCompare(b[1].name, undefined, { sensitivity: 'base' }))),
      projects,
      notes,
      live,
      trashed,
      projectById: new Map(projects.map((p) => [p.id, p])),
      noteById: new Map(notes.map((n) => [n.id, n])),
      children,
      notesIn,
    }
  }, [projects, notes, ready, tagColors])
}

/* Tree helpers, shared by components and actions. */

export function subtreeIds(projects: Project[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId])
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

export function projectPath(projects: Project[], id: string | null): Project[] {
  const byId = new Map(projects.map((p) => [p.id, p]))
  const path: Project[] = []
  let cur = id ? byId.get(id) : undefined
  while (cur && path.length < 64) {
    path.unshift(cur)
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  }
  return path
}
