import { useEffect, useMemo, useRef, useState } from 'react'
import type { NoteMeta } from '../../shared/types.ts'
import { api } from '../api'
import { projectPath, useLibrary } from '../data'
import { useStore } from '../store'
import * as act from '../actions'
import { relativeTime, splitMatch } from '../lib/text'
import { Modal } from './Dialogs'
import * as I from './Icons'

type Result =
  | { kind: 'note'; id: string; title: string; sub: string }
  | { kind: 'project'; id: string; title: string; sub: string }
  | { kind: 'action'; id: string; title: string; sub: string; run: () => void }

/** Server snippets mark matches with [[ ]]; plain text gets highlighted by the query. */
function Hi({ text, q }: { text: string; q: string }) {
  if (text.includes('[[')) {
    return (
      <>
        {text.split(/(\[\[.*?\]\])/g).map((p, i) => (p.startsWith('[[') ? <mark key={i}>{p.slice(2, -2)}</mark> : <span key={i}>{p}</span>))}
      </>
    )
  }
  return (
    <>
      {splitMatch(text, q).map((p, i) => (p.hit ? <mark key={i}>{p.t}</mark> : <span key={i}>{p.t}</span>))}
    </>
  )
}

export function SearchPalette() {
  const lib = useLibrary()
  const set = useStore((s) => s.set)
  const openNote = useStore((s) => s.openNote)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [hits, setHits] = useState<(NoteMeta & { snippet: string })[] | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const close = () => set({ searchOpen: false })
  const query = q.trim()

  // Full-text search runs on the server; fall back to titles if it can't be reached.
  useEffect(() => {
    if (!query) {
      setHits(null)
      return
    }
    let live = true
    const t = window.setTimeout(() => {
      api<(NoteMeta & { snippet: string })[]>('GET', `/search?q=${encodeURIComponent(query)}`)
        .then((r) => live && setHits(r))
        .catch(() => {
          const ql = query.toLowerCase()
          if (live) setHits(lib.live.filter((n) => n.title.toLowerCase().includes(ql) || n.excerpt.toLowerCase().includes(ql)).map((n) => ({ ...n, snippet: n.excerpt })))
        })
    }, 120)
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [query, lib.live])

  const results = useMemo<Result[]>(() => {
    const where = (pid: string | null) => projectPath(lib.projects, pid).map((p) => p.name).join(' / ') || 'No project'
    if (!query) {
      return lib.live.slice(0, 8).map((n) => ({ kind: 'note', id: n.id, title: n.title || 'Untitled', sub: `${where(n.projectId)} · ${relativeTime(n.updatedAt)}` }))
    }
    const ql = query.toLowerCase()
    const projects: Result[] = lib.projects
      .filter((p) => p.name.toLowerCase().includes(ql) || p.description.toLowerCase().includes(ql))
      .slice(0, 5)
      .map((p) => ({ kind: 'project', id: p.id, title: p.name, sub: p.description || projectPath(lib.projects, p.parentId).map((x) => x.name).join(' / ') || 'Project' }))
    const notes: Result[] = (hits ?? []).map((h) => ({ kind: 'note', id: h.id, title: h.title || 'Untitled', sub: h.snippet || where(h.projectId) }))
    const create: Result = { kind: 'action', id: 'new', title: `New note: ${query}`, sub: 'Create a note with this title', run: () => act.newNote(null, { title: query }) }
    return [...projects, ...notes, create]
  }, [query, hits, lib])

  useEffect(() => setSel(0), [query])
  useEffect(() => {
    list.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  const choose = (r: Result | undefined) => {
    if (!r) return
    close()
    if (r.kind === 'note') {
      act.reveal({ noteId: r.id })
      openNote(r.id)
    } else if (r.kind === 'project') act.openProject(r.id)
    else r.run()
  }

  let lastKind = ''
  return (
    <Modal label="Search" onClose={close} className="palette">
      <div className="palette-input">
        <I.Search size={18} />
        <input
          autoFocus
          value={q}
          placeholder="Search notes and projects"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setSel((s) => Math.min(s + 1, results.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setSel((s) => Math.max(s - 1, 0))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              choose(results[sel])
            }
          }}
        />
      </div>
      <div className="palette-results" ref={list}>
        {results.map((r, i) => {
          const head = r.kind !== lastKind ? (r.kind === 'project' ? 'Projects' : r.kind === 'note' ? (query ? 'Notes' : 'Recent') : '') : ''
          lastKind = r.kind
          return (
            <div key={r.kind + r.id}>
              {head && <div className="palette-group">{head}</div>}
              <button className={'palette-item' + (i === sel ? ' sel' : '')} onMouseMove={() => setSel(i)} onClick={() => choose(r)}>
                {r.kind === 'note' ? <I.Notes /> : r.kind === 'project' ? <I.Folder /> : <I.Plus />}
                <div style={{ minWidth: 0 }}>
                  <div className="pi-title">
                    <Hi text={r.title} q={r.kind === 'action' ? '' : query} />
                  </div>
                  <div className="pi-sub">
                    <Hi text={r.sub} q={r.kind === 'action' ? '' : query} />
                  </div>
                </div>
              </button>
            </div>
          )
        })}
        {!query && results.length === 0 && <div className="palette-empty">Nothing written yet.</div>}
      </div>
      <div className="palette-foot">
        <span>
          <span className="kbd">↑</span> <span className="kbd">↓</span> to move
        </span>
        <span>
          <span className="kbd">Enter</span> to open
        </span>
        <span>
          <span className="kbd">Esc</span> to close
        </span>
      </div>
    </Modal>
  )
}
