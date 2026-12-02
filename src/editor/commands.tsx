import type { ReactNode } from 'react'
import type { Editor, Range } from '@tiptap/react'
import { Fragment, type Node } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { ask } from '../components/Dialogs'
import { askBookmark } from './bookmark'
import * as I from '../components/Icons'

/** One insertable or convertible block, shared by the slash menu, block menu and toolbar. */
export interface BlockCommand {
  id: string
  label: string
  desc: string
  icon: ReactNode
  keywords?: string
  hint?: string
  /** Shown in "Turn into" menus. */
  convert?: boolean
  run: (editor: Editor, range?: Range) => void
}

const mod = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘' : 'Ctrl'
export const MOD = mod
export const SHIFT = mod === '⌘' ? '⇧' : 'Shift'
export const ALT = mod === '⌘' ? '⌥' : 'Alt'

const start = (editor: Editor, range?: Range) => (range ? editor.chain().focus().deleteRange(range) : editor.chain().focus())

/** Leaves any list, quote or callout so the block can be retyped cleanly. */
const plain = (editor: Editor, range?: Range) => start(editor, range).clearNodes()

/**
 * Inside a list, turns just the caret's item into another kind of list where it stands, so nesting and
 * the items around it stay put (leaving the list first would flatten everything under its parent).
 * Returns false outside a list, for the usual convert.
 */
function relist(editor: Editor, kind: 'bulletList' | 'orderedList' | 'taskList'): boolean {
  const { state } = editor
  const { $from } = state.selection
  for (let d = $from.depth; d > 1; d--) {
    const item = $from.node(d)
    if (item.type.name !== 'listItem' && item.type.name !== 'taskItem') continue
    const list = $from.node(d - 1)
    if (list.type.name === kind) return true
    const i = $from.index(d - 1)
    const slice = (a: number, b: number) => {
      const out: Node[] = []
      for (let k = a; k < b; k++) out.push(list.child(k))
      return Fragment.fromArray(out)
    }
    let made: Node
    try {
      made = state.schema.nodes[kind].create(null, state.schema.nodes[kind === 'taskList' ? 'taskItem' : 'listItem'].createChecked(null, item.content))
    } catch {
      return false
    }
    const parts = [...(i > 0 ? [list.copy(slice(0, i))] : []), made, ...(i < list.childCount - 1 ? [list.copy(slice(i + 1, list.childCount))] : [])]
    const pos = $from.before(d - 1)
    const tr = state.tr.replaceWith(pos, pos + list.nodeSize, parts)
    // Each split before the item adds a closing and an opening tag.
    tr.setSelection(TextSelection.create(tr.doc, $from.pos + (i > 0 ? 2 : 0)))
    editor.view.dispatch(tr.scrollIntoView())
    editor.view.focus()
    return true
  }
  return false
}

const toList = (kind: 'bulletList' | 'orderedList' | 'taskList', fallback: (e: Editor) => boolean) => (e: Editor, r?: Range) => {
  if (r) e.chain().focus().deleteRange(r).run()
  if (!relist(e, kind)) fallback(e)
}

export async function insertMath(editor: Editor, display: boolean, range?: Range) {
  const sel = range ? '' : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ')
  if (range) editor.chain().focus().deleteRange(range).run()
  const latex = await ask.math({ latex: sel, display })
  if (!latex) return editor.commands.focus()
  const c = editor.chain().focus()
  if (display) c.insertBlockMath({ latex }).run()
  else c.insertInlineMath({ latex }).run()
}

export async function editLink(editor: Editor, range?: Range) {
  if (range) editor.chain().focus().deleteRange(range).run()
  const prev = editor.getAttributes('link').href as string | undefined
  const url = await ask.prompt({ title: prev ? 'Edit link' : 'Add a link', initial: prev ?? '', placeholder: 'https://', confirm: 'Link' })
  if (!url) return editor.commands.focus()
  const href = /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('/') || url.startsWith('#') ? url : 'https://' + url
  if (editor.state.selection.empty && !editor.isActive('link')) {
    editor.chain().focus().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href } }] }).insertContent(' ').run()
  } else editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
}

