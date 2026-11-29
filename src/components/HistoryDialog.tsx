import { useEffect, useState } from 'react'
import type { JSONContent } from '@tiptap/react'
import type { NoteMeta, Revision } from '../../shared/types.ts'
import { api } from '../api'
import { refresh } from '../sync'
import { fullDate, plural, relativeTime } from '../lib/text'
import { Modal, toast } from './Dialogs'
import { Body } from './Editor'
import * as I from './Icons'

const REASONS: Record<string, string> = {
  edit: 'While writing',
  agent: 'Before an agent edit',
  conflict: 'Edited in two places',
  restore: 'Before a restore',
  upgrade: 'Before quotes became callouts',
}

/** Earlier versions of a note, with a preview and one-click restore. */
export function HistoryDialog({ note, onClose, onRestored }: { note: NoteMeta; onClose: () => void; onRestored: () => void }) {
  const [list, setList] = useState<Revision[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [preview, setPreview] = useState<{ id: number; title: string; content: JSONContent | null } | null>(null)

  useEffect(() => {
    api<Revision[]>('GET', `/notes/${note.id}/revisions`)
      .then((r) => {
        setList(r)
        if (r.length) setSel(r[0].id)
      })
      .catch((e) => setError(e.message))
  }, [note.id])

  useEffect(() => {
    if (sel == null) return
    api<{ id: number; title: string; content: JSONContent | null }>('GET', `/revisions/${sel}`).then(setPreview, () => setPreview(null))
  }, [sel])

  const restore = async () => {
    if (sel == null) return
    try {
      await api('POST', `/notes/${note.id}/revisions/${sel}/restore`)
      await refresh()
      toast('Earlier version restored. The one it replaced is in History too.')
      onRestored()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <Modal label="History" onClose={onClose} className="dialog history">
      <div className="dialog-head">
        <h3>History</h3>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <I.Close size={17} />
        </button>
      </div>
      {error && <p>{error}</p>}
      {list && list.length === 0 && <p>No earlier versions yet. They appear as the note changes over time, and before any agent edits it.</p>}
      {list && list.length > 0 && (
        <div className="history-grid">
          <div className="history-list" role="listbox" aria-label="Versions">
            {list.map((r) => (
              <button key={r.id} role="option" aria-selected={sel === r.id} className={'history-item' + (sel === r.id ? ' sel' : '')} onClick={() => setSel(r.id)}>
                <span className="h-when" title={fullDate(r.createdAt)}>
                  {relativeTime(r.createdAt)}
                </span>
                <span className="h-why">
                  {REASONS[r.source] ?? 'Saved'} · {plural(r.words, 'word')}
                </span>
              </button>
            ))}
          </div>
          <div className="history-preview">
            {preview && preview.id === sel ? (
              <>
                <div className="h-title">{preview.title || 'Untitled'}</div>
                <Body key={preview.id} initial={preview.content} editable={false} className="prose size-s" />
              </>
            ) : (
              <p className="h-loading">Loading</p>
            )}
          </div>
        </div>
      )}
      <div className="dialog-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Close
        </button>
        <button className="btn btn-primary" disabled={sel == null} onClick={restore}>
          <I.Restore size={15} /> Restore this version
        </button>
      </div>
    </Modal>
  )
}
