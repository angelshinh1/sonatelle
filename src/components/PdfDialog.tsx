import { useState, type ReactNode } from 'react'
import type { NoteMeta } from '../../shared/types.ts'
import { Modal } from './Dialogs'

/*
 * Export as PDF through the browser's own print dialog ("Save as PDF"), which
 * keeps text selectable and maths, images and tables exactly as on screen.
 * The choices here become an @page rule and a few classes on <html> while printing.
 */

interface PdfOptions {
  paper: 'A4' | 'letter'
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
const MARGINS = { narrow: '12mm', normal: '20mm', wide: '28mm' }
const SIZES = { small: '10pt', medium: '11.5pt', large: '13pt' }

function load(): PdfOptions {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}

function print(o: PdfOptions, title: string) {
  const root = document.documentElement
  const was = { theme: root.dataset.theme, title: document.title, size: root.style.getPropertyValue('--body-size') }
  const page = document.createElement('style')
  // Any margin box turns off the browser's own header and footer (address, date, title).
  const box = o.numbers ? '@bottom-center { content: counter(page) " / " counter(pages); font: 9pt sans-serif; color: #777; }' : '@bottom-center { content: ""; }'
  page.textContent = `@page { size: ${o.paper} ${o.orientation}; margin: ${MARGINS[o.margins]}; ${box} }`
  document.head.appendChild(page)
  // Paper is white: print the light theme whatever is showing.
  root.dataset.theme = 'light'
  root.style.setProperty('--body-size', SIZES[o.size])
  root.classList.add('printing', ...(o.title ? [] : ['pdf-no-title']), ...(o.details ? [] : ['pdf-no-details']), ...(o.expand ? ['pdf-expand'] : []))
  // Browsers name the PDF after the page title.
  document.title = title
  const restore = () => {
    window.removeEventListener('afterprint', restore)
    page.remove()
    root.classList.remove('printing', 'pdf-no-title', 'pdf-no-details', 'pdf-expand')
    if (was.theme) root.dataset.theme = was.theme
    root.style.setProperty('--body-size', was.size)
    document.title = was.title
  }
  window.addEventListener('afterprint', restore)
  // Let the theme and sizes settle before the print snapshot.
  requestAnimationFrame(() => requestAnimationFrame(() => window.print()))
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
  const go = () => {
    localStorage.setItem(KEY, JSON.stringify(o))
    onClose()
    print(o, note.title || 'Untitled')
  }
  return (
    <Modal label="Export as PDF" onClose={onClose} className="dialog pdf-dialog">
      <h3>Export as PDF</h3>
      <p>Choose Save as PDF as the printer in the next window. If you still see the web address or date, turn off Headers and footers there.</p>
      <Row name="Paper">
        <Choice value={o.paper} options={[['A4', 'A4'], ['letter', 'Letter']]} onChange={(paper) => set({ paper })} />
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
        <button type="button" className="btn btn-primary" autoFocus onClick={go}>
          Export
        </button>
      </div>
    </Modal>
  )
}