export const COMMANDS: BlockCommand[] = [
  { id: 'text', label: 'Text', desc: 'Plain paragraph', icon: <I.Text />, keywords: 'paragraph p normal', convert: true, run: (e, r) => plain(e, r).setParagraph().run() },
  { id: 'h1', label: 'Heading 1', desc: 'Large section heading', icon: <I.H1 />, keywords: 'title h1 #', hint: '#', convert: true, run: (e, r) => plain(e, r).setHeading({ level: 1 }).run() },
  { id: 'h2', label: 'Heading 2', desc: 'Medium section heading', icon: <I.H2 />, keywords: 'subtitle h2 ##', hint: '##', convert: true, run: (e, r) => plain(e, r).setHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Heading 3', desc: 'Small section heading', icon: <I.H3 />, keywords: 'h3 ###', hint: '###', convert: true, run: (e, r) => plain(e, r).setHeading({ level: 3 }).run() },
  { id: 'bullet', label: 'Bulleted list', desc: 'A simple list', icon: <I.List />, keywords: 'ul unordered - *', hint: '-', convert: true, run: toList('bulletList', (e) => plain(e).toggleBulletList().run()) },
  { id: 'numbered', label: 'Numbered list', desc: 'A list with numbers', icon: <I.ListOrdered />, keywords: 'ol ordered 1.', hint: '1.', convert: true, run: toList('orderedList', (e) => plain(e).toggleOrderedList().run()) },
  { id: 'todo', label: 'Checklist', desc: 'Track tasks with checkboxes', icon: <I.Todo />, keywords: 'todo task checkbox [ ]', hint: '[ ]', convert: true, run: toList('taskList', (e) => plain(e).toggleTaskList().run()) },
  { id: 'quote', label: 'Quote', desc: 'Words someone said or wrote', icon: <I.Quote />, keywords: 'blockquote citation >', hint: '>', convert: true, run: (e, r) => plain(e, r).toggleBlockquote().run() },
  { id: 'callout', label: 'Callout', desc: 'Make a point stand out', icon: <I.Callout />, keywords: 'note info tip warning aside box', convert: true, run: (e, r) => plain(e, r).setCallout().run() },
  { id: 'code', label: 'Code block', desc: 'Code with syntax highlighting', icon: <I.Code />, keywords: 'snippet pre ```', hint: '```', convert: true, run: (e, r) => plain(e, r).setCodeBlock().run() },
  { id: 'toggle', label: 'Collapsible section', desc: 'Content you can fold away', icon: <I.Toggle />, keywords: 'toggle details fold accordion', run: (e, r) => start(e, r).setDetails().updateAttributes('details', { open: true }).run() },
  { id: 'divider', label: 'Divider', desc: 'A quiet section break', icon: <I.Divider />, keywords: 'hr rule line separator ---', hint: '---', run: (e, r) => start(e, r).setHorizontalRule().run() },
  { id: 'table', label: 'Table', desc: 'Rows and columns', icon: <I.Table />, keywords: 'grid spreadsheet', run: (e, r) => start(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  {
    id: 'image',
    label: 'Image',
    desc: 'Upload from your computer',
    icon: <I.Image />,
    keywords: 'picture photo upload screenshot',
    run: (e, r) => {
      if (r) e.chain().focus().deleteRange(r).run()
      ;(e.storage as unknown as { uploads: { pick: () => void } }).uploads.pick()
    },
  },
  { id: 'math-inline', label: 'Inline equation', desc: 'LaTeX inside a sentence', icon: <I.Sigma />, keywords: 'latex math formula katex $', hint: '$', run: (e, r) => void insertMath(e, false, r) },
  { id: 'math-block', label: 'Block equation', desc: 'A centred LaTeX formula', icon: <I.Sigma />, keywords: 'latex math formula katex display $$', hint: '$$', run: (e, r) => void insertMath(e, true, r) },
  { id: 'link', label: 'Link', desc: 'Link to a web page', icon: <I.Link />, keywords: 'url href web', run: (e, r) => void editLink(e, r) },
  {
    id: 'bookmark',
    label: 'Bookmark',
    desc: 'A web link as a card with a preview',
    icon: <I.Bookmark />,
    keywords: 'embed url preview card web',
    run: (e, r) => {
      if (r) e.chain().focus().deleteRange(r).run()
      void askBookmark(e)
    },
  },
  {
    id: 'note-link',
    label: 'Link to a note',
    desc: 'Type [[ to search your notes',
    icon: <I.Notes />,
    keywords: 'internal backlink wiki [[',
    hint: '[[',
    run: (e, r) => start(e, r).insertContent('[[').run(),
  },
]

export const commandById = (id: string) => COMMANDS.find((c) => c.id === id)!

export function filterCommands(query: string): BlockCommand[] {
  const q = query.toLowerCase().trim()
  if (!q) return COMMANDS
  const score = (c: BlockCommand) => {
    const label = c.label.toLowerCase()
    if (label.startsWith(q)) return 0
    if (label.split(' ').some((w) => w.startsWith(q))) return 1
    if ((c.keywords ?? '').split(' ').some((w) => w.startsWith(q))) return 2
    if (label.includes(q) || c.desc.toLowerCase().includes(q)) return 3
    return 9
  }
  return COMMANDS.map((c) => [c, score(c)] as const)
    .filter(([, s]) => s < 9)
    .sort((a, b) => a[1] - b[1])
    .map(([c]) => c)
}

/** Which "turn into" option describes the block the caret is in. */
export function activeKind(editor: Editor): string {
  if (editor.isActive('codeBlock')) return 'code'
  if (editor.isActive('heading', { level: 1 })) return 'h1'
  if (editor.isActive('heading', { level: 2 })) return 'h2'
  if (editor.isActive('heading', { level: 3 })) return 'h3'
  if (editor.isActive('taskList')) return 'todo'
  if (editor.isActive('orderedList')) return 'numbered'
  if (editor.isActive('bulletList')) return 'bullet'
  if (editor.isActive('callout')) return 'callout'
  if (editor.isActive('blockquote')) return 'quote'
  return 'text'
}
