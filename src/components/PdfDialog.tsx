import { useState, type ReactNode } from 'react'
import type { NoteMeta } from '../../shared/types.ts'
import { clientId } from '../api'
import { useStore } from '../store'
import { useSync } from '../sync'
import { Modal, toast } from './Dialogs'

/*
 * Export as PDF: the server prints the note in headless Chromium (server/pdf.ts)
 * and the file downloads straight away, with no print window.
 */

interface PdfOptions {
  paper: 'A4' | 'Letter'
  orientation: 'portrait' | 'landscape'
  margins: 'narrow' | 'normal' | 'wide'
  size: 'small' | 'medium' | 'large'
  title: boolean
  numbers: boolean
  details: boolean
  expand: boolean
}

const KEY = 'sonatelle:pdf'
const DEFAULTS: PdfOptions = { paper: 'A4', orientation: 'portrait', margins: 'normal', size: 'medium', title: true, numbers: true, details: false, expand: true }

function load(): PdfOptions {
  try {
    const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
    // Older saves spelled it "letter".
    if (saved.paper !== 'A4') saved.paper = 'Letter'
    return saved
  } catch {
    return DEFAULTS
  }
}

/** Waits (briefly) for edits still on their way to the server, so the PDF has the latest words. */
async function settled() {
  for (let i = 0; i < 50 && useSync.getState().pending > 0; i++) await new Promise((r) => setTimeout(r, 100))
}

async function download(note: NoteMeta, o: PdfOptions) {
  await settled()
  const { bodyFont, preset } = useStore.getState().settings
  const res = await fetch(`./api/notes/${note.id}/pdf`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-client-id': clientId },
    body: JSON.stringify({ ...o, font: bodyFont, preset }),
    credentials: 'same-origin',
  })
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `Export failed (${res.status})`)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await res.blob())
  a.download = `${(note.title || 'Untitled').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.pdf`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function Choice<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="group">
      {options.map(([v, label]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="setting">
      <div className="s-name">{name}</div>
      {children}
    </div>
  )
}

export function PdfDialog({ note, onClose }: { note: NoteMeta; onClose: () => void }) {
  const [o, setO] = useState(load)
  const set = (patch: Partial<PdfOptions>) => setO({ ...o, ...patch })
  const flag = (k: 'title' | 'numbers' | 'details' | 'expand', label: string) => (
    <Row name={label}>
      <button type="button" role="switch" aria-checked={o[k]} aria-label={label} className="switch" onClick={() => set({ [k]: !o[k] })} />
    </Row>
  )
  const [busy, setBusy] = useState(false)
  const go = async () => {
    localStorage.setItem(KEY, JSON.stringify(o))
    setBusy(true)
    try {
      await download(note, o)
      onClose()
    } catch (e) {
      toast(e instanceof TypeError ? 'The server is unreachable, so the PDF cannot be made right now.' : (e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal label="Export as PDF" onClose={onClose} className="dialog pdf-dialog">
      <h3>Export as PDF</h3>
      <Row name="Paper">
        <Choice value={o.paper} options={[['A4', 'A4'], ['Letter', 'Letter']]} onChange={(paper) => set({ paper })} />
      </Row>
      <Row name="Orientation">
        <Choice value={o.orientation} options={[['portrait', 'Portrait'], ['landscape', 'Landscape']]} onChange={(orientation) => set({ orientation })} />
      </Row>
      <Row name="Margins">
        <Choice value={o.margins} options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']]} onChange={(margins) => set({ margins })} />
      </Row>
      <Row name="Text size">
        <Choice value={o.size} options={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} onChange={(size) => set({ size })} />
      </Row>
      {flag('title', 'Include the title')}
      {flag('numbers', 'Page numbers')}
      {flag('details', 'Include date and tags')}
      {flag('expand', 'Open collapsed sections')}
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" autoFocus disabled={busy} onClick={() => void go()}>
          {busy ? 'Making the PDF' : 'Export'}
        </button>
      </div>
    </Modal>
  )
}
