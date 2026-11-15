import { useState, type DragEvent, type ReactNode } from 'react'
import { useLibrary, type NoteMeta, type Project } from '../data'
import { GROUPS, useStore } from '../store'
import { useSync } from '../sync'
import * as act from '../actions'
import { toast } from './Dialogs'
import { Logo } from './Logo'
import { MenuButton } from './Menu'
import * as I from './Icons'

const NOTE_MIME = 'application/x-sonatelle-note'
const PROJECT_MIME = 'application/x-sonatelle-project'

export function dragNote(e: DragEvent, id: string) {
  e.dataTransfer.setData(NOTE_MIME, id)
  e.dataTransfer.effectAllowed = 'move'
}
export function dragProject(e: DragEvent, id: string) {
  e.dataTransfer.setData(PROJECT_MIME, id)
  e.dataTransfer.effectAllowed = 'move'
}

/** Drop handling shared by everything a note or project can land on. */
export function useDrop(target: string | null, accept: { notes?: boolean; projects?: boolean }) {
  const [over, setOver] = useState(false)
  const ok = (e: DragEvent) =>
    (accept.notes && e.dataTransfer.types.includes(NOTE_MIME)) || (accept.projects && e.dataTransfer.types.includes(PROJECT_MIME))
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!ok(e)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        setOver(false)
        const noteId = e.dataTransfer.getData(NOTE_MIME)
        const projectId = e.dataTransfer.getData(PROJECT_MIME)
        if (noteId && accept.notes) {
          e.preventDefault()
          e.stopPropagation()
          act.moveNoteTo(noteId, target)
        } else if (projectId && accept.projects && projectId !== target) {
          e.preventDefault()
          e.stopPropagation()
          if (!act.moveProjectTo(projectId, target)) toast("A project can't go inside itself")
        }
      },
    },
  }
}

function Chevron({ open, onClick }: { open: boolean; onClick?: (e: React.MouseEvent) => void }) {
  return (
    <span className={'chev' + (open ? ' open' : '')} onClick={onClick} role={onClick ? 'presentation' : undefined}>
      <I.Chevron size={13} />
    </span>
  )
}

/* ------------------------------------------------------------------ */

export function Sidebar() {
  const lib = useLibrary()
  const set = useStore((s) => s.set)
  const isDark = useStore((s) => s.dark)
  const setSettings = useStore((s) => s.setSettings)
  const top = lib.children.get('') ?? []
  const starredProjects = lib.projects.filter((p) => p.starred)
  const starredNotes = lib.live.filter((n) => n.starred)
  const important = lib.live.filter((n) => n.important)
  const looseDrop = useDrop(null, { notes: true })
  const rootDrop = useDrop(null, { projects: true })

  return (
    <aside className="sidebar" aria-label="Library">
      <div className="brand">
        <Logo size={34} />
        <span className="brand-name">Sonatelle</span>
      </div>

      <div className="sidebar-actions">
        <button className="search-trigger" onClick={() => set({ searchOpen: true })}>
          <I.Search size={15} />
          Search
          <span className="kbd">Ctrl K</span>
        </button>
        <button className="new-btn" aria-label="New note" title="New note (Alt N)" onClick={() => act.newNote()}>
          <I.Plus size={17} />
        </button>
      </div>

      <nav className="sidebar-scroll">
        {starredProjects.length + starredNotes.length > 0 && (
          <Group id={GROUPS.starred} name="Starred" count={starredProjects.length + starredNotes.length}>
            {starredProjects.map((p) => (
              <ProjectRow key={p.id} p={p} />
            ))}
            {starredNotes.map((n) => (
              <NoteRow key={n.id} n={n} />
            ))}
          </Group>
        )}

        {important.length > 0 && (
          <Group id={GROUPS.important} name="Important" count={important.length}>
            {important.map((n) => (
              <NoteRow key={n.id} n={n} />
            ))}
          </Group>
        )}

        <Group id={GROUPS.all} name="All notes" count={lib.live.length} drop={looseDrop}>
          {lib.live.map((n) => (
            <NoteRow key={n.id} n={n} />
          ))}
          {lib.ready && lib.live.length === 0 && (
            <p className="hint">
              Nothing written yet. <button onClick={() => act.newNote()}>Start a note</button>
            </p>
          )}
        </Group>

        <Group
          id={GROUPS.projects}
          name="Projects"
          drop={rootDrop}
          tools={
            <button className="icon-btn" aria-label="New project" title="New project" onClick={() => act.newProject(null)}>
              <I.Plus size={15} />
            </button>
          }
        >
          {top.map((p) => (
            <ProjectRow key={p.id} p={p} />
          ))}
          {lib.ready && top.length === 0 && (
            <p className="hint">
              No projects yet. <button onClick={() => act.newProject(null)}>Make one</button>
            </p>
          )}
        </Group>

        {lib.trashed.length > 0 && (
          <Group
            id={GROUPS.trash}
            name="Trash"
            count={lib.trashed.length}
            tools={
              <MenuButton
                label="Trash options"
                icon={<I.More size={15} />}
                items={[{ label: 'Empty Trash', icon: <I.Trash />, danger: true, onSelect: () => act.emptyTrash(lib.trashed.length) }]}
              />
            }
          >
            {lib.trashed.map((n) => (
              <NoteRow key={n.id} n={n} />
            ))}
          </Group>
        )}
      </nav>

      <div className="sidebar-foot">
        <button className="icon-btn" aria-label="Settings" title="Settings" onClick={() => set({ settingsOpen: true })}>
          <I.Settings size={17} />
        </button>
        <SyncStatus />
        <span className="spacer" />
        <button
          className="icon-btn"
          aria-label={isDark ? 'Switch to light' : 'Switch to dark'}
          title={isDark ? 'Light' : 'Dark'}
          onClick={() => setSettings({ theme: isDark ? 'light' : 'dark' })}
        >
          {isDark ? <I.Sun size={17} /> : <I.Moon size={17} />}
        </button>
      </div>
    </aside>
  )
}

