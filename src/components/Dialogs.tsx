import { useEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { useLibrary } from '../data'
import { subtreeIds, type Project } from '../data'
import { Folder, Notes } from './Icons'

/*
 * One dialog at a time, opened imperatively:
 *   const name = await ask.prompt({ title: 'New project' })
 */

type Dialog =
  | { kind: 'prompt'; title: string; body?: string; initial?: string; placeholder?: string; confirm?: string; resolve: (v: string | null) => void }
  | { kind: 'confirm'; title: string; body?: ReactNode; confirm?: string; danger?: boolean; resolve: (v: boolean) => void }
  | { kind: 'pick'; title: string; body?: string; excludeSubtreeOf?: string; allowRoot?: boolean; rootLabel?: string; resolve: (v: string | null | undefined) => void }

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
