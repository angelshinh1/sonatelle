import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/source-serif-4/opsz.css'
import '@fontsource-variable/source-serif-4/opsz-italic.css'
import '@fontsource-variable/newsreader/opsz.css'
import '@fontsource-variable/newsreader/opsz-italic.css'
import '@fontsource-variable/jetbrains-mono'
import 'katex/dist/katex.min.css'
import './styles/tokens.css'
import './styles/app.css'
import './styles/prose.css'
import type { JSONContent } from '@tiptap/react'
import type { Note } from '../shared/types.ts'
import { Body } from './components/Editor'
import { fullDate } from './lib/text'

/* One note, read only, for the server to print as a PDF (see server/pdf.ts). */

type Opts = { size: 'small' | 'medium' | 'large'; title: boolean; details: boolean; expand: boolean; font: string; preset: string }
const { note, opts } = (window as unknown as { __print: { note: Note; opts: Opts } }).__print

const FONTS: Record<string, string> = { serif: 'var(--font-serif)', sans: 'var(--font-ui)', book: 'var(--font-display)', mono: 'var(--font-mono)' }
const SIZES = { small: '10pt', medium: '11.5pt', large: '13pt' }
const root = document.documentElement
root.dataset.preset = opts.preset
root.style.setProperty('--body-size', SIZES[opts.size])
root.style.setProperty('--font-body', FONTS[opts.font] ?? FONTS.serif)
if (opts.expand) root.classList.add('pdf-expand')
document.title = note.title || 'Untitled'

/** Ready once fonts, images and maths have settled. */
async function ready() {
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => ((img.onload = r), (img.onerror = r))))))
  await new Promise((r) => setTimeout(r, 150))
  Object.assign(window, { __ready: true })
}

createRoot(document.getElementById('root')!).render(
  <article className="sheet print-sheet">
    {opts.title && <h1 className="print-title">{note.title || 'Untitled'}</h1>}
    {opts.details && (
      <div className="doc-meta">
        {[`Edited ${fullDate(note.updatedAt)}`, ...(note.tags.length ? [note.tags.map((t) => '#' + t).join('  ')] : [])].join('  ·  ')}
      </div>
    )}
    <Body initial={note.content as JSONContent | null} editable={false} className="prose" onReady={() => void ready()} />
  </article>,
)
