import { useEffect, type CSSProperties } from 'react'
import { useLibrary } from './data'
import { useStore } from './store'
import { start, useSync } from './sync'
import { migrateBrowserNotes } from './migrate'
import * as act from './actions'
import { Sidebar } from './components/Sidebar'
import { Resizer } from './components/Resizer'
import { MainPane, UnlockScreen } from './components/MainPane'
import { SearchPalette } from './components/SearchPalette'
import { SettingsDialog } from './components/SettingsDialog'
import { DialogHost, ToastHost, toast } from './components/Dialogs'

/** Keeps <html data-theme> in step with the setting and the OS. */
function useTheme() {
  const theme = useStore((s) => s.settings.theme)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'system' ? mq.matches : theme === 'dark'
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      useStore.getState().set({ dark })
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      const s = useStore.getState()
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        s.set({ searchOpen: !s.searchOpen })
      } else if (e.altKey && !mod && e.code === 'KeyN') {
        e.preventDefault()
        const sel = s.selection
        act.newNote(sel?.kind === 'project' ? sel.id : null)
      } else if (mod && e.key === '\\') {
        e.preventDefault()
        s.set({ focus: !s.focus })
      } else if (e.key === 'Escape' && s.focus && !document.querySelector('.scrim')) {
        s.set({ focus: false })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

function Shell() {
  const lib = useLibrary()
  const status = useSync((s) => s.status)
  const s = useStore()

  // If the remembered selection has gone, start on the welcome page.
  useEffect(() => {
    if (!lib.ready || status !== 'online' || !s.selection) return
    const gone = s.selection.kind === 'note' ? !lib.noteById.has(s.selection.id) : !lib.projectById.has(s.selection.id)
    if (gone) s.select(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib.ready, status])

  useEffect(() => {
    if (status === 'online') migrateBrowserNotes()
  }, [status])

  // Show the open note or project in the browser tab.
  const sel = s.selection
  const label = !sel ? '' : sel.kind === 'note' ? lib.noteById.get(sel.id)?.title || 'Untitled' : lib.projectById.get(sel.id)?.name || ''
  useEffect(() => {
    document.title = label ? `${label} · Sonatelle` : 'Sonatelle'
  }, [label])

  const cls = ['app', s.focus && 'focus', s.navOpen && 'nav-open', s.selection && 'has-note'].filter(Boolean).join(' ')
  return (
    <div className={cls} style={{ '--sidebar-w': `${s.sidebarWidth}px` } as CSSProperties}>
      <Sidebar />
      <Resizer />
      {s.navOpen && <div className="nav-scrim" onClick={() => s.set({ navOpen: false })} />}
      <MainPane />
      {s.searchOpen && <SearchPalette />}
      {s.settingsOpen && <SettingsDialog />}
      <UnlockScreen />
      <DialogHost />
      <ToastHost />
    </div>
  )
}

export function App() {
  useTheme()
  useShortcuts()
  useEffect(() => {
    start()
    const onRejected = (e: Event) => toast(`A change could not be saved: ${(e as CustomEvent<string>).detail}`)
    window.addEventListener('sonatelle:rejected', onRejected)
    return () => window.removeEventListener('sonatelle:rejected', onRejected)
  }, [])
  return <Shell />
}
