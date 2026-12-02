import { useCallback, useEffect, useRef, useState } from 'react'
import { useAutosize } from '../lib/autosize'
import type { Editor, JSONContent } from '@tiptap/react'
import type { DocNode } from '../../shared/markdown.ts'
import type { ChangeEvent, NoteMeta } from '../../shared/types.ts'
import { api } from '../api'
import { projectPath, useLibrary } from '../data'
import { useStore } from '../store'
import { bodyVersions, loadBody, mutate, pendingBody, remote, useSync } from '../sync'
import * as act from '../actions'
import { fullDate, plural, relativeTime, wordCount } from '../lib/text'
import { toast } from './Dialogs'
import { Body } from './Editor'
import { Outline } from './Outline'
import { HistoryDialog } from './HistoryDialog'
import { MenuButton } from './Menu'
import { TagEditor } from './Tags'
import { noteMenu } from '../noteMenu'
import { COMMANDS, MOD } from '../editor/commands'
import * as I from './Icons'
import { NavButton } from './Sidebar'
import { PdfDialog } from './PdfDialog'

const SAVE_DELAY = 450

/** Moves the caret to the start of the body now (TipTap's focus waits a frame, and keys typed meanwhile would go astray). */
function focusStart(ed: Editor) {
  ed.commands.setTextSelection(1)
  ed.view.focus()
}
const INSERTABLE = ['h1', 'h2', 'h3', 'todo', 'bullet', 'numbered', 'quote', 'callout', 'code', 'toggle', 'table', 'image', 'bookmark', 'math-inline', 'math-block', 'divider']

