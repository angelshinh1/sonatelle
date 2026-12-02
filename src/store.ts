import { create } from 'zustand'

/* ------------------------------------------------------------------ */
/* Settings, saved in localStorage                                     */
/* ------------------------------------------------------------------ */

export type ThemePref = 'system' | 'light' | 'dark'

export type Preset = 'paper' | 'sage' | 'lavender' | 'midnight' | 'graphite'
export type BodyFont = 'serif' | 'sans' | 'book' | 'mono'

export interface Settings {
  theme: ThemePref
  /** A palette for both light and dark. */
  preset: Preset
  /** A custom accent colour (hex), or null for the preset's own. */
  accent: string | null
  bodyFont: BodyFont
  /** Body text size in px. */
  fontSize: number
  /** Reading column width in px. */
  width: number
  spacing: 'tight' | 'normal' | 'airy'
  density: 'comfortable' | 'compact'
  /** Focus mode keeps the line being written near the middle of the screen. */
  typewriter: boolean
  /** Focus mode shows a word count. */
  focusCount: boolean
}

const SETTINGS_KEY = 'sonatelle:settings'
const UI_KEY = 'sonatelle:ui:v3'

export const defaultSettings: Settings = {
  theme: 'system',
  preset: 'paper',
  accent: null,
  bodyFont: 'serif',
  fontSize: 19,
  width: 700,
  spacing: 'normal',
  density: 'comfortable',
  typewriter: false,
  focusCount: true,
}

export const FONT_SIZE = { min: 15, max: 24 }
export const WIDTH = { min: 560, max: 1040 }

/** Settings saved by older versions used other names and shapes. */
function loadSettings(): Settings {
  let raw: Record<string, unknown> = {}
  try {
    raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') ?? {}
  } catch {
    /* fall back to defaults */
  }
  const s = load(SETTINGS_KEY, defaultSettings)
  if (typeof raw.width === 'string') s.width = raw.width === 'wide' ? 880 : defaultSettings.width
  if (typeof raw.textSize === 'string' && raw.fontSize === undefined) s.fontSize = ({ s: 17, m: 19, l: 21 } as Record<string, number>)[raw.textSize] ?? 19
  const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
  s.fontSize = clamp(s.fontSize, FONT_SIZE.min, FONT_SIZE.max, defaultSettings.fontSize)
  s.width = clamp(s.width, WIDTH.min, WIDTH.max, defaultSettings.width)
  if (s.accent !== null && !/^#[0-9a-f]{6}$/i.test(String(s.accent))) s.accent = null
  return s
}

function load<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const saved = JSON.parse(raw)
    // Keep only keys we still know about.
    return Object.fromEntries(Object.keys(fallback).map((k) => [k, k in saved ? saved[k] : (fallback as never)[k]])) as T
  } catch {
    return fallback
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* private mode or full storage: it just won't persist */
  }
}

/* ------------------------------------------------------------------ */
/* UI state                                                            */
/* ------------------------------------------------------------------ */

/** Sidebar groups. Project ids share the same expanded map. */
export const GROUPS = {
  recent: 'g:recent',
  starred: 'g:starred',
  tags: 'g:tags',
  important: 'g:important',
  all: 'g:all',
  projects: 'g:projects',
  trash: 'g:trash',
} as const

export type Selection = { kind: 'note'; id: string } | { kind: 'project'; id: string } | { kind: 'tag'; id: string } | null

export const SIDEBAR = { min: 220, max: 520, default: 288 }

interface UiPersisted {
  selection: Selection
  expanded: Record<string, boolean>
  sidebarWidth: number
  /** The sidebar folded away on wide screens. */
  sidebarHidden: boolean
}

const defaultUi: UiPersisted = {
  selection: null,
  expanded: { [GROUPS.recent]: true, [GROUPS.starred]: true, [GROUPS.projects]: true, [GROUPS.tags]: true },
  sidebarWidth: SIDEBAR.default,
  sidebarHidden: false,
}

interface State extends UiPersisted {
  settings: Settings
  /** Sidebar drawer on narrow screens. */
  navOpen: boolean
  focus: boolean
  searchOpen: boolean
  settingsOpen: boolean
  /** A freshly created note whose title should take the caret once it mounts. */
  focusTitleOf: string | null
  /** The theme actually showing, after resolving "system". */
  dark: boolean
  /** The note whose Export as PDF dialog is open. */
  pdfFor: string | null
  /** Read mode: notes open without editing. */
  reading: boolean

  select: (s: Selection) => void
  openNote: (id: string | null) => void
  openProject: (id: string) => void
  setSidebarWidth: (w: number) => void
  toggle: (id: string, open?: boolean) => void
  expand: (ids: string[]) => void
  setSettings: (patch: Partial<Settings>) => void
  openTag: (name: string) => void
  /** Hides or shows the sidebar: folds it on wide screens, opens or closes the drawer on narrow ones. */
  toggleSidebar: () => void
  set: (patch: Partial<Pick<State, 'navOpen' | 'focus' | 'searchOpen' | 'settingsOpen' | 'focusTitleOf' | 'dark' | 'pdfFor' | 'reading'>>) => void
}

export const useStore = create<State>((set, get) => ({
  ...load(UI_KEY, defaultUi),
  settings: loadSettings(),
  navOpen: false,
  focus: false,
  searchOpen: false,
  settingsOpen: false,
  focusTitleOf: null,
  pdfFor: null,
  reading: false,
  dark: typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark',

  select: (selection) => set({ selection, navOpen: false }),
  openNote: (id) => set({ selection: id ? { kind: 'note', id } : null, navOpen: false }),
  openProject: (id) => set({ selection: { kind: 'project', id }, navOpen: false }),
  setSidebarWidth: (w) => set({ sidebarWidth: Math.round(Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, w))) }),
  toggle: (id, open) => set({ expanded: { ...get().expanded, [id]: open ?? !get().expanded[id] } }),
  expand: (ids) => set({ expanded: { ...get().expanded, ...Object.fromEntries(ids.map((i) => [i, true])) } }),
  openTag: (name) => set({ selection: { kind: 'tag', id: name }, navOpen: false }),
  toggleSidebar: () => {
    if (window.matchMedia('(max-width: 860px)').matches) set({ navOpen: !get().navOpen })
    else set({ sidebarHidden: !get().sidebarHidden })
  },
  setSettings: (patch) => {
    const settings = { ...get().settings, ...patch }
    save(SETTINGS_KEY, settings)
    set({ settings })
  },
  set: (patch) => set(patch),
}))

useStore.subscribe((s) => save(UI_KEY, { selection: s.selection, expanded: s.expanded, sidebarWidth: s.sidebarWidth, sidebarHidden: s.sidebarHidden }))

/** The open note's id, if a note is what's open. */
export const useNoteId = () => useStore((s) => (s.selection?.kind === 'note' ? s.selection.id : null))
