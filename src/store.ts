import { create } from 'zustand'

/* ------------------------------------------------------------------ */
/* Settings, saved in localStorage                                     */
/* ------------------------------------------------------------------ */

export type ThemePref = 'system' | 'light' | 'dark'

export interface Settings {
  theme: ThemePref
  /** Serif reads like Medium and Anthropic; sans reads like Linear and Wealthsimple. */
  bodyFont: 'serif' | 'sans'
  textSize: 's' | 'm' | 'l'
  width: 'narrow' | 'wide'
}

const SETTINGS_KEY = 'sonatelle:settings'
const UI_KEY = 'sonatelle:ui:v3'

const defaultSettings: Settings = { theme: 'system', bodyFont: 'serif', textSize: 'm', width: 'narrow' }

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
  starred: 'g:starred',
  important: 'g:important',
  all: 'g:all',
  projects: 'g:projects',
  trash: 'g:trash',
} as const

export type Selection = { kind: 'note'; id: string } | { kind: 'project'; id: string } | null

export const SIDEBAR = { min: 220, max: 520, default: 288 }

interface UiPersisted {
  selection: Selection
  expanded: Record<string, boolean>
  sidebarWidth: number
}

const defaultUi: UiPersisted = {
  selection: null,
  expanded: { [GROUPS.starred]: true, [GROUPS.projects]: true },
  sidebarWidth: SIDEBAR.default,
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

  select: (s: Selection) => void
  openNote: (id: string | null) => void
  openProject: (id: string) => void
  setSidebarWidth: (w: number) => void
  toggle: (id: string, open?: boolean) => void
  expand: (ids: string[]) => void
  setSettings: (patch: Partial<Settings>) => void
  set: (patch: Partial<Pick<State, 'navOpen' | 'focus' | 'searchOpen' | 'settingsOpen' | 'focusTitleOf' | 'dark'>>) => void
}

export const useStore = create<State>((set, get) => ({
  ...load(UI_KEY, defaultUi),
  settings: load(SETTINGS_KEY, defaultSettings),
  navOpen: false,
  focus: false,
  searchOpen: false,
  settingsOpen: false,
  focusTitleOf: null,
  dark: typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark',

  select: (selection) => set({ selection, navOpen: false }),
  openNote: (id) => set({ selection: id ? { kind: 'note', id } : null, navOpen: false }),
  openProject: (id) => set({ selection: { kind: 'project', id }, navOpen: false }),
  setSidebarWidth: (w) => set({ sidebarWidth: Math.round(Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, w))) }),
  toggle: (id, open) => set({ expanded: { ...get().expanded, [id]: open ?? !get().expanded[id] } }),
  expand: (ids) => set({ expanded: { ...get().expanded, ...Object.fromEntries(ids.map((i) => [i, true])) } }),
  setSettings: (patch) => {
    const settings = { ...get().settings, ...patch }
    save(SETTINGS_KEY, settings)
    set({ settings })
  },
  set: (patch) => set(patch),
}))

useStore.subscribe((s) => save(UI_KEY, { selection: s.selection, expanded: s.expanded, sidebarWidth: s.sidebarWidth }))

/** The open note's id, if a note is what's open. */
export const useNoteId = () => useStore((s) => (s.selection?.kind === 'note' ? s.selection.id : null))