export function NoteView({ note }: { note: NoteMeta }) {
  const lib = useLibrary()
  const settings = useStore((s) => s.settings)
  const focus = useStore((s) => s.focus)
  const pdfFor = useStore((s) => s.pdfFor)
  const reading = useStore((s) => s.reading)
  const set = useStore((s) => s.set)
  const status = useSync((s) => s.status)
  const queued = useSync((s) => s.pending)
  const trashed = note.deletedAt !== null
  const locked = trashed || reading

  const [body, setBody] = useState<{ content: DocNode | null; text: string } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [title, setTitle] = useState(note.title)
  const [text, setText] = useState('')
  const [typing, setTyping] = useState(false)
  const [history, setHistory] = useState(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const wantBody = useRef(false)

  // Unsent edits, flushed after a pause, when the note closes or the tab hides.
  const pending = useRef<{ title?: string; content?: JSONContent; text?: string }>({})
  const timer = useRef<number>(undefined)

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    const p = pending.current
    pending.current = {}
    setTyping(false)
    if (p.content) {
      mutate({ kind: 'saveBody', id: note.id, content: p.content as DocNode, text: p.text ?? '', title: p.title, baseVersion: bodyVersions.get(note.id) })
    } else if (p.title !== undefined) {
      mutate({ kind: 'patchNote', id: note.id, patch: { title: p.title } })
    }
  }, [note.id])

  const schedule = () => {
    setTyping(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, SAVE_DELAY)
  }

  // Load the body (from a waiting local save, the server, or the offline cache).
  useEffect(() => {
    let live = true
    // A blank note made a moment ago on this device has no body anywhere yet: open it straight away.
    if (act.freshNotes.delete(note.id) && !pendingBody(note.id)) {
      setBody({ content: null, text: '' })
      setText('')
      return
    }
    setBody(null)
    loadBody(note.id).then((b) => {
      if (!live) return
      setBody(b ?? { content: null, text: '' })
      setText(b?.text ?? '')
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id, reloadKey])

  // Someone else changed this note: reload it if nothing local is waiting.
  useEffect(() => {
    const onRemote = (ev: Event) => {
      const e = (ev as CustomEvent<ChangeEvent>).detail
      if (e.entity !== 'note' || e.entityId !== note.id || e.type !== 'note.updated') return
      if (Object.keys(pending.current).length || pendingBody(note.id)) {
        toast('This note also changed somewhere else. Your version is kept, and the other one is in History.')
        return
      }
      setReloadKey((k) => k + 1)
    }
    remote.addEventListener('change', onRemote)
    return () => remote.removeEventListener('change', onRemote)
  }, [note.id])

  // Keep the title in step with changes from elsewhere while not typing in it.
  useEffect(() => {
    if (pending.current.title === undefined && document.activeElement !== titleRef.current) setTitle(note.title)
  }, [note.title])

  // Flush on leave; quietly drop a note that never got a word.
  const latest = useRef({ title, text })
  latest.current = { title, text }
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('beforeunload', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('beforeunload', flush)
      flush()
      const { title: t, text: x } = latest.current
      if (!t.trim() && !x.trim() && note.deletedAt === null) {
        window.setTimeout(() => {
          const sel = useStore.getState().selection
          const n = useSync.getState().notes.find((m) => m.id === note.id)
          if (!(sel?.kind === 'note' && sel.id === note.id) && !n?.tags.length) act.discardEmpty(note.id)
        }, 0)
      }
    }
  }, [flush, note.id, note.deletedAt])

  // A brand-new note puts the caret straight into its title.
  useEffect(() => {
    if (useStore.getState().focusTitleOf === note.id) {
      useStore.setState({ focusTitleOf: null })
      titleRef.current?.focus()
    }
  }, [note.id])

  // Rename from a menu puts the caret in the title.
  useEffect(() => {
    const onRename = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== note.id) return
      titleRef.current?.focus()
      titleRef.current?.select()
    }
    window.addEventListener('sonatelle:rename', onRename)
    return () => window.removeEventListener('sonatelle:rename', onRename)
  }, [note.id])

  // Typewriter mode: in focus, keep the line being written near the middle.
  useEffect(() => {
    if (!editor || !focus || !settings.typewriter) return
    // Only follow the keyboard: clicking or selecting text (to copy, say) must not move the page.
    let pointer = false
    const dom = editor.view.dom
    const onPointer = () => (pointer = true)
    const onKey = () => (pointer = false)
    dom.addEventListener('pointerdown', onPointer)
    dom.addEventListener('keydown', onKey)
    const center = () => {
      const el = scroller.current
      if (!el || !editor.isFocused || pointer || !editor.state.selection.empty) return
      const at = editor.view.coordsAtPos(editor.state.selection.head)
      const box = el.getBoundingClientRect()
      el.scrollTop += at.top - (box.top + box.height * 0.45)
    }
    editor.on('selectionUpdate', center)
    editor.on('update', center)
    return () => {
      dom.removeEventListener('pointerdown', onPointer)
      dom.removeEventListener('keydown', onKey)
      editor.off('selectionUpdate', center)
      editor.off('update', center)
    }
  }, [editor, focus, settings.typewriter])

  useAutosize(titleRef, title)

  const onBodyChange = useRef((json: JSONContent, plain: string) => {
    setText(plain)
    pending.current.content = json
    pending.current.text = plain
    schedule()
  })

  const path = projectPath(lib.projects, note.projectId)
  const count = wordCount(text)
  const minutes = Math.max(1, Math.round(count / 230))
  const saving = typing || queued > 0
  const saveLabel = trashed ? '' : saving ? (status === 'offline' ? 'Saved on this device' : 'Saving') : status === 'offline' ? 'Offline, saved here' : 'Saved'
  const meta = (n: NoteMeta) => noteMenu(n, { flush, onHistory: () => (flush(), setHistory(true)) })

  return (
    <main className="pane note-pane">
      <div className="pane-bar">
        <NavButton />
        <nav className="bar-crumbs" aria-label="Location">
          {path.map((p) => (
            <span key={p.id} className="crumb">
              <button onClick={() => act.openProject(p.id)}>{p.name}</button>
              <span className="crumb-sep">/</span>
            </span>
          ))}
          <span className={'crumb-here' + (title ? '' : ' untitled')}>{title || 'Untitled'}</span>
        </nav>
        <span className="spacer" />
        <span className={'save-state' + (saving ? ' busy' : '') + (status === 'offline' ? ' offline' : '')} aria-live="polite" title={saveLabel}>
          <span className="save-dot" />
          <span className="save-label">{saveLabel}</span>
        </span>
        {!trashed && (
          <>
            <button
              className="icon-btn star"
              aria-pressed={note.starred}
              aria-label={note.starred ? 'Unstar' : 'Star'}
              title={note.starred ? 'Unstar' : 'Star'}
              onClick={() => act.setNote(note, { starred: !note.starred })}
            >
              <I.Star filled={note.starred} size={17} />
            </button>
            <button
              className="icon-btn pick"
              aria-pressed={note.important}
              aria-label={note.important ? 'Unmark important' : 'Mark important'}
              title={note.important ? 'Unmark important' : 'Mark important'}
              onClick={() => act.setNote(note, { important: !note.important })}
            >
              <I.Pick filled={note.important} size={17} />
            </button>
            <button
              className="icon-btn"
              aria-pressed={reading}
              aria-label={reading ? 'Back to editing' : 'Read mode'}
              title={reading ? 'Back to editing' : 'Read mode: read without editing'}
              onClick={() => set({ reading: !reading })}
            >
              {reading ? <I.Edit size={16} /> : <I.Eye size={17} />}
            </button>
            {!reading && (
              <>
                <span className="bar-sep" />
                <button className="icon-btn hide-focus" aria-label="Insert image" title="Insert image" disabled={!editor} onClick={() => editor && COMMANDS.find((c) => c.id === 'image')!.run(editor)}>
                  <I.Image size={17} />
                </button>
                <MenuButton
                  label="Insert"
                  title="Insert a block (or type / in the text)"
                  className="icon-btn hide-focus"
                  icon={<I.Plus size={18} />}
                  items={() => [
                    { heading: 'Insert' },
                    ...INSERTABLE.map((id) => {
                      const c = COMMANDS.find((x) => x.id === id)!
                      return { label: c.label, icon: c.icon, hint: c.hint, onSelect: () => editor && c.run(editor) }
                    }),
                  ]}
                />
              </>
            )}
          </>
        )}
        <button
          className="icon-btn"
          aria-label={focus ? 'Exit focus mode' : 'Focus mode'}
          title={focus ? `Exit focus (${MOD} \\ or Esc)` : `Focus mode (${MOD} \\)`}
          onClick={() => set({ focus: !focus })}
        >
          {focus ? <I.Collapse size={16} /> : <I.Expand size={16} />}
        </button>
        <MenuButton label="Note options" icon={<I.More size={17} />} items={() => meta(note)} />
      </div>

      <div className="pane-scroll" ref={scroller}>
        {trashed && (
          <div className="trash-banner">
            <I.Trash size={16} />
            <span>This note is in the Trash.</span>
            <span className="spacer" />
            <button className="btn btn-ghost" onClick={() => act.restoreNote(note)}>
              <I.Restore size={15} /> Restore
            </button>
            <button className="btn btn-danger" onClick={() => act.deleteForever(note)}>
              Delete forever
            </button>
          </div>
        )}

        <article className={'sheet' + (focus && settings.typewriter ? ' typewriter' : '')}>
          <textarea
            ref={titleRef}
            className="title-input"
            rows={1}
            placeholder="Untitled"
            value={title}
            readOnly={locked}
            aria-label="Title"
            onChange={(e) => {
              const v = e.target.value.replace(/\n/g, ' ')
              setTitle(v)
              pending.current.title = v
              schedule()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === title.length)) {
                e.preventDefault()
                // The body may still be loading: focus it as soon as it is ready.
                if (editor) focusStart(editor)
                else wantBody.current = true
              }
            }}
          />

          <div className="doc-meta">
            {note.starred && (
              <span className="meta-flag star" title="Starred">
                <I.Star filled size={12} /> Starred
              </span>
            )}
            {note.important && (
              <span className="meta-flag pick" title="Important">
                <I.Pick filled size={12} /> Important
              </span>
            )}
            <span title={`Created ${fullDate(note.createdAt)}`}>Edited {relativeTime(note.updatedAt)}</span>
            <span className="dot">·</span>
            <span>{plural(count, 'word')}</span>
            {count > 0 && (
              <>
                <span className="dot">·</span>
                <span>{minutes} min read</span>
              </>
            )}
          </div>
          <TagEditor note={note} readOnly={locked} />

          {body ? (
            <Body
              key={reloadKey}
              initial={body.content as JSONContent | null}
              editable={!locked}
              className="prose"
              onChange={(j, t) => onBodyChange.current(j, t)}
              onReady={(ed) => {
                setEditor(ed)
                if (wantBody.current) {
                  wantBody.current = false
                  focusStart(ed)
                }
              }}
            />
          ) : (
            <div className="prose loading" aria-busy="true">
              <span className="skeleton" />
              <span className="skeleton short" />
              <span className="skeleton" />
            </div>
          )}

          <Backlinks noteId={note.id} />
        </article>
      </div>
      {!focus && <Outline editor={editor} />}
      {pdfFor === note.id && <PdfDialog note={note} onClose={() => set({ pdfFor: null })} />}
      {focus && settings.focusCount && <div className="focus-count">{plural(count, 'word')}</div>}

      {history && (
        <HistoryDialog
          note={note}
          onClose={() => setHistory(false)}
          onRestored={() => {
            setHistory(false)
            setReloadKey((k) => k + 1)
          }}
        />
      )}
    </main>
  )
}

/** Notes that link here. */
function Backlinks({ noteId }: { noteId: string }) {
  const lib = useLibrary()
  const [ids, setIds] = useState<string[]>([])
  useEffect(() => {
    let live = true
    const load = () =>
      api<NoteMeta[]>('GET', `/notes/${noteId}/backlinks`).then(
        (r) => live && setIds(r.map((n) => n.id)),
        () => {},
      )
    load()
    const onRemote = (ev: Event) => (ev as CustomEvent<ChangeEvent>).detail.entity === 'note' && load()
    remote.addEventListener('change', onRemote)
    return () => {
      live = false
      remote.removeEventListener('change', onRemote)
    }
  }, [noteId])
  const notes = ids.map((i) => lib.noteById.get(i)).filter((n): n is NoteMeta => !!n && n.deletedAt === null)
  if (!notes.length) return null
  return (
    <section className="backlinks" aria-label="Linked from">
      <h2>Linked from</h2>
      {notes.map((n) => (
        <button key={n.id} className="backlink" onClick={() => act.openNoteById(n.id)}>
          <I.Notes size={15} />
          <span className="bl-title">{n.title || 'Untitled'}</span>
          <span className="bl-sub">{n.excerpt}</span>
        </button>
      ))}
    </section>
  )
}
