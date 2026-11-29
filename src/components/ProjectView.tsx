import { useEffect, useRef, useState } from 'react'
import { useAutosize } from '../lib/autosize'
import { projectPath, subtreeIds, useLibrary, type NoteMeta, type Project } from '../data'
import { useStore } from '../store'
import * as act from '../actions'
import { plural, relativeTime } from '../lib/text'
import { MenuButton } from './Menu'
import { openContextMenu } from './ContextMenu'
import { TagChip } from './Tags'
import { noteMenu } from '../noteMenu'
import { dragNote, dragProject, projectMenu, useDrop } from './Sidebar'
import * as I from './Icons'

/** A project's own page: its name, what it's for, and everything inside it. */
export function ProjectView({ project: p }: { project: Project }) {
  const lib = useLibrary()
  const set = useStore((s) => s.set)
  const path = projectPath(lib.projects, p.parentId)
  const kids = lib.children.get(p.id) ?? []
  const notes = lib.notesIn.get(p.id) ?? []

  // Everything nested below, for the summary line.
  const all = subtreeIds(lib.projects, p.id)
  const nestedNotes = lib.live.filter((n) => n.projectId && all.has(n.projectId))
  const lastEdit = Math.max(p.updatedAt, ...nestedNotes.map((n) => n.updatedAt))

  return (
    <main className="pane">
      <div className="pane-bar">
        <button className="icon-btn only-narrow" aria-label="Open library" onClick={() => set({ navOpen: true })}>
          <I.Menu size={18} />
        </button>
        <span className="spacer" />
        <button
          className="icon-btn star"
          aria-pressed={p.starred}
          aria-label={p.starred ? 'Unstar project' : 'Star project'}
          title={p.starred ? 'Unstar' : 'Star'}
          onClick={() => act.setProject(p, { starred: !p.starred })}
        >
          <I.Star filled={p.starred} size={17} />
        </button>
        <MenuButton label="Project options" icon={<I.More size={17} />} items={projectMenu(p)} />
      </div>

      <div className="pane-scroll">
        <article className="sheet project-sheet">
          <div className="crumbs">
            {path.length ? (
              path.map((x, i) => (
                <span key={x.id} className="crumb">
                  {i > 0 && <span>/</span>}
                  <button onClick={() => act.openProject(x.id)}>{x.name}</button>
                </span>
              ))
            ) : (
              <span>Project</span>
            )}
          </div>

          <ProjectName key={p.id + ':name'} p={p} />
          <Description key={p.id + ':desc'} p={p} />

          <div className="sheet-meta">
            <span>{plural(nestedNotes.length, 'note')}</span>
            {all.size > 1 && (
              <>
                <span>·</span>
                <span>{plural(all.size - 1, 'sub-project')}</span>
              </>
            )}
            <span>·</span>
            <span>Edited {relativeTime(lastEdit)}</span>
          </div>

          <div className="project-actions">
            <button className="btn btn-primary" onClick={() => act.newNote(p.id)}>
              <I.Plus size={15} /> New note
            </button>
            <button className="btn btn-ghost" onClick={() => act.newProject(p.id)}>
              <I.FolderPlus size={15} /> New sub-project
            </button>
          </div>

          {kids.length > 0 && (
            <section className="p-section">
              <h2 className="p-heading">Sub-projects</h2>
              <div className="p-list">
                {kids.map((k) => (
                  <SubProject key={k.id} p={k} />
                ))}
              </div>
            </section>
          )}

          <section className="p-section">
            <h2 className="p-heading">Notes</h2>
            {notes.length ? (
              <div className="p-list">
                {notes.map((n) => (
                  <NoteCard key={n.id} n={n} />
                ))}
              </div>
            ) : (
              <p className="p-empty">
                No notes here yet. <button onClick={() => act.newNote(p.id)}>Write the first one</button>
              </p>
            )}
          </section>
        </article>
      </div>
    </main>
  )
}

function ProjectName({ p }: { p: Project }) {
  const [name, setName] = useState(p.name)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (document.activeElement !== ref.current) setName(p.name)
  }, [p.name])
  useAutosize(ref, name)
  const commit = () => {
    const v = name.replace(/\s+/g, ' ').trim()
    if (!v) setName(p.name)
    else if (v !== p.name) act.setProject(p, { name: v })
  }
  return (
    <textarea
      ref={ref}
      className="title-input"
      rows={1}
      value={name}
      aria-label="Project name"
      onChange={(e) => setName(e.target.value.replace(/\n/g, ' '))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
        if (e.key === 'Escape') {
          setName(p.name)
          e.currentTarget.blur()
        }
      }}
    />
  )
}

