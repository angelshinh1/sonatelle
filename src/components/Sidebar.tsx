import { useState, type DragEvent, type ReactNode } from 'react'
import { useLibrary, type NoteMeta, type Project } from '../data'
import { GROUPS, useStore } from '../store'
import { useSync } from '../sync'
import * as act from '../actions'
import { toast } from './Dialogs'
import { MenuButton } from './Menu'
import { openContextMenu } from './ContextMenu'
import { noteMenu } from '../noteMenu'
import { MOD } from '../editor/commands'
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

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="8" fill="var(--ink)" />
      <path d="M20.6 10.4c-1-1.4-2.7-2.2-4.6-2.2-2.9 0-5 1.7-5 4.1 0 2.3 1.8 3.3 4.4 4l1.3.4c1.8.5 2.6 1 2.6 2.1 0 1.2-1.2 2.1-3 2.1-1.7 0-3-.8-3.8-2.1" fill="none" stroke="var(--bg)" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="22.4" cy="23" r="1.6" fill="var(--accent)" />
    </svg>
  )
}

/** In a pane's top bar: brings the sidebar back when it is hidden (or opens the drawer on a phone). */
export function NavButton() {
  const toggle = useStore((s) => s.toggleSidebar)
  return (
    <button className="icon-btn nav-btn" aria-label="Show sidebar" title={`Show sidebar (${MOD} Shift \\)`} onClick={toggle}>
      <I.PanelLeft size={18} />
    </button>
  )
}

export function Sidebar() {
  const lib = useLibrary()
  const set = useStore((s) => s.set)
  const isDark = useStore((s) => s.dark)
  const setSettings = useStore((s) => s.setSettings)
  const top = lib.children.get('') ?? []
  const starredProjects = lib.projects.filter((p) => p.starred)
  const starredNotes = lib.live.filter((n) => n.starred)
  const important = lib.live.filter((n) => n.important)
  const recent = lib.live.filter((n) => n.title || n.words).slice(0, 5)
  const looseDrop = useDrop(null, { notes: true })
  const rootDrop = useDrop(null, { projects: true })

  return (
    <aside className="sidebar" aria-label="Library">
      <div className="brand">
        <Logo />
        <span className="brand-name">Sonatelle</span>
        <span className="spacer" />
        <button className="icon-btn" aria-label="Hide sidebar" title={`Hide sidebar (${MOD} Shift \\)`} onClick={() => useStore.getState().toggleSidebar()}>
          <I.PanelLeft size={17} />
        </button>
        <button className="icon-btn new-btn" aria-label="New note" title="New note (Alt N)" onClick={() => act.newNote()}>
          <I.Edit size={17} />
        </button>
      </div>

      <div className="sidebar-actions">
        <button className="search-trigger" onClick={() => set({ searchOpen: true })}>
          <I.Search size={15} />
          Search
          <span className="kbd">{MOD} K</span>
        </button>
      </div>

      <nav className="sidebar-scroll">
        {recent.length > 0 && (
          <Group id={GROUPS.recent} name="Recent">
            {recent.map((n) => (
              <NoteRow key={n.id} n={n} />
            ))}
          </Group>
        )}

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

        {lib.tags.size > 0 && (
          <Group id={GROUPS.tags} name="Tags" count={lib.tags.size}>
            {[...lib.tags.values()].map((t) => (
              <TagRow key={t.name} name={t.name} color={t.color} count={t.count} />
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

function TagRow({ name, color, count }: { name: string; color: string; count: number }) {
  const active = useStore((s) => s.selection?.kind === 'tag' && s.selection.id.toLowerCase() === name.toLowerCase())
  const openTag = useStore((s) => s.openTag)
  return (
    <div className="row tag">
      <button className={'row-btn' + (active ? ' active' : '')} aria-current={active ? 'page' : undefined} onClick={() => openTag(name)}>
        <span className="tag-dot" style={{ background: color }} />
        <span className="name">{name}</span>
        <span className="count">{count}</span>
      </button>
    </div>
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
      <div className={'row project' + (drop.over ? ' drop' : '')} {...drop.props} onContextMenu={(e) => openContextMenu(e, projectMenu(p))}>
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
            <NoteRow key={n.id} n={n} order={{ projectId: p.id, list: notes }} />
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

export type NoteOrder = { projectId: string; list: NoteMeta[] }

/** Lets notes be dropped above or below a note in a project's list, to reorder them. */
export function useReorder(n: NoteMeta, order?: NoteOrder) {
  const [edge, setEdge] = useState<'above' | 'below' | null>(null)
  const below = (e: DragEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientY >= r.top + r.height / 2
  }
  const props = order && {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(NOTE_MIME)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setEdge(below(e) ? 'below' : 'above')
    },
    // Moving onto the row's own text also fires a leave: only clear when the pointer really left the row.
    onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setEdge(null),
    onDrop: (e: DragEvent) => {
      const id = e.dataTransfer.getData(NOTE_MIME)
      setEdge(null)
      if (!id) return
      e.preventDefault()
      e.stopPropagation()
      act.placeNote(id, order.projectId, order.list, n.id, below(e))
    },
  }
  return { cls: edge ? ` drop-${edge}` : '', props }
}

function NoteRow({ n, order }: { n: NoteMeta; order?: NoteOrder }) {
  const active = useStore((s) => s.selection?.kind === 'note' && s.selection.id === n.id)
  const openNote = useStore((s) => s.openNote)
  const [menuOpen, setMenuOpen] = useState(false)
  const reorder = useReorder(n, order)
  return (
    <div className={'row note' + reorder.cls} {...reorder.props} onContextMenu={(e) => openContextMenu(e, noteMenu(n))}>
      <button
        className={'row-btn' + (active ? ' active' : '') + (n.title ? '' : ' untitled')}
        aria-current={active ? 'page' : undefined}
        draggable={n.deletedAt === null}
        onDragStart={(e) => dragNote(e, n.id)}
        onClick={() => openNote(n.id)}
      >
        <I.Notes size={15} className="row-icon" />
        <span className="name">{n.title || 'Untitled'}</span>
        {(n.starred || n.important) && (
          <span className="marks">
            {n.important && <I.Pick filled size={11} className="mark-pick" />}
            {n.starred && <I.Star filled size={11} className="mark-star" />}
          </span>
        )}
      </button>
      <div className={'row-tools' + (menuOpen ? ' open' : '')}>
        <MenuButton label={`${n.title || 'Untitled'} options`} icon={<I.More size={15} />} onOpenChange={setMenuOpen} items={() => noteMenu(n)} />
      </div>
    </div>
  )
}
