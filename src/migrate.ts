import Dexie from 'dexie'
import { api } from './api'
import { ask, toast } from './components/Dialogs'
import { refresh } from './sync'

/*
 * Before the server existed, notes lived only in this browser (IndexedDB
 * database "sonatelle"). The first time the app reaches the server, offer to
 * bring those notes over. Sample notes are skipped: the server has its own.
 */

const FLAG = 'sonatelle:migrated'
const SAMPLE_TITLES = new Set([
  'Welcome to Sonatelle',
  'A note inside a sub-project',
  'A loose thought',
  'Practice log',
  'Theory scraps',
  'Blackbird',
  'Wish You Were Here intro',
  'Learning list',
  'Strings and setup',
  'Pedalboard ideas',
  'Legendary animals',
  'Perfect pelts',
  'The stable',
  'Places to ride back to',
  'Song idea, drop D',
  'How Sonatelle works',
])

interface OldProject {
  id: string
  name: string
  parentId: string | null
  starred: boolean
  createdAt: number
  updatedAt: number
}
interface OldNote {
  id: string
  title: string
  projectId: string | null
  starred: boolean
  important: boolean
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

let running = false

export async function migrateBrowserNotes() {
  if (running) return
  try {
    if (localStorage.getItem(FLAG)) return
  } catch {
    return
  }
  running = true
  try {
    if (!(await Dexie.exists('sonatelle'))) {
      localStorage.setItem(FLAG, 'none')
      return
    }
    const old = new Dexie('sonatelle')
    old.version(1).stores({ projects: 'id, parentId', notes: 'id, projectId, updatedAt', bodies: 'id' })
    await old.open()
    const projects = (await old.table('projects').toArray()) as OldProject[]
    const notes = ((await old.table('notes').toArray()) as OldNote[]).filter((n) => !SAMPLE_TITLES.has(n.title) && (n.title.trim() || n.deletedAt === null))
    if (!notes.length) {
      old.close()
      localStorage.setItem(FLAG, 'nothing')
      return
    }
    // Keep only the projects these notes need, with their parents.
    const byId = new Map(projects.map((p) => [p.id, p]))
    const needed = new Set<string>()
    for (const n of notes) {
      let cur = n.projectId ? byId.get(n.projectId) : undefined
      while (cur && !needed.has(cur.id)) {
        needed.add(cur.id)
        cur = cur.parentId ? byId.get(cur.parentId) : undefined
      }
    }
    const bodies = await old.table('bodies').bulkGet(notes.map((n) => n.id))
    old.close()

    const ok = await ask.confirm({
      title: 'Bring your notes over?',
      body: `This browser has ${notes.length} note${notes.length === 1 ? '' : 's'} from before Sonatelle had a server. Copy them in so they are backed up and available everywhere?`,
      confirm: 'Copy them in',
    })
    if (!ok) {
      localStorage.setItem(FLAG, 'declined')
      return
    }
    await api('POST', '/import?mode=merge', {
      app: 'sonatelle',
      version: 1,
      projects: projects.filter((p) => needed.has(p.id)),
      notes,
      bodies: bodies.filter(Boolean),
    })
    localStorage.setItem(FLAG, 'done')
    await refresh()
    toast('Your notes are on the server now.')
  } catch (e) {
    console.warn('migration skipped', e)
  } finally {
    running = false
  }
}
