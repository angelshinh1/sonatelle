import { uid } from './api'
import { projectPath, subtreeIds, type NoteMeta, type Project } from './data'
import { ask, toast } from './components/Dialogs'
import { GROUPS, useStore } from './store'
import { mutate, useSync } from './sync'
import { plural } from './lib/text'

const lib = () => useSync.getState()

/** Opens the sidebar down to a note or project so it can be seen. */
export function reveal(target: { noteId?: string; projectId?: string | null }) {
  let projectId = target.projectId ?? null
  if (target.noteId) projectId = lib().notes.find((n) => n.id === target.noteId)?.projectId ?? null
  const ids: string[] = [GROUPS.projects]
  if (projectId) ids.push(...projectPath(lib().projects, projectId).map((p) => p.id))
  useStore.getState().expand(ids)
}

export function openProject(id: string) {
  reveal({ projectId: id })
  useStore.getState().openProject(id)
}

/** Starts a new note, inside a project or loose. */
export function newNote(projectId: string | null = null, init: { title?: string } = {}) {
  const id = uid()
  mutate({ kind: 'createNote', note: { id, projectId, title: init.title ?? '', starred: false, important: false, createdAt: Date.now() } })
  if (projectId) reveal({ projectId })
  else useStore.getState().expand([GROUPS.all])
  if (!init.title) useStore.setState({ focusTitleOf: id })
  useStore.getState().openNote(id)
  return id
}

export async function newProject(parentId: string | null) {
  const name = await ask.prompt({
    title: parentId ? 'New sub-project' : 'New project',
    placeholder: 'Project name',
    confirm: 'Create',
  })
  if (!name) return
  const id = uid()
  mutate({ kind: 'createProject', project: { id, name, parentId, description: '' } })
  openProject(id)
}

export async function renameProject(p: Project) {
  const name = await ask.prompt({ title: 'Rename project', initial: p.name, confirm: 'Rename' })
  if (name && name !== p.name) mutate({ kind: 'patchProject', id: p.id, patch: { name } })
}

export function setProject(p: Project, patch: Partial<Pick<Project, 'name' | 'description' | 'starred'>>) {
  mutate({ kind: 'patchProject', id: p.id, patch })
}

export async function moveProject(p: Project) {
  const parent = await ask.pickProject({
    title: `Move ${p.name}`,
    body: 'Choose where this project should live.',
    excludeSubtreeOf: p.id,
    rootLabel: 'Top level',
  })
  if (parent === undefined || parent === p.parentId) return
  mutate({ kind: 'patchProject', id: p.id, patch: { parentId: parent } })
  reveal({ projectId: p.id })
  toast('Project moved')
}

export async function deleteProject(p: Project) {
  const { projects, notes } = lib()
  const ids = subtreeIds(projects, p.id)
  const subs = ids.size - 1
  const count = notes.filter((n) => n.deletedAt === null && n.projectId && ids.has(n.projectId)).length
  const lines: string[] = []
  if (subs) lines.push(`This also removes its ${plural(subs, 'sub-project')}.`)
  if (count) lines.push(`${plural(count, 'note')} will go to the Trash, where you can restore them.`)
  const ok = await ask.confirm({
    title: `Delete ${p.name}?`,
    body: lines.length ? lines.join(' ') : 'This project is empty.',
    confirm: 'Delete project',
    danger: true,
  })
  if (!ok) return
  mutate({ kind: 'deleteProject', id: p.id })
  const sel = useStore.getState().selection
  if (sel?.kind === 'project' && ids.has(sel.id)) useStore.getState().select(p.parentId ? { kind: 'project', id: p.parentId } : null)
  toast(`Deleted ${p.name}`)
}

export function setNote(n: NoteMeta, patch: Partial<Pick<NoteMeta, 'starred' | 'important'>>) {
  mutate({ kind: 'patchNote', id: n.id, patch })
}

export async function moveNote(note: NoteMeta) {
  const target = await ask.pickProject({ title: 'Move note', body: 'Choose a project for this note.', rootLabel: 'No project' })
  if (target === undefined || target === note.projectId) return
  mutate({ kind: 'patchNote', id: note.id, patch: { projectId: target } })
  reveal({ noteId: note.id })
  toast('Note moved')
}

export function moveNoteTo(noteId: string, projectId: string | null) {
  mutate({ kind: 'patchNote', id: noteId, patch: { projectId } })
  if (projectId) useStore.getState().expand([projectId])
}

export function moveProjectTo(projectId: string, parentId: string | null): boolean {
  if (parentId && subtreeIds(lib().projects, projectId).has(parentId)) return false
  mutate({ kind: 'patchProject', id: projectId, patch: { parentId } })
  if (parentId) useStore.getState().expand([parentId])
  return true
}

export function trashNote(note: NoteMeta) {
  mutate({ kind: 'trashNote', id: note.id })
  const s = useStore.getState()
  if (s.selection?.kind === 'note' && s.selection.id === note.id) s.select(note.projectId ? { kind: 'project', id: note.projectId } : null)
  toast('Moved to Trash', {
    label: 'Undo',
    run: () => {
      mutate({ kind: 'restoreNote', id: note.id })
      useStore.getState().openNote(note.id)
    },
  })
}

export function restoreNote(note: NoteMeta) {
  mutate({ kind: 'restoreNote', id: note.id })
}

export async function deleteForever(note: NoteMeta) {
  const ok = await ask.confirm({
    title: 'Delete forever?',
    body: `${note.title || 'Untitled'} will be gone for good, history included. This can't be undone.`,
    confirm: 'Delete forever',
    danger: true,
  })
  if (!ok) return
  mutate({ kind: 'deleteNote', id: note.id })
  const s = useStore.getState()
  if (s.selection?.kind === 'note' && s.selection.id === note.id) s.select(null)
}

/** Quietly removes a note that never got any words. */
export function discardEmpty(id: string) {
  mutate({ kind: 'deleteNote', id })
}

export async function emptyTrash(count: number) {
  const ok = await ask.confirm({
    title: 'Empty the Trash?',
    body: `${plural(count, 'note')} will be deleted for good. This can't be undone.`,
    confirm: 'Empty Trash',
    danger: true,
  })
  if (!ok) return
  const trashed = new Set(lib().notes.filter((n) => n.deletedAt !== null).map((n) => n.id))
  mutate({ kind: 'emptyTrash' })
  const s = useStore.getState()
  if (s.selection?.kind === 'note' && trashed.has(s.selection.id)) s.select(null)
}