function SyncStatus() {
  const status = useSync((s) => s.status)
  const pending = useSync((s) => s.pending)
  const label =
    status === 'offline'
      ? pending
        ? `Offline, ${pending} waiting`
        : 'Offline'
      : pending
        ? 'Saving'
        : status === 'loading'
          ? 'Connecting'
          : 'Synced'
  return (
    <span className={'sync-status ' + status} title={status === 'offline' ? 'Changes are kept on this device and sent when the server is back.' : undefined}>
      <span className="sync-dot" />
      {label}
    </span>
  )
}

/* ------------------------------------------------------------------ */

function Group({
  id,
  name,
  count,
  tools,
  drop,
  children,
}: {
  id: string
  name: string
  count?: number
  tools?: ReactNode
  drop?: ReturnType<typeof useDrop>
  children: ReactNode
}) {
  const open = useStore((s) => !!s.expanded[id])
  const toggle = useStore((s) => s.toggle)
  return (
    <section className="group">
      <div className={'group-head' + (tools ? ' has-tools' : '') + (drop?.over ? ' drop' : '')} {...drop?.props}>
        <button className="group-btn" aria-expanded={open} onClick={() => toggle(id)}>
          <Chevron open={open} />
          <span className="g-name">{name}</span>
          {count !== undefined && count > 0 && <span className="count">{count}</span>}
        </button>
        {tools && <div className="head-tools">{tools}</div>}
      </div>
      {open && <div className="group-body">{children}</div>}
    </section>
  )
}

export function projectMenu(p: Project) {
  return [
    { label: 'New note here', icon: <I.Notes />, onSelect: () => act.newNote(p.id) },
    { label: 'New sub-project', icon: <I.FolderPlus />, onSelect: () => act.newProject(p.id) },
    'sep' as const,
    { label: p.starred ? 'Unstar' : 'Star', icon: <I.Star />, onSelect: () => act.setProject(p, { starred: !p.starred }) },
    { label: 'Rename', icon: <I.Edit />, onSelect: () => act.renameProject(p) },
    { label: 'Move to', icon: <I.Move />, onSelect: () => act.moveProject(p) },
    'sep' as const,
    { label: 'Delete project', icon: <I.Trash />, danger: true, onSelect: () => act.deleteProject(p) },
  ]
}

function ProjectRow({ p }: { p: Project }) {
  const lib = useLibrary()
  const open = useStore((s) => !!s.expanded[p.id])
  const active = useStore((s) => s.selection?.kind === 'project' && s.selection.id === p.id)
  const toggle = useStore((s) => s.toggle)
  const [menuOpen, setMenuOpen] = useState(false)
  const drop = useDrop(p.id, { notes: true, projects: true })
  const kids = lib.children.get(p.id) ?? []
  const notes = lib.notesIn.get(p.id) ?? []

  return (
    <div>
      <div className={'row project' + (drop.over ? ' drop' : '')} {...drop.props}>
        <button
          className={'row-btn' + (active ? ' active' : '')}
          aria-expanded={open}
          aria-current={active ? 'page' : undefined}
          draggable
          onDragStart={(e) => dragProject(e, p.id)}
          onClick={() => {
            if (active) toggle(p.id)
            else act.openProject(p.id)
          }}
        >
          <Chevron
            open={open}
            onClick={(e) => {
              e.stopPropagation()
              toggle(p.id)
            }}
          />
          <span className="name">{p.name}</span>
          {p.starred && (
            <span className="marks">
              <I.Star filled size={11} className="mark-star" />
            </span>
          )}
          {notes.length > 0 && <span className="count">{notes.length}</span>}
        </button>
        <div className={'row-tools' + (menuOpen ? ' open' : '')}>
          <button className="icon-btn" aria-label={`New note in ${p.name}`} title="New note here" onClick={() => act.newNote(p.id)}>
            <I.Plus size={14} />
          </button>
          <MenuButton label={`${p.name} options`} icon={<I.More size={15} />} onOpenChange={setMenuOpen} items={projectMenu(p)} />
        </div>
      </div>
      {open && (
        <div className="children">
          {kids.map((k) => (
            <ProjectRow key={k.id} p={k} />
          ))}
          {notes.map((n) => (
            <NoteRow key={n.id} n={n} />
          ))}
          {kids.length === 0 && notes.length === 0 && (
            <p className="hint">
              Empty. <button onClick={() => act.newNote(p.id)}>Add a note</button>
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function NoteRow({ n }: { n: NoteMeta }) {
  const active = useStore((s) => s.selection?.kind === 'note' && s.selection.id === n.id)
  const openNote = useStore((s) => s.openNote)
  return (
    <div className="row note">
      <button
        className={'row-btn' + (active ? ' active' : '') + (n.title ? '' : ' untitled')}
        aria-current={active ? 'page' : undefined}
        draggable={n.deletedAt === null}
        onDragStart={(e) => dragNote(e, n.id)}
        onClick={() => openNote(n.id)}
      >
        <span className="name">{n.title || 'Untitled'}</span>
        {(n.starred || n.important) && (
          <span className="marks">
            {n.important && <I.Pick filled size={11} className="mark-pick" />}
            {n.starred && <I.Star filled size={11} className="mark-star" />}
          </span>
        )}
      </button>
    </div>
  )
}
