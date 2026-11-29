import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import katex from 'katex'
import { create } from 'zustand'
import { useLibrary } from '../data'
import { subtreeIds, type Project } from '../data'
import { Folder, Notes } from './Icons'
import { TagEditor } from './Tags'

/*
 * One dialog at a time, opened imperatively:
 *   const name = await ask.prompt({ title: 'New project' })
 */

type Dialog =
  | { kind: 'prompt'; title: string; body?: string; initial?: string; placeholder?: string; confirm?: string; resolve: (v: string | null) => void }
  | { kind: 'confirm'; title: string; body?: ReactNode; confirm?: string; danger?: boolean; resolve: (v: boolean) => void }
  | { kind: 'pick'; title: string; body?: string; excludeSubtreeOf?: string; allowRoot?: boolean; rootLabel?: string; resolve: (v: string | null | undefined) => void }
  | { kind: 'math'; latex: string; display: boolean; resolve: (v: string | null) => void }
  | { kind: 'tags'; noteId: string; resolve: (v: null) => void }

const useDialog = create<{ current: Dialog | null }>(() => ({ current: null }))
const open = (d: Dialog) => useDialog.setState({ current: d })
const close = () => useDialog.setState({ current: null })

export const ask = {
  prompt: (o: Omit<Extract<Dialog, { kind: 'prompt' }>, 'kind' | 'resolve'>) =>
    new Promise<string | null>((resolve) => open({ kind: 'prompt', ...o, resolve })),
  confirm: (o: Omit<Extract<Dialog, { kind: 'confirm' }>, 'kind' | 'resolve'>) =>
    new Promise<boolean>((resolve) => open({ kind: 'confirm', ...o, resolve })),
  /** Resolves to a project id, null for the top level / Inbox, or undefined if cancelled. */
  pickProject: (o: Omit<Extract<Dialog, { kind: 'pick' }>, 'kind' | 'resolve'>) =>
    new Promise<string | null | undefined>((resolve) => open({ kind: 'pick', ...o, resolve })),
  /** LaTeX with a live preview. Resolves to the source, '' to remove, or null if cancelled. */
  math: (o: { latex: string; display: boolean }) => new Promise<string | null>((resolve) => open({ kind: 'math', ...o, resolve })),
  tags: (o: { noteId: string }) => new Promise<null>((resolve) => open({ kind: 'tags', ...o, resolve })),
}

/* ------------------------------------------------------------------ */

export function Modal({ onClose, children, className = 'dialog', label }: { onClose: () => void; children: ReactNode; className?: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      prev?.focus?.()
    }
  }, [onClose])
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={className} role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  )
}

export function DialogHost() {
  const d = useDialog((s) => s.current)
  if (!d) return null
  if (d.kind === 'prompt') return <PromptDialog key={d.title} d={d} />
  if (d.kind === 'confirm') return <ConfirmDialog d={d} />
  if (d.kind === 'math') return <MathDialog d={d} />
  if (d.kind === 'tags') return <TagsDialog d={d} />
  return <PickDialog d={d} />
}

function PromptDialog({ d }: { d: Extract<Dialog, { kind: 'prompt' }> }) {
  const [value, setValue] = useState(d.initial ?? '')
  const done = (v: string | null) => {
    close()
    d.resolve(v)
  }
  return (
    <Modal label={d.title} onClose={() => done(null)}>
      <h3>{d.title}</h3>
      {d.body && <p>{d.body}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) done(value.trim())
        }}
      >
        <input
          className="text-input"
          autoFocus
          value={value}
          placeholder={d.placeholder}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.target.select()}
        />
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={() => done(null)}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!value.trim()}>
            {d.confirm ?? 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

const SNIPPETS = ['\\frac{a}{b}', '\\sqrt{x}', 'x^{2}', 'x_{i}', '\\sum_{i=1}^{n}', '\\int_{a}^{b}', '\\alpha', '\\pi', '\\le', '\\to', '\\cdot', '\\infty']

function MathDialog({ d }: { d: Extract<Dialog, { kind: 'math' }> }) {
  const [value, setValue] = useState(d.latex)
  const ref = useRef<HTMLTextAreaElement>(null)
  const done = (v: string | null) => {
    close()
    d.resolve(v)
  }
  const preview = useMemo(() => {
    if (!value.trim()) return { html: '', error: null as string | null }
    try {
      return { html: katex.renderToString(value, { displayMode: d.display, throwOnError: true }), error: null }
    } catch (e) {
      return { html: '', error: (e as Error).message.replace(/^KaTeX parse error: /, '') }
    }
  }, [value, d.display])
  const insert = (s: string) => {
    const el = ref.current
    if (!el) return
    const { selectionStart: a, selectionEnd: b } = el
    const next = value.slice(0, a) + s + value.slice(b)
    setValue(next)
    requestAnimationFrame(() => {
      el.focus()
      el.selectionStart = el.selectionEnd = a + s.length
    })
  }
  return (
    <Modal label={d.display ? 'Block equation' : 'Inline equation'} onClose={() => done(null)} className="dialog math-dialog">
      <h3>{d.display ? 'Block equation' : 'Inline equation'}</h3>
      <textarea
        ref={ref}
        className="text-input math-input"
        autoFocus
        rows={3}
        spellCheck={false}
        value={value}
        placeholder={'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'}
        aria-label="LaTeX"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
            e.preventDefault()
            if (!preview.error) done(value.trim())
          }
        }}
      />
      <div className="math-snippets" aria-label="Common symbols">
        {SNIPPETS.map((s) => (
          <button key={s} type="button" onClick={() => insert(s)} title={s}>
            <span dangerouslySetInnerHTML={{ __html: katex.renderToString(s, { throwOnError: false }) }} />
          </button>
        ))}
      </div>
      <div className={'math-preview' + (preview.error ? ' error' : '')} aria-live="polite">
        {preview.error ? preview.error : preview.html ? <span dangerouslySetInnerHTML={{ __html: preview.html }} /> : <span className="muted">The preview appears here</span>}
      </div>
      <div className="dialog-actions">
        {d.latex && (
          <button type="button" className="btn btn-ghost danger-text" onClick={() => done('')} style={{ marginRight: 'auto' }}>
            Remove
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={() => done(null)}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={!value.trim() || !!preview.error} onClick={() => done(value.trim())}>
          {d.latex ? 'Update' : 'Insert'}
        </button>
      </div>
    </Modal>
  )
}

