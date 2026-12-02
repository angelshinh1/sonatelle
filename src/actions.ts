import { uid } from './api'
import { orderOf, projectPath, subtreeIds, type NoteMeta, type Project } from './data'
import { ask, toast } from './components/Dialogs'
import { GROUPS, useStore } from './store'
import { loadBody, mutate, useSync } from './sync'
import { NOTE_LINK, toMarkdown } from '../shared/markdown.ts'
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

/** Blank notes created on this device and not opened yet: they need no body fetch. */
export const freshNotes = new Set<string>()

/** Starts a new note, inside a project or loose. */
export function newNote(projectId: string | null = null, init: { title?: string } = {}) {
  const id = uid()
  freshNotes.add(id)
  mutate({ kind: 'createNote', note: { id, projectId, title: init.title ?? '', starred: false, important: false, createdAt: Date.now() } })
  if (projectId) reveal({ projectId })
  else useStore.getState().expand([GROUPS.all])
  if (!init.title) useStore.setState({ focusTitleOf: id })
  useStore.setState({ reading: false })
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

export function setNote(n: NoteMeta, patch: Partial<Pick<NoteMeta, 'starred' | 'important' | 'title'>>) {
  mutate({ kind: 'patchNote', id: n.id, patch })
}

export async function moveNote(note: NoteMeta) {
  const target = await ask.pickProject({ title: 'Move note', body: 'Choose a project for this note.', rootLabel: 'No project' })
  if (target === undefined || target === note.projectId) return
  mutate({ kind: 'patchNote', id: note.id, patch: { projectId: target } })
  reveal({ noteId: note.id })
  toast('Note moved')
}

/** Drops a note just before or after another in a project's list, moving it into that project if needed. */
export function placeNote(noteId: string, projectId: string, list: NoteMeta[], targetId: string, after: boolean) {
  const note = useSync.getState().notes.find((n) => n.id === noteId)
  if (!note || noteId === targetId) return
  const rest = list.filter((n) => n.id !== noteId)
  const t = rest.findIndex((n) => n.id === targetId)
  if (t < 0) return
  const i = t + (after ? 1 : 0)
  const prev = rest[i - 1]
  const next = rest[i]
  const move = note.projectId !== projectId ? { projectId } : {}
  const position = prev && next ? (orderOf(prev) + orderOf(next)) / 2 : prev ? orderOf(prev) + 1024 : orderOf(next) - 1024
  if (!prev || !next || (position > orderOf(prev) && position < orderOf(next))) {
    mutate({ kind: 'patchNote', id: noteId, patch: { ...move, position } })
  } else {
    // No room left between the two (same timestamp, or many drops into one gap): renumber the list.
    const order = [...rest.slice(0, i), note, ...rest.slice(i)]
    order.forEach((n, k) => mutate({ kind: 'patchNote', id: n.id, patch: { ...(n.id === noteId ? move : {}), position: (k + 1) * 1024 } }))
  }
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

/** Opens a note by id (from a link inside another note), if it still exists. */
export function openNoteById(id: string) {
  const n = lib().notes.find((x) => x.id === id)
  if (!n) return toast('That note no longer exists')
  if (n.deletedAt !== null) toast('That note is in the Trash')
  reveal({ noteId: id })
  useStore.getState().openNote(id)
}

/** Opens the note and its Export as PDF dialog (printing needs the note on screen). */
export function exportPdf(n: NoteMeta) {
  openNoteById(n.id)
  useStore.getState().set({ pdfFor: n.id, focus: false })
}

export async function renameNote(n: NoteMeta) {
  const sel = useStore.getState().selection
  if (sel?.kind === 'note' && sel.id === n.id) {
    window.dispatchEvent(new CustomEvent('sonatelle:rename', { detail: n.id }))
    return
  }
  const title = await ask.prompt({ title: 'Rename note', initial: n.title, placeholder: 'Untitled', confirm: 'Rename' })
  if (title !== null && title !== n.title) mutate({ kind: 'patchNote', id: n.id, patch: { title } })
}

export async function duplicateNote(n: NoteMeta) {
  const body = await loadBody(n.id)
  const id = uid()
  mutate({ kind: 'createNote', note: { id, projectId: n.projectId, title: `${n.title || 'Untitled'} copy`, starred: false, important: false, createdAt: Date.now(), tags: n.tags } })
  if (body?.content) mutate({ kind: 'saveBody', id, content: body.content, text: body.text })
  reveal({ noteId: id })
  useStore.getState().openNote(id)
  toast('Duplicated')
}

export function setTags(n: NoteMeta, tags: string[]) {
  const seen = new Set<string>()
  const clean = tags.map((t) => t.replace(/\s+/g, ' ').trim().replace(/^#+/, '').slice(0, 40)).filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
  mutate({ kind: 'patchNote', id: n.id, patch: { tags: clean.slice(0, 20) } })
}

export function setTagColor(name: string, color: string | null) {
  mutate({ kind: 'setTagColor', name, color })
}

export const editTags = (n: NoteMeta) => ask.tags({ noteId: n.id })

/** Copies a link that pastes into any note as a link to this one. */
export async function copyNoteLink(n: NoteMeta) {
  const title = n.title || 'Untitled'
  const href = NOTE_LINK + n.id
  const md = `[${title.replace(/[[\]]/g, '')}](${href})`
  try {
    if (typeof ClipboardItem !== 'undefined') {
      const a = document.createElement('a')
      a.href = href
      a.textContent = title
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([a.outerHTML], { type: 'text/html' }), 'text/plain': new Blob([md], { type: 'text/plain' }) })])
    } else await navigator.clipboard.writeText(md)
    toast('Link copied. Paste it into any note.')
  } catch {
    toast('Copying needs clipboard access')
  }
}

async function noteMarkdown(n: NoteMeta) {
  const b = await loadBody(n.id)
  return `# ${n.title || 'Untitled'}\n\n${toMarkdown(b?.content ?? null)}`
}

export async function copyMarkdown(n: NoteMeta) {
  try {
    await navigator.clipboard.writeText(await noteMarkdown(n))
    toast('Copied as Markdown')
  } catch {
    toast('Copying needs clipboard access')
  }
}

export async function exportNote(n: NoteMeta) {
  const blob = new Blob([await noteMarkdown(n)], { type: 'text/markdown' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${(n.title || 'Untitled').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.md`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