function Description({ p }: { p: Project }) {
  const [value, setValue] = useState(p.description)
  const ref = useRef<HTMLTextAreaElement>(null)
  const timer = useRef<number>(undefined)
  useEffect(() => {
    if (document.activeElement !== ref.current) setValue(p.description)
  }, [p.description])
  useAutosize(ref, value)
  const save = (v: string) => {
    window.clearTimeout(timer.current)
    if (v.trim() !== p.description) act.setProject(p, { description: v.trim() })
  }
  return (
    <textarea
      ref={ref}
      className="description-input"
      rows={1}
      value={value}
      placeholder="What is this project for? Add a short description."
      aria-label="Project description"
      onChange={(e) => {
        setValue(e.target.value)
        window.clearTimeout(timer.current)
        const v = e.target.value
        timer.current = window.setTimeout(() => save(v), 700)
      }}
      onBlur={() => save(value)}
    />
  )
}

function SubProject({ p }: { p: Project }) {
  const lib = useLibrary()
  const drop = useDrop(p.id, { notes: true, projects: true })
  const notes = lib.notesIn.get(p.id)?.length ?? 0
  const subs = lib.children.get(p.id)?.length ?? 0
  return (
    <div className={'p-row' + (drop.over ? ' drop' : '')} {...drop.props}>
      <button className="p-row-main" draggable onDragStart={(e) => dragProject(e, p.id)} onClick={() => act.openProject(p.id)}>
        <I.Folder size={17} />
        <span className="p-row-text">
          <span className="p-row-title">
            {p.name}
            {p.starred && <I.Star filled size={11} className="mark-star" />}
          </span>
          {p.description && <span className="p-row-sub">{p.description}</span>}
        </span>
        <span className="p-row-meta">
          {plural(notes, 'note')}
          {subs > 0 && `, ${plural(subs, 'sub-project')}`}
        </span>
      </button>
      <div className="p-row-tools">
        <MenuButton label={`${p.name} options`} icon={<I.More size={16} />} items={projectMenu(p)} />
      </div>
    </div>
  )
}

export function NoteCard({ n, showProject }: { n: NoteMeta; showProject?: boolean }) {
  const lib = useLibrary()
  const where = showProject ? projectPath(lib.projects, n.projectId).map((p) => p.name).join(' / ') : ''
  return (
    <div className="p-row note" onContextMenu={(e) => openContextMenu(e, noteMenu(n, { open: true }))}>
      <button className="p-row-main" draggable onDragStart={(e) => dragNote(e, n.id)} onClick={() => act.openNoteById(n.id)}>
        <span className="p-row-text">
          <span className={'p-row-title' + (n.title ? '' : ' untitled')}>{n.title || 'Untitled'}</span>
          {n.excerpt && <span className="p-row-sub two">{n.excerpt}</span>}
          {(n.tags.length > 0 || where) && (
            <span className="p-row-tags">
              {where && <span className="p-row-where">{where}</span>}
              {n.tags.map((t) => (
                <TagChip key={t} name={t} small />
              ))}
            </span>
          )}
        </span>
        <span className="p-row-meta">{relativeTime(n.updatedAt)}</span>
      </button>
      <div className="p-row-tools always">
        <button
          className="icon-btn star"
          aria-pressed={n.starred}
          aria-label={n.starred ? 'Unstar' : 'Star'}
          title={n.starred ? 'Unstar' : 'Star'}
          onClick={() => act.setNote(n, { starred: !n.starred })}
        >
          <I.Star filled={n.starred} size={15} />
        </button>
        <button
          className="icon-btn pick"
          aria-pressed={n.important}
          aria-label={n.important ? 'Unmark important' : 'Mark important'}
          title={n.important ? 'Unmark important' : 'Mark important'}
          onClick={() => act.setNote(n, { important: !n.important })}
        >
          <I.Pick filled={n.important} size={15} />
        </button>
        <MenuButton label={`${n.title || 'Untitled'} options`} icon={<I.More size={16} />} items={() => noteMenu(n, { open: true })} />
      </div>
    </div>
  )
}
