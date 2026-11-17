import { useCallback, useEffect, useRef, useState } from 'react'
import { useAutosize } from '../lib/autosize'
import type { Editor, JSONContent } from '@tiptap/react'
import { toMarkdown, type DocNode } from '../../shared/markdown.ts'
import type { ChangeEvent } from '../../shared/types.ts'
import { projectPath, useLibrary, type NoteMeta } from '../data'
import { useStore } from '../store'
import { bodyVersions, loadBody, mutate, pendingBody, remote, useSync } from '../sync'
import * as act from '../actions'
import { fullDate, plural, relativeTime } from '../lib/text'
import { toast } from './Dialogs'
import { Body } from './Editor'
import { Outline } from './Outline'
import { uploadImage } from '../api'
import { HistoryDialog } from './HistoryDialog'
import { MenuButton } from './Menu'
import * as I from './Icons'

const SAVE_DELAY = 450

export function NoteView({ note }: { note: NoteMeta }) {
  const lib = useLibrary()
  const settings = useStore((s) => s.settings)
  const focus = useStore((s) => s.focus)
  const set = useStore((s) => s.set)
  const status = useSync((s) => s.status)
  const queued = useSync((s) => s.pending)
  const trashed = note.deletedAt !== null

  const [body, setBody] = useState<{ content: DocNode | null; text: string } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [title, setTitle] = useState(note.title)
  const [text, setText] = useState('')
  const [typing, setTyping] = useState(false)
  const [history, setHistory] = useState(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const editorRef = useRef<Editor | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const inTable = () => !!editorRef.current?.isActive('table')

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
    setBody(null)
    loadBody(note.id).then((b) => {
      if (!live) return
      setBody(b ?? { content: null, text: '' })
      setText(b?.text ?? '')
    })
    return () => {
      live = false
    }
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
          if (!(sel?.kind === 'note' && sel.id === note.id)) act.discardEmpty(note.id)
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

  useAutosize(titleRef, title)

  const onBodyChange = useRef((json: JSONContent, plain: string) => {
    setText(plain)
    pending.current.content = json
    pending.current.text = plain
    schedule()
  })

  const path = projectPath(lib.projects, note.projectId)
  const words = plural(text.trim().match(/\S+/g)?.length ?? 0, 'word')
  const minutes = Math.max(1, Math.round((text.trim().match(/\S+/g)?.length ?? 0) / 230))
  const saveLabel = trashed ? '' : typing || queued ? (status === 'offline' ? 'Saved on this device' : 'Saving') : 'Saved'

  return (
    <main className="pane">
      <div className="pane-bar">
        <button className="icon-btn only-narrow" aria-label="Open library" onClick={() => set({ navOpen: true })}>
          <I.Menu size={18} />
        </button>
        <span className="spacer" />
        <span className="save-state" aria-live="polite">
          {saveLabel}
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
          </>
        )}
        <button
          className="icon-btn"
          aria-label={focus ? 'Exit focus mode' : 'Focus mode'}
          title={focus ? 'Exit focus (Ctrl \\)' : 'Focus mode (Ctrl \\)'}
          onClick={() => set({ focus: !focus })}
        >
          {focus ? <I.Collapse size={16} /> : <I.Expand size={16} />}
        </button>
        <MenuButton
          label="Note options"
          icon={<I.More size={17} />}
          items={[
            !trashed && { label: 'Move to', icon: <I.Move />, onSelect: () => act.moveNote(note) },
            !trashed && {
              label: 'Insert table',
              icon: <I.Table />,
              onSelect: () => editorRef.current?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
            },
            !trashed && { label: 'Insert image', icon: <I.Image />, onSelect: () => fileRef.current?.click() },
            !trashed && inTable() && { label: 'Add column', icon: <I.Plus />, onSelect: () => editorRef.current?.chain().focus().addColumnAfter().run() },
            !trashed && inTable() && { label: 'Remove table', icon: <I.Trash />, onSelect: () => editorRef.current?.chain().focus().deleteTable().run() },
            'sep',
            { label: 'History', icon: <I.Clock />, onSelect: () => (flush(), setHistory(true)) },
            {
              label: 'Copy as Markdown',
              icon: <I.Notes />,
              onSelect: async () => {
                const b = await loadBody(note.id)
                await navigator.clipboard?.writeText(`# ${title || 'Untitled'}\n\n${toMarkdown(b?.content ?? null)}`)
                toast('Copied as Markdown')
              },
            },
            !trashed && 'sep',
            !trashed && { label: 'Move to Trash', icon: <I.Trash />, danger: true, onSelect: () => (flush(), act.trashNote(note)) },
          ]}
        />
      </div>

      <div className="pane-scroll">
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

        <article className={'sheet' + (settings.width === 'wide' ? ' wide' : '')}>
          {path.length > 0 && (
            <div className="crumbs">
              {path.map((p, i) => (
                <span key={p.id} className="crumb">
                  {i > 0 && <span>/</span>}
                  <button onClick={() => act.openProject(p.id)}>{p.name}</button>
                </span>
              ))}
            </div>
          )}

          <textarea
            ref={titleRef}
            className="title-input"
            rows={1}
            placeholder="Untitled"
            value={title}
            readOnly={trashed}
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
                document.querySelector<HTMLElement>('.prose')?.focus()
              }
            }}
          />

          <div className="sheet-meta">
            <span title={`Created ${fullDate(note.createdAt)}`}>Edited {relativeTime(note.updatedAt)}</span>
            <span>·</span>
            <span>{minutes > 1 ? `${minutes} min read` : words}</span>
          </div>

          {body ? (
            <Body
              key={reloadKey}
              initial={body.content as JSONContent | null}
              editable={!trashed}
              className={`prose size-${settings.textSize}${settings.bodyFont === 'sans' ? ' sans' : ''}`}
              onChange={(j, t) => onBodyChange.current(j, t)}
              onReady={(ed) => {
                editorRef.current = ed
                setEditor(ed)
              }}
            />
          ) : (
            <div className="prose loading" aria-busy="true" />
          )}
        </article>
      </div>
      <Outline editor={editor} />

      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            const src = await uploadImage(f)
            editorRef.current?.chain().focus().setImage({ src, alt: f.name.replace(/\.[^.]+$/, '') }).run()
          } catch (err) {
            toast(`Could not add that image: ${(err as Error).message}`)
          }
        }}
      />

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
