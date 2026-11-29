import { useState } from 'react'
import { useLibrary } from '../data'
import { useStore } from '../store'
import { unlock, useSync } from '../sync'
import * as act from '../actions'
import { NoteView } from './NoteView'
import { NoteCard, ProjectView } from './ProjectView'
import { Logo } from './Sidebar'
import { TagView } from './TagView'
import * as I from './Icons'

/** Whatever is selected in the sidebar: a note, a project, or the welcome page. */
export function MainPane() {
  const lib = useLibrary()
  const selection = useStore((s) => s.selection)

  if (selection?.kind === 'note') {
    const note = lib.noteById.get(selection.id)
    if (note) return <NoteView key={note.id} note={note} />
  }
  if (selection?.kind === 'project') {
    const project = lib.projectById.get(selection.id)
    if (project) return <ProjectView key={project.id} project={project} />
  }
  if (selection?.kind === 'tag') return <TagView key={selection.id} name={selection.id} />
  return <Welcome ready={lib.ready} />
}

function Welcome({ ready }: { ready: boolean }) {
  const set = useStore((s) => s.set)
  const recent = useLibrary().live.filter((n) => n.title || n.words).slice(0, 4)
  return (
    <main className="pane">
      <div className="pane-bar">
        <button className="icon-btn only-narrow" aria-label="Open library" onClick={() => set({ navOpen: true })}>
          <I.Menu size={18} />
        </button>
      </div>
      {ready && (
        <div className="welcome">
          <Logo size={44} />
          <h2>Sonatelle</h2>
          <p>A quiet place to write. Pick up where you left off, or start a fresh page.</p>
          <div className="actions">
            <button className="btn btn-primary" onClick={() => act.newNote()}>
              <I.Plus size={15} /> New note
            </button>
            <button className="btn btn-ghost" onClick={() => set({ searchOpen: true })}>
              <I.Search size={15} /> Search
            </button>
          </div>
          {recent.length > 0 && (
            <div className="welcome-recent">
              <h3>Recently edited</h3>
              <div className="p-list">
                {recent.map((n) => (
                  <NoteCard key={n.id} n={n} showProject />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  )
}

/** Shown when the server has an access token set and this browser hasn't unlocked yet. */
export function UnlockScreen() {
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const status = useSync((s) => s.status)
  if (status !== 'locked') return null
  return (
    <div className="unlock">
      <form
        className="unlock-card"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          try {
            await unlock(token)
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <Logo size={40} />
        <h2>Sonatelle</h2>
        <p>This library is locked. Enter its access token once on this device.</p>
        <input className="text-input" type="password" autoFocus autoComplete="current-password" value={token} onChange={(e) => setToken(e.target.value)} aria-label="Access token" />
        {error && <p className="unlock-error">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={!token || busy}>
          Unlock
        </button>
      </form>
    </div>
  )
}
