import { useEffect, useMemo, useRef, useState } from 'react'
import type { NoteMeta } from '../../shared/types.ts'
import { api } from '../api'
import { projectPath, subtreeIds, useLibrary } from '../data'
import { TagChip } from './Tags'
import { useStore } from '../store'
import * as act from '../actions'
import { relativeTime, splitMatch } from '../lib/text'
import { Modal } from './Dialogs'
import * as I from './Icons'

const RECENT_KEY = 'sonatelle:recent-searches'
const readRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]').slice(0, 6)
  } catch {
    return []
  }
}
const saveRecent = (list: string[]) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6)))
  } catch {
    /* fine: just not remembered */
  }
}
const DATES: [string, string, number][] = [
  ['', 'Any time', 0],
  ['day', 'Today', 1],
  ['week', 'Past week', 7],
  ['month', 'Past month', 31],
  ['year', 'Past year', 366],
]

type Result =
  | { kind: 'note'; id: string; title: string; sub: string; tags?: string[] }
  | { kind: 'recent'; id: string; title: string; sub: string }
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
  const [project, setProject] = useState('')
  const [tag, setTag] = useState('')
  const [date, setDate] = useState('')
  const [recent, setRecent] = useState(readRecent)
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

  const filtered = !!(project || tag || date)
  const results = useMemo<Result[]>(() => {
    const where = (pid: string | null) => projectPath(lib.projects, pid).map((p) => p.name).join(' / ') || 'No project'
    const inProject = project === 'none' ? null : project ? subtreeIds(lib.projects, project) : undefined
    const since = date ? Date.now() - (DATES.find((d) => d[0] === date)?.[2] ?? 0) * 86_400_000 : 0
    const keep = (n: NoteMeta) =>
      (inProject === undefined || (inProject === null ? !n.projectId : !!n.projectId && inProject.has(n.projectId))) &&
      (!tag || n.tags.some((t) => t.toLowerCase() === tag)) &&
      n.updatedAt >= since
    const noteResult = (n: NoteMeta, sub: string): Result => ({ kind: 'note', id: n.id, title: n.title || 'Untitled', sub, tags: n.tags })
    if (!query) {
      const notes = lib.live.filter(keep).slice(0, filtered ? 50 : 8).map((n) => noteResult(n, `${where(n.projectId)} · ${relativeTime(n.updatedAt)}`))
      const past: Result[] = filtered ? [] : recent.map((r) => ({ kind: 'recent', id: r, title: r, sub: 'Recent search' }))
      return [...past, ...notes]
    }
    const ql = query.toLowerCase()
    const projects: Result[] = lib.projects
      .filter((p) => p.name.toLowerCase().includes(ql) || p.description.toLowerCase().includes(ql))
      .slice(0, 5)
      .map((p) => ({ kind: 'project', id: p.id, title: p.name, sub: p.description || projectPath(lib.projects, p.parentId).map((x) => x.name).join(' / ') || 'Project' }))
    const notes: Result[] = (hits ?? []).filter(keep).map((h) => noteResult(h, h.snippet || where(h.projectId)))
    const create: Result = { kind: 'action', id: 'new', title: `New note: ${query}`, sub: 'Create a note with this title', run: () => act.newNote(null, { title: query }) }
    return [...(filtered ? [] : projects), ...notes, create]
  }, [query, hits, lib, project, tag, date, recent, filtered])

  useEffect(() => setSel(0), [query, project, tag, date])
  useEffect(() => {
    list.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  const remember = () => {
    if (!query) return
    const next = [query, ...recent.filter((x) => x.toLowerCase() !== query.toLowerCase())]
    saveRecent(next)
  }
  const choose = (r: Result | undefined) => {
    if (!r) return
    if (r.kind === 'recent') {
      setQ(r.title)
      return
    }
    remember()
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
          placeholder="Search titles and text"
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
      <div className="palette-filters" role="group" aria-label="Filters">
        <label className={'filter' + (project ? ' on' : '')}>
          <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
            <option value="">All projects</option>
            <option value="none">No project</option>
            {lib.projects
              .map((p) => ({ p, path: projectPath(lib.projects, p.id).map((x) => x.name).join(' / ') }))
              .sort((a, b) => a.path.localeCompare(b.path))
              .map(({ p, path }) => (
                <option key={p.id} value={p.id}>
                  {path}
                </option>
              ))}
          </select>
          <I.Chevron size={11} />
        </label>
        {lib.tags.size > 0 && (
          <label className={'filter' + (tag ? ' on' : '')}>
            <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag">
              <option value="">Any tag</option>
              {[...lib.tags].map(([k, t]) => (
                <option key={k} value={k}>
                  {t.name}
                </option>
              ))}
            </select>
            <I.Chevron size={11} />
          </label>
        )}
        <label className={'filter' + (date ? ' on' : '')}>
          <select value={date} onChange={(e) => setDate(e.target.value)} aria-label="Edited">
            {DATES.map(([v, l]) => (
              <option key={v} value={v}>
                {v ? `Edited ${l.toLowerCase()}` : l}
              </option>
            ))}
          </select>
          <I.Chevron size={11} />
        </label>
      </div>
      <div className="palette-results" ref={list}>
        {results.map((r, i) => {
          const head = r.kind !== lastKind ? (r.kind === 'project' ? 'Projects' : r.kind === 'recent' ? 'Recent searches' : r.kind === 'note' ? (query ? 'Notes' : filtered ? 'Matching notes' : 'Recently edited') : '') : ''
          lastKind = r.kind
          return (
            <div key={r.kind + r.id}>
              {head && (
                <div className="palette-group">
                  {head}
                  {r.kind === 'recent' && (
                    <button
                      onClick={() => {
                        saveRecent([])
                        setRecent([])
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}
              <button className={'palette-item' + (i === sel ? ' sel' : '')} onMouseMove={() => setSel(i)} onClick={() => choose(r)}>
                {r.kind === 'note' ? <I.Notes /> : r.kind === 'project' ? <I.Folder /> : r.kind === 'recent' ? <I.Clock /> : <I.Plus />}
                <div style={{ minWidth: 0 }}>
                  <div className="pi-title">
                    <Hi text={r.title} q={r.kind === 'action' || r.kind === 'recent' ? '' : query} />
                    {r.kind === 'note' && r.tags?.map((t) => <TagChip key={t} name={t} small />)}
                  </div>
                  <div className="pi-sub">
                    <Hi text={r.sub} q={r.kind === 'action' ? '' : query} />
                  </div>
                </div>
              </button>
            </div>
          )
        })}
        {!query && results.length === 0 && <div className="palette-empty">{filtered ? 'No notes match these filters.' : 'Nothing written yet.'}</div>}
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
