import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Health } from '../../shared/types.ts'
import { api } from '../api'
import { useStore, type Settings } from '../store'
import { refresh, resetLocal, useSync } from '../sync'
import { relativeTime } from '../lib/text'
import { ask, Modal, toast } from './Dialogs'
import * as I from './Icons'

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
  return (
    <Modal label="Settings" onClose={close} className="dialog settings">
      <div className="dialog-head">
        <h3>Settings</h3>
        <button className="icon-btn" aria-label="Close settings" onClick={close}>
          <I.Close size={17} />
        </button>
      </div>

      <Row name="Appearance" desc="Follow your system, or pick a side.">
        <Segmented
          k="theme"
          options={[
            { value: 'system', label: <><I.Monitor size={14} /> System</> },
            { value: 'light', label: <><I.Sun size={14} /> Light</> },
            { value: 'dark', label: <><I.Moon size={14} /> Dark</> },
          ]}
        />
      </Row>
      <Row name="Reading type" desc="Serif for long reads, sans for crisp notes.">
        <Segmented
          k="bodyFont"
          options={[
            { value: 'serif', label: <span style={{ fontFamily: 'var(--font-serif)', fontSize: 14 }}>Serif</span> },
            { value: 'sans', label: 'Sans' },
          ]}
        />
      </Row>
      <Row name="Text size">
        <Segmented
          k="textSize"
          options={[
            { value: 's', label: 'Small' },
            { value: 'm', label: 'Medium' },
            { value: 'l', label: 'Large' },
          ]}
        />
      </Row>
      <Row name="Page width">
        <Segmented
          k="width"
          options={[
            { value: 'narrow', label: 'Book' },
            { value: 'wide', label: 'Wide' },
          ]}
        />
      </Row>

      <div className="settings-sub">Backups</div>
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

      <div className="settings-sub">Shortcuts</div>
      <div className="shortcuts">
        <span>Search</span>
        <span>
          <span className="kbd">Ctrl K</span>
        </span>
        <span>New note</span>
        <span>
          <span className="kbd">Alt N</span>
        </span>
        <span>Focus mode</span>
        <span>
          <span className="kbd">Ctrl \</span>
        </span>
        <span>Heading, list, checklist, quote</span>
        <span>
          <span className="kbd">#</span> <span className="kbd">-</span> <span className="kbd">[ ]</span> <span className="kbd">&gt;</span>
        </span>
        <span>Resize the sidebar</span>
        <span>Drag its edge</span>
      </div>
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={() => refresh().then(loadHealth)}>
          Refresh
        </button>
      </div>
    </Modal>
  )
}
