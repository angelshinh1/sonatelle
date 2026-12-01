import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Health } from '../../shared/types.ts'
import { api } from '../api'
import { defaultSettings, FONT_SIZE, useStore, WIDTH, type Settings } from '../store'
import { ALT, MOD, SHIFT } from '../editor/commands'
import { parseHex } from '../lib/color'
import { refresh, resetLocal, useSync } from '../sync'
import { relativeTime } from '../lib/text'
import { ask, Modal, toast } from './Dialogs'
import * as I from './Icons'
import * as act from '../actions'

function Segmented<K extends keyof Settings>({ k, options }: { k: K; options: { value: Settings[K]; label: ReactNode }[] }) {
  const value = useStore((s) => s.settings[k])
  const setSettings = useStore((s) => s.setSettings)
  return (
    <div className="segmented" role="group">
      {options.map((o) => (
        <button key={String(o.value)} aria-pressed={value === o.value} onClick={() => setSettings({ [k]: o.value } as Partial<Settings>)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Row({ name, desc, children }: { name: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting">
      <div>
        <div className="s-name">{name}</div>
        {desc && <div className="s-desc">{desc}</div>}
      </div>
      {children}
    </div>
  )
}

const Dot = ({ ok }: { ok: boolean | null }) => <span className={'health-dot ' + (ok === null ? 'off' : ok ? 'ok' : 'bad')} />

export function SettingsDialog() {
  const set = useStore((s) => s.set)
  const status = useSync((s) => s.status)
  const file = useRef<HTMLInputElement>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const close = () => set({ settingsOpen: false })
  const [tab, setTab] = useState<'appearance' | 'writing' | 'data' | 'keys'>('appearance')

  const loadHealth = () => api<Health>('GET', '/health').then(setHealth, () => setHealth(null))
  useEffect(() => {
    loadHealth()
  }, [])

  const run = async (label: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(label)
    try {
      await fn()
      toast(done)
      await loadHealth()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const doImport = async (f: File) => {
    try {
      const data = JSON.parse(await f.text())
      const ok = await ask.confirm({
        title: 'Import a backup',
        body: 'This adds anything missing from the file and keeps everything already here.',
        confirm: 'Merge it in',
      })
      if (!ok) return
      const r = await api<{ projects: number; notes: number }>('POST', '/import?mode=merge', data)
      await resetLocal()
      toast(`Imported ${r.notes} notes and ${r.projects} projects`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not read that file.')
    }
  }

  const b = health?.backups
  const TABS = [
    ['appearance', 'Appearance', <I.Palette key="a" size={16} />],
    ['writing', 'Writing', <I.Edit key="w" size={16} />],
    ['data', 'Backups and data', <I.Database key="d" size={16} />],
    ['keys', 'Shortcuts', <I.Keyboard key="k" size={16} />],
  ] as const
  return (
    <Modal label="Settings" onClose={close} className="dialog settings">
      <nav className="settings-nav" aria-label="Settings sections">
        <h3>Settings</h3>
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={'settings-tab' + (tab === id ? ' active' : '')} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            {icon}
            {label}
          </button>
        ))}
      </nav>
      <div className="settings-body">
        <button className="icon-btn settings-close" aria-label="Close settings" onClick={close}>
          <I.Close size={17} />
        </button>
        {tab === 'appearance' && <Appearance />}
        {tab === 'writing' && <Writing />}
        {tab === 'keys' && <Shortcuts />}
        {tab === 'data' && (
          <>
            <h4 className="settings-title">Backups and data</h4>
      <Row
        name="Snapshots"
        desc={
          <>
            {b ? `${b.snapshots.count} kept${b.snapshots.last ? `, last ${relativeTime(b.snapshots.last)}` : ''}. ` : ''}Full copies of the database, taken every half hour after changes.
          </>
        }
      >
        <button className="btn btn-ghost" disabled={!!busy || status !== 'online'} onClick={() => run('snap', () => api('POST', '/backups/snapshot'), 'Snapshot saved')}>
          {busy === 'snap' ? 'Saving' : 'Take one now'}
        </button>
      </Row>
      <Row
        name="Markdown mirror"
        desc={
          b && !b.mirror.enabled ? (
            'Turned off on the server.'
          ) : (
            <>
              Every note as a .md file in a git repo{b?.mirror.remote ? ', pushed to your remote' : ''}.{b?.mirror.last ? ` Last saved ${relativeTime(b.mirror.last)}.` : ''}
              {b?.mirror.lastError && <span className="s-warn"> {b.mirror.lastError}</span>}
            </>
          )
        }
      >
        <button className="btn btn-ghost" disabled={!!busy || !b?.mirror.enabled || status !== 'online'} onClick={() => run('mirror', () => api('POST', '/backups/mirror'), 'Mirror saved')}>
          {busy === 'mirror' ? 'Saving' : 'Save now'}
        </button>
      </Row>
      <Row name="Export or import" desc="One JSON file with everything, to keep anywhere you like.">
        <div style={{ display: 'flex', gap: 6 }}>
          <a className="btn btn-ghost" href="./api/export" download>
            <I.Download size={15} /> Export
          </a>
          <button className="btn btn-ghost" onClick={() => file.current?.click()}>
            <I.Upload size={15} /> Import
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) doImport(f)
            }}
          />
        </div>
      </Row>

      <div className="settings-sub">Server</div>
      {health ? (
        <div className="health">
          <span>
            <Dot ok={health.db.primary === 'ok'} /> Database
          </span>
          <span>
            <Dot ok={health.db.replica === 'ok' ? true : health.db.replica === 'failed' ? false : null} /> Fallback copy
          </span>
          <span>
            <Dot ok={health.cache.redis === 'disabled' ? null : health.cache.redis === 'up'} /> Redis cache{health.cache.redis === 'disabled' ? ', off' : ''}
          </span>
          <span>
            <Dot ok={health.events.redisStream === 'disabled' ? null : health.events.redisStream === 'up'} /> Event stream{health.events.redisStream === 'disabled' ? ', off' : ''}
          </span>
          {health.db.recoveredFrom && <span className="s-warn">Recovered from a fallback at start-up.</span>}
        </div>
      ) : (
        <p className="s-desc">{status === 'offline' ? 'The server is out of reach. Changes are kept on this device until it is back.' : 'Checking'}</p>
      )}

            <div className="dialog-actions">
              <button className="btn btn-ghost" onClick={() => refresh().then(loadHealth)}>
                Refresh
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

const PRESETS: { id: Settings['preset']; name: string; desc: string; light: string[]; dark: string[] }[] = [
  { id: 'paper', name: 'Paper', desc: 'Warm ivory, clay accent', light: ['#fbfaf7', '#f4f2ed', '#2b2a26', '#a8573b'], dark: ['#1d1c1a', '#181715', '#ebe8e1', '#e0896a'] },
  { id: 'sage', name: 'Sage', desc: 'Muted natural greens', light: ['#f9faf6', '#f0f2eb', '#2b2a26', '#557a5c'], dark: ['#1a1d1a', '#151815', '#ebe8e1', '#8fbf96'] },
  { id: 'lavender', name: 'Lavender', desc: 'Soft purple', light: ['#faf9fc', '#f2f0f7', '#2b2a26', '#7563b0'], dark: ['#1c1b20', '#17161b', '#ebe8e1', '#ac9cec'] },
  { id: 'midnight', name: 'Midnight', desc: 'Cool blue-grey', light: ['#f8f9fb', '#eff1f5', '#23262d', '#4561c9'], dark: ['#15171c', '#111317', '#e4e7ee', '#8aa4ff'] },
  { id: 'graphite', name: 'Graphite', desc: 'Neutral and quiet', light: ['#fbfbfa', '#f3f3f2', '#262626', '#333333'], dark: ['#1b1b1b', '#161616', '#e8e8e6', '#e2e2e0'] },
]
const ACCENTS = ['#a8573b', '#c9921c', '#557a5c', '#2f7d7a', '#4561c9', '#7563b0', '#b4489c', '#d4574a']

function Swatch({ colors }: { colors: string[] }) {
  return (
    <span className="preset-swatch" style={{ background: colors[0] }}>
      <span style={{ background: colors[1] }} />
      <span className="ps-ink" style={{ background: colors[2] }} />
      <span className="ps-accent" style={{ background: colors[3] }} />
    </span>
  )
}

function Appearance() {
  const s = useStore((st) => st.settings)
  const dark = useStore((st) => st.dark)
  const setSettings = useStore((st) => st.setSettings)
  const [hex, setHex] = useState(s.accent ?? '')
  return (
    <>
      <h4 className="settings-title">Appearance</h4>
      <Row name="Theme" desc="Follow your system, or pick a side.">
        <Segmented
          k="theme"
          options={[
            { value: 'system', label: <><I.Monitor size={14} /> System</> },
            { value: 'light', label: <><I.Sun size={14} /> Light</> },
            { value: 'dark', label: <><I.Moon size={14} /> Dark</> },
          ]}
        />
      </Row>
      <div className="setting stacked">
        <div>
          <div className="s-name">Palette</div>
          <div className="s-desc">Each one has a light and a dark side.</div>
        </div>
        <div className="presets" role="radiogroup" aria-label="Palette">
          {PRESETS.map((p) => (
            <button key={p.id} role="radio" aria-checked={s.preset === p.id} className="preset" onClick={() => setSettings({ preset: p.id })}>
              <Swatch colors={dark ? p.dark : p.light} />
              <span className="preset-name">{p.name}</span>
              <span className="preset-desc">{p.desc}</span>
            </button>
          ))}
        </div>
      </div>
      <Row name="Accent" desc="Links, checkboxes and highlights. Any colour stays readable.">
        <div className="accents">
          <button className={'accent-dot auto' + (s.accent === null ? ' on' : '')} aria-label="Use the palette accent" title="Palette accent" onClick={() => (setSettings({ accent: null }), setHex(''))}>
            <I.Close size={12} />
          </button>
          {ACCENTS.map((c) => (
            <button key={c} className={'accent-dot' + (s.accent === c ? ' on' : '')} style={{ '--c': c } as CSSProperties} aria-label={`Accent ${c}`} title={c} onClick={() => (setSettings({ accent: c }), setHex(c))} />
          ))}
          <label className="accent-dot custom" title="Pick any colour">
            <input type="color" value={s.accent ?? '#a8573b'} aria-label="Custom accent colour" onChange={(e) => (setSettings({ accent: e.target.value }), setHex(e.target.value))} />
          </label>
          <input
            className="text-input hex-input"
            value={hex}
            placeholder="#hex"
            aria-label="Accent hex code"
            onChange={(e) => {
              setHex(e.target.value)
              const v = e.target.value.startsWith('#') ? e.target.value : '#' + e.target.value
              const rgb = parseHex(v)
              if (rgb && v.length === 7) setSettings({ accent: v.toLowerCase() })
            }}
          />
        </div>
      </Row>
      <Row name="Reading type" desc="The typeface for note text.">
        <Segmented
          k="bodyFont"
          options={[
            { value: 'serif', label: <span style={{ fontFamily: 'var(--font-serif)', fontSize: 14 }}>Serif</span> },
            { value: 'book', label: <span style={{ fontFamily: 'var(--font-display)', fontSize: 14.5 }}>Book</span> },
            { value: 'sans', label: 'Sans' },
            { value: 'mono', label: <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>Mono</span> },
          ]}
        />
      </Row>
      <Row name="Text size" desc={`${s.fontSize}px`}>
        <input className="range" type="range" min={FONT_SIZE.min} max={FONT_SIZE.max} step={1} value={s.fontSize} aria-label="Text size" onChange={(e) => setSettings({ fontSize: Number(e.target.value) })} />
      </Row>
      <Row name="Reading width" desc={`${s.width}px`}>
        <input className="range" type="range" min={WIDTH.min} max={WIDTH.max} step={20} value={s.width} aria-label="Reading width" onChange={(e) => setSettings({ width: Number(e.target.value) })} />
      </Row>
      <Row name="Paragraph spacing">
        <Segmented
          k="spacing"
          options={[
            { value: 'tight', label: 'Tight' },
            { value: 'normal', label: 'Normal' },
            { value: 'airy', label: 'Airy' },
          ]}
        />
      </Row>
      <Row name="Density" desc="How much fits in the sidebar and lists.">
        <Segmented
          k="density"
          options={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' },
          ]}
        />
      </Row>
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={() => (setSettings({ ...defaultSettings, theme: s.theme }), setHex(''))}>
          <I.Restore size={15} /> Reset appearance
        </button>
      </div>
    </>
  )
}

function Toggle({ k, label }: { k: 'typewriter' | 'focusCount'; label: string }) {
  const on = useStore((st) => st.settings[k])
  const setSettings = useStore((st) => st.setSettings)
  return <button role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => setSettings({ [k]: !on })} />
}

function Writing() {
  return (
    <>
      <h4 className="settings-title">Writing</h4>
      <Row name="Typewriter scrolling" desc="In focus mode, keep the line you are writing near the middle of the screen.">
        <Toggle k="typewriter" label="Typewriter scrolling" />
      </Row>
      <Row name="Word count in focus mode" desc="A small count in the corner while you write.">
        <Toggle k="focusCount" label="Word count in focus mode" />
      </Row>
      <div className="settings-sub">Markdown shortcuts</div>
      <p className="s-desc">
        Start a line with <span className="kbd">#</span> <span className="kbd">##</span> <span className="kbd">###</span> for headings, <span className="kbd">-</span> for a list,{' '}
        <span className="kbd">1.</span> for numbers, <span className="kbd">[ ]</span> for a checklist, <span className="kbd">&gt;</span> for a quote, <span className="kbd">```</span> for code and{' '}
        <span className="kbd">---</span> for a divider. Type <span className="kbd">$x^2$</span> for inline maths, <span className="kbd">/</span> for any block and <span className="kbd">[[</span> to link a note.
      </p>
      <Glossary />
    </>
  )
}

function Glossary() {
  const glossary = useSync((s) => s.glossary)
  const terms = Object.entries(glossary).sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))
  return (
    <>
      <div className="settings-sub">Glossary</div>
      <p className="s-desc">Select a word in a note and choose Add to glossary from the toolbar's more menu. Terms are underlined in every note, with the definition on hover.</p>
      {terms.length === 0 && <p className="s-desc">No terms yet.</p>}
      {terms.map(([term, def]) => (
        <Row key={term} name={term} desc={def}>
          <span className="gloss-actions">
              <button className="icon-btn" aria-label={`Edit ${term}`} title="Edit" onClick={() => void act.defineTerm(term)}>
              <I.Edit size={15} />
            </button>
            <button className="icon-btn" aria-label={`Remove ${term}`} title="Remove" onClick={() => act.removeTerm(term)}>
              <I.Trash size={15} />
            </button>
          </span>
        </Row>
      ))}
    </>
  )
}

const KEYS: [string, string[]][] = [
  ['Search', [MOD, 'K']],
  ['New note', [ALT, 'N']],
  ['Focus mode', [MOD, '\\']],
  ['Show or hide the sidebar', [MOD, SHIFT, '\\']],
  ['Block menu', [MOD, '/']],
  ['Insert a block', ['/']],
  ['Link to a note', ['[[']],
  ['Bold', [MOD, 'B']],
  ['Italic', [MOD, 'I']],
  ['Underline', [MOD, 'U']],
  ['Strikethrough', [MOD, SHIFT, 'X']],
  ['Inline code', [MOD, 'E']],
  ['Numbered list', [MOD, SHIFT, '7']],
  ['Bulleted list', [MOD, SHIFT, '8']],
  ['Checklist', [MOD, SHIFT, '9']],
  ['Heading 1, 2, 3', [MOD, ALT, '1 2 3']],
  ['Move block up or down', [ALT, SHIFT, '↑ ↓']],
  ['Duplicate block', [MOD, 'D']],
  ['Undo', [MOD, 'Z']],
  ['Redo', [MOD, SHIFT, 'Z']],
  ['Formatting toolbar', [ALT, 'F10']],
]

function Shortcuts() {
  return (
    <>
      <h4 className="settings-title">Keyboard shortcuts</h4>
      <div className="shortcuts">
        {KEYS.map(([name, keys]) => (
          <div key={name} className="shortcut">
            <span>{name}</span>
            <span>
              {keys.map((k) => (
                <span key={k} className="kbd">
                  {k}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
    </>
  )
}
