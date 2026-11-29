import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { Extension, type Editor, type Range } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion, { type SuggestionProps } from '@tiptap/suggestion'
import { NOTE_LINK } from '../../shared/markdown.ts'
import { uid } from '../api'
import { useStore } from '../store'
import { mutate, useSync } from '../sync'
import { projectPath } from '../data'
import { filterCommands, type BlockCommand } from './commands'
import * as I from '../components/Icons'

/*
 * Two pop-up pickers that follow the caret: "/" for blocks and "[[" for links
 * to other notes. Both use TipTap's Suggestion plugin; this file only draws
 * the list and handles the keys.
 */

type NoteItem = { kind: 'note'; id: string; title: string; sub: string } | { kind: 'new'; title: string }
type Item = BlockCommand | NoteItem

interface SuggestState {
  open: boolean
  kind: 'slash' | 'link'
  items: Item[]
  index: number
  rect: DOMRect | null
  query: string
  command: ((item: Item) => void) | null
}

const useSuggest = create<SuggestState>(() => ({ open: false, kind: 'slash', items: [], index: 0, rect: null, query: '', command: null }))

function renderer(kind: SuggestState['kind']) {
  return () => {
    const sync = (p: SuggestionProps<Item>, reset: boolean) =>
      useSuggest.setState((s) => ({
        open: true,
        kind,
        items: p.items,
        index: reset ? 0 : Math.min(s.index, Math.max(0, p.items.length - 1)),
        rect: p.clientRect?.() ?? null,
        query: p.query,
        command: p.command,
      }))
    return {
      onStart: (p: SuggestionProps<Item>) => sync(p, true),
      onUpdate: (p: SuggestionProps<Item>) => sync(p, p.query !== useSuggest.getState().query),
      onKeyDown: ({ event }: { event: KeyboardEvent }) => {
        const s = useSuggest.getState()
        if (!s.open || !s.items.length) return false
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const d = event.key === 'ArrowDown' ? 1 : -1
          useSuggest.setState({ index: (s.index + d + s.items.length) % s.items.length })
          return true
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          s.command?.(s.items[s.index])
          return true
        }
        return false
      },
      onExit: () => useSuggest.setState({ open: false, command: null }),
    }
  }
}

/** "/" at the start of a block or after a space opens the block picker. Never inside code. */
export const SlashCommands = Extension.create({
  name: 'slashCommands',
  addProseMirrorPlugins() {
    return [
      Suggestion<Item>({
        editor: this.editor,
        pluginKey: new PluginKey('slash'),
        char: '/',
        allow: ({ state, range }) => {
          const $from = state.doc.resolve(range.from)
          return $from.parent.type.name !== 'codeBlock' && !$from.marks().some((m) => m.type.name === 'code')
        },
        items: ({ query }) => filterCommands(query),
        command: ({ editor, range, props }) => (props as BlockCommand).run(editor, range),
        render: renderer('slash'),
      }),
    ]
  },
})

function noteItems(query: string): NoteItem[] {
  const { notes, projects } = useSync.getState()
  const sel = useStore.getState().selection
  const self = sel?.kind === 'note' ? sel.id : null
  const q = query.trim().toLowerCase()
  const hits = notes
    .filter((n) => n.deletedAt === null && n.id !== self && (n.title || 'untitled').toLowerCase().includes(q))
    .sort((a, b) => Number((b.title || '').toLowerCase().startsWith(q)) - Number((a.title || '').toLowerCase().startsWith(q)) || b.updatedAt - a.updatedAt)
    .slice(0, 8)
    .map((n): NoteItem => ({ kind: 'note', id: n.id, title: n.title || 'Untitled', sub: projectPath(projects, n.projectId).map((p) => p.name).join(' / ') || 'No project' }))
  const exact = notes.some((n) => n.deletedAt === null && n.title.toLowerCase() === q)
  return q && !exact ? [...hits, { kind: 'new', title: query.trim() }] : hits
}

