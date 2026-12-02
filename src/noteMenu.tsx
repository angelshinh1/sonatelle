import type { NoteMeta } from '../shared/types.ts'
import type { MenuEntry } from './components/Menu'
import { useStore } from './store'
import * as act from './actions'
import * as I from './components/Icons'

/** Everything you can do to a note, for its context menu, the sidebar and lists. */
export function noteMenu(n: NoteMeta, opts: { flush?: () => void; onHistory?: () => void; open?: boolean } = {}): MenuEntry[] {
  if (n.deletedAt !== null)
    return [
      opts.open && { label: 'Open', icon: <I.Notes />, onSelect: () => act.openNoteById(n.id) },
      { label: 'Restore', icon: <I.Restore />, onSelect: () => act.restoreNote(n) },
      'sep',
      { label: 'Delete forever', icon: <I.Trash />, danger: true, onSelect: () => act.deleteForever(n) },
    ]
  return [
    opts.open && { label: 'Open', icon: <I.Notes />, onSelect: () => act.openNoteById(n.id) },
    { label: 'Rename', icon: <I.Edit />, onSelect: () => act.renameNote(n) },
    { label: 'Duplicate', icon: <I.Copy />, onSelect: () => (opts.flush?.(), act.duplicateNote(n)) },
    { label: 'Move to', icon: <I.Move />, onSelect: () => act.moveNote(n) },
    'sep',
    { label: n.starred ? 'Unstar' : 'Star', icon: <I.Star />, onSelect: () => act.setNote(n, { starred: !n.starred }) },
    { label: n.important ? 'Unmark important' : 'Mark important', icon: <I.Pick />, onSelect: () => act.setNote(n, { important: !n.important }) },
    { label: 'Tags', icon: <I.Tag />, onSelect: () => act.editTags(n) },
    'sep',
    { label: 'Copy link to note', icon: <I.Link />, onSelect: () => act.copyNoteLink(n) },
    opts.onHistory && { label: 'History', icon: <I.Clock />, onSelect: opts.onHistory },
    { label: 'Copy as Markdown', icon: <I.Notes />, onSelect: () => (opts.flush?.(), act.copyMarkdown(n)) },
    { label: 'Export as Markdown', icon: <I.Download />, onSelect: () => (opts.flush?.(), act.exportNote(n)) },
    { label: 'Export as PDF', icon: <I.Download />, onSelect: () => (opts.flush?.(), act.exportPdf(n)) },
    'sep',
    {
      label: 'Move to Trash',
      icon: <I.Trash />,
      danger: true,
      onSelect: () => {
        opts.flush?.()
        act.trashNote(n)
        if (useStore.getState().focus) useStore.getState().set({ focus: false })
      },
    },
  ]
}