function TagsDialog({ d }: { d: Extract<Dialog, { kind: 'tags' }> }) {
  const note = useLibrary().noteById.get(d.noteId)
  const done = () => {
    close()
    d.resolve(null)
  }
  return (
    <Modal label="Tags" onClose={done}>
      <h3>Tags for {note?.title || 'Untitled'}</h3>
      <p>Type to find a tag or make a new one. Click a tag to change its colour.</p>
      {note && <TagEditor note={note} autoFocus />}
      <div className="dialog-actions">
        <button type="button" className="btn btn-primary" onClick={done}>
          Done
        </button>
      </div>
    </Modal>
  )
}

function ConfirmDialog({ d }: { d: Extract<Dialog, { kind: 'confirm' }> }) {
  const done = (v: boolean) => {
    close()
    d.resolve(v)
  }
  return (
    <Modal label={d.title} onClose={() => done(false)}>
      <h3>{d.title}</h3>
      {d.body && <p>{d.body}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={() => done(false)}>
          Cancel
        </button>
        <button type="button" autoFocus className={'btn ' + (d.danger ? 'btn-danger' : 'btn-primary')} onClick={() => done(true)}>
          {d.confirm ?? 'Confirm'}
        </button>
      </div>
    </Modal>
  )
}

function PickDialog({ d }: { d: Extract<Dialog, { kind: 'pick' }> }) {
  const lib = useLibrary()
  const blocked = d.excludeSubtreeOf ? subtreeIds(lib.projects, d.excludeSubtreeOf) : new Set<string>()
  const done = (v: string | null | undefined) => {
    close()
    d.resolve(v)
  }
  const rows: { p: Project; depth: number }[] = []
  const walk = (parent: string, depth: number) => {
    for (const p of lib.children.get(parent) ?? []) {
      if (blocked.has(p.id)) continue
      rows.push({ p, depth })
      walk(p.id, depth + 1)
    }
  }
  walk('', 0)

  return (
    <Modal label={d.title} onClose={() => done(undefined)}>
      <h3>{d.title}</h3>
      {d.body && <p>{d.body}</p>}
      <div className="picker">
        {d.allowRoot !== false && (
          <button className="row-btn" onClick={() => done(null)}>
            <Notes size={16} />
            <span className="name">{d.rootLabel ?? 'No project'}</span>
          </button>
        )}
        {rows.map(({ p, depth }) => (
          <button key={p.id} className="row-btn" style={{ paddingLeft: 10 + depth * 18 }} onClick={() => done(p.id)}>
            <Folder size={16} />
            <span className="name">{p.name}</span>
          </button>
        ))}
        {rows.length === 0 && d.allowRoot === false && <p style={{ padding: '0 8px' }}>No projects yet.</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={() => done(undefined)}>
          Cancel
        </button>
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Toast with an optional undo                                         */
/* ------------------------------------------------------------------ */

type Toast = { msg: string; action?: { label: string; run: () => void }; id: number }
const useToast = create<{ t: Toast | null }>(() => ({ t: null }))
let timer: number | undefined

export function toast(msg: string, action?: Toast['action']) {
  window.clearTimeout(timer)
  const id = Date.now()
  useToast.setState({ t: { msg, action, id } })
  timer = window.setTimeout(() => useToast.setState({ t: null }), 7000)
}

export function ToastHost() {
  const t = useToast((s) => s.t)
  if (!t) return null
  return (
    <div className="toast" role="status">
      {t.msg}
      {t.action && (
        <button
          style={{ marginLeft: 14, fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3 }}
          onClick={() => {
            t.action!.run()
            useToast.setState({ t: null })
          }}
        >
          {t.action.label}
        </button>
      )}
    </div>
  )
}