function linkNote(editor: Editor, range: Range, item: NoteItem) {
  let id: string
  if (item.kind === 'new') {
    // A new note next to this one, created quietly so you keep writing here.
    id = uid()
    const sel = useStore.getState().selection
    const here = sel?.kind === 'note' ? useSync.getState().notes.find((n) => n.id === sel.id) : undefined
    mutate({ kind: 'createNote', note: { id, projectId: here?.projectId ?? null, title: item.title, starred: false, important: false, createdAt: Date.now() } })
  } else id = item.id
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent([
      { type: 'text', text: item.title, marks: [{ type: 'link', attrs: { href: NOTE_LINK + id } }] },
      { type: 'text', text: ' ' },
    ])
    .run()
}

/** "[[" opens a picker of notes to link to. */
export const NoteLinks = Extension.create({
  name: 'noteLinks',
  addProseMirrorPlugins() {
    return [
      Suggestion<Item>({
        editor: this.editor,
        pluginKey: new PluginKey('noteLinks'),
        char: '[[',
        allowSpaces: true,
        allowedPrefixes: null,
        allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== 'codeBlock',
        items: ({ query }) => noteItems(query.replace(/\]+$/, '')),
        command: ({ editor, range, props }) => linkNote(editor, range, props as NoteItem),
        render: renderer('link'),
      }),
    ]
  },
})

/** Draws whichever picker is open, next to the caret. */
export function SuggestMenu() {
  const s = useSuggest()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: -9999, left: -9999 })

  useLayoutEffect(() => {
    if (!s.open || !s.rect || !ref.current) return
    const m = ref.current.getBoundingClientRect()
    let top = s.rect.bottom + 6
    if (top + m.height > window.innerHeight - 8) top = Math.max(8, s.rect.top - m.height - 6)
    const left = Math.max(8, Math.min(s.rect.left - 4, window.innerWidth - m.width - 8))
    setPos({ top, left })
  }, [s.open, s.rect, s.items.length])

  useEffect(() => {
    ref.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })
  }, [s.index])

  if (!s.open || !s.rect) return null
  return createPortal(
    <div ref={ref} className="suggest" role="listbox" aria-label={s.kind === 'slash' ? 'Insert a block' : 'Link to a note'} style={{ top: pos.top, left: pos.left }}>
      {s.kind === 'link' && <div className="suggest-head">Link to a note</div>}
      {s.items.length === 0 && <div className="suggest-empty">{s.kind === 'slash' ? 'No matching blocks' : 'No notes yet'}</div>}
      {s.items.map((it, i) => {
        const pick = () => s.command?.(it)
        const cls = 'suggest-item' + (i === s.index ? ' sel' : '')
        const common = { role: 'option', 'aria-selected': i === s.index, className: cls, onMouseDown: (e: React.MouseEvent) => e.preventDefault(), onMouseMove: () => i !== s.index && useSuggest.setState({ index: i }), onClick: pick }
        if ('run' in it)
          return (
            <button key={it.id} type="button" {...common}>
              <span className="suggest-icon">{it.icon}</span>
              <span className="suggest-text">
                <span className="suggest-label">{it.label}</span>
                <span className="suggest-desc">{it.desc}</span>
              </span>
              {it.hint && <span className="suggest-hint">{it.hint}</span>}
            </button>
          )
        return (
          <button key={it.kind === 'note' ? it.id : 'new'} type="button" {...common}>
            <span className="suggest-icon">{it.kind === 'note' ? <I.Notes /> : <I.Plus />}</span>
            <span className="suggest-text">
              <span className="suggest-label">{it.kind === 'note' ? it.title : `New note "${it.title}"`}</span>
              <span className="suggest-desc">{it.kind === 'note' ? it.sub : 'Create it and link to it'}</span>
            </span>
          </button>
        )
      })}
    </div>,
    document.body,
  )
}
