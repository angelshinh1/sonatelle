import { useEffect, type CSSProperties } from 'react'
import { accentVars } from './lib/color'
import { PreviewHost } from './editor/preview'
import { ContextMenuHost } from './components/ContextMenu'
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

const FONTS: Record<string, string> = { serif: 'var(--font-serif)', sans: 'var(--font-ui)', book: 'var(--font-display)', mono: 'var(--font-mono)' }
const SPACING: Record<string, string> = { tight: '0.5em', normal: '0.85em', airy: '1.3em' }
const ACCENT_KEYS = ['--accent', '--accent-ink', '--accent-text', '--accent-soft', '--selection']

/** Applies the appearance settings to <html>: theme, palette, accent, type and spacing. */
function useTheme() {
  const s = useStore((st) => st.settings)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = s.theme === 'system' ? mq.matches : s.theme === 'dark'
      const root = document.documentElement
      root.dataset.theme = dark ? 'dark' : 'light'
      root.dataset.preset = s.preset
      root.dataset.density = s.density
      for (const k of ACCENT_KEYS) root.style.removeProperty(k)
      if (s.accent) {
        const vars = accentVars(s.accent, getComputedStyle(root).getPropertyValue('--bg').trim(), dark)
        for (const [k, v] of Object.entries(vars ?? {})) root.style.setProperty(k, v)
      }
      root.style.setProperty('--body-size', `${s.fontSize}px`)
      root.style.setProperty('--measure', `${s.width}px`)
      root.style.setProperty('--para-gap', SPACING[s.spacing] ?? SPACING.normal)
      root.style.setProperty('--font-body', FONTS[s.bodyFont] ?? FONTS.serif)
      useStore.getState().set({ dark })
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [s])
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
      } else if (mod && e.shiftKey && e.code === 'Backslash') {
        e.preventDefault()
        s.toggleSidebar()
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
    const gone = s.selection.kind === 'note' ? !lib.noteById.has(s.selection.id) : s.selection.kind === 'project' ? !lib.projectById.has(s.selection.id) : !lib.tags.has(s.selection.id.toLowerCase())
    if (gone) s.select(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib.ready, status])

  useEffect(() => {
    if (status === 'online') migrateBrowserNotes()
  }, [status])

  // Show the open note or project in the browser tab.
  const sel = s.selection
  const label = !sel ? '' : sel.kind === 'note' ? lib.noteById.get(sel.id)?.title || 'Untitled' : sel.kind === 'tag' ? `#${sel.id}` : lib.projectById.get(sel.id)?.name || ''
  useEffect(() => {
    document.title = label ? `${label} · Sonatelle` : 'Sonatelle'
  }, [label])

  const cls = ['app', s.focus && 'focus', s.navOpen && 'nav-open', s.sidebarHidden && 'nav-hidden', s.selection && 'has-note'].filter(Boolean).join(' ')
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
      <PreviewHost />
      <ContextMenuHost />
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
