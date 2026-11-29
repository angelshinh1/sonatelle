import { useMemo, useRef, useState, type CSSProperties } from 'react'
import type { NoteMeta } from '../../shared/types.ts'
import { TAG_PALETTE, useLibrary } from '../data'
import { useStore } from '../store'
import * as act from '../actions'
import { MenuList } from './Menu'
import * as I from './Icons'

const NAMES = ['Brown', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Red', 'Gray']

export const chipStyle = (color: string) => ({ '--tag': color }) as CSSProperties

/** A tag as a small coloured chip. */
export function TagChip({ name, onClick, small }: { name: string; onClick?: (e: React.MouseEvent<HTMLElement>) => void; small?: boolean }) {
  const lib = useLibrary()
  const color = lib.tags.get(name.toLowerCase())?.color ?? TAG_PALETTE[8]
  const cls = 'tag-chip' + (small ? ' small' : '')
  return onClick ? (
    <button type="button" className={cls} style={chipStyle(color)} onClick={onClick}>
      {name}
    </button>
  ) : (
    <span className={cls} style={chipStyle(color)}>
      {name}
    </span>
  )
}

/** The tags on a note: click one for options, or add more with autocomplete. */
export function TagEditor({ note, readOnly, autoFocus }: { note: NoteMeta; readOnly?: boolean; autoFocus?: boolean }) {
  const lib = useLibrary()
  const openTag = useStore((s) => s.openTag)
  const [adding, setAdding] = useState(!!autoFocus)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [menu, setMenu] = useState<{ tag: string; anchor: DOMRect } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const tags = note.tags ?? []

  const options = useMemo(() => {
    const have = new Set(tags.map((t) => t.toLowerCase()))
    const ql = q.trim().replace(/^#/, '').toLowerCase()
    const known = [...lib.tags.values()].filter((t) => !have.has(t.name.toLowerCase()) && t.name.toLowerCase().includes(ql)).slice(0, 6)
    const exact = ql && (have.has(ql) || lib.tags.has(ql))
    return [...known.map((t) => ({ name: t.name, isNew: false })), ...(ql && !exact ? [{ name: q.trim().replace(/^#/, ''), isNew: true }] : [])]
  }, [q, lib.tags, tags])

  const add = (name: string) => {
    act.setTags(note, [...tags, name])
    setQ('')
    setSel(0)
  }

  if (readOnly && !tags.length) return null
  return (
    <div className="tag-row">
      {tags.map((t) => (
        <TagChip key={t} name={t} onClick={readOnly ? () => openTag(t) : (e) => setMenu({ tag: t, anchor: e.currentTarget.getBoundingClientRect() })} />
      ))}
      {!readOnly &&
        (adding ? (
          <div className="tag-add">
            <input
              ref={input}
              autoFocus
              value={q}
              placeholder="Add a tag"
              aria-label="Add a tag"
              aria-autocomplete="list"
              onChange={(e) => {
                setQ(e.target.value)
                setSel(0)
              }}
              onBlur={() => window.setTimeout(() => (setAdding(false), setQ('')), 120)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % Math.max(1, options.length))
                } else if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault()
                  const pick = options[sel]?.name ?? q.trim()
                  if (pick) add(pick)
                } else if (e.key === 'Backspace' && !q && tags.length) {
                  act.setTags(note, tags.slice(0, -1))
                } else if (e.key === 'Escape') {
                  setAdding(false)
                  setQ('')
                }
              }}
            />
            {options.length > 0 && (
              <div className="tag-options" role="listbox">
                {options.map((o, i) => (
                  <button
                    key={o.name + o.isNew}
                    type="button"
                    role="option"
                    aria-selected={i === sel}
                    className={'tag-option' + (i === sel ? ' sel' : '')}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => add(o.name)}
                  >
                    {o.isNew ? (
                      <>
                        <I.Plus size={13} /> Create <TagChip name={o.name} small />
                      </>
                    ) : (
                      <TagChip name={o.name} small />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button type="button" className="tag-add-btn" onClick={() => setAdding(true)}>
            <I.Tag size={13} /> {tags.length ? 'Add' : 'Add tag'}
          </button>
        ))}
      {menu && (
        <MenuList
          anchor={menu.anchor}
          align="start"
          onClose={() => setMenu(null)}
          items={[
            { label: `Notes tagged ${menu.tag}`, icon: <I.Hash />, onSelect: () => openTag(menu.tag) },
            { label: 'Remove from this note', icon: <I.Close />, onSelect: () => act.setTags(note, tags.filter((t) => t !== menu.tag)) },
            'sep',
            { heading: 'Colour' },
            ...TAG_PALETTE.map((c, i) => ({
              label: NAMES[i],
              icon: <span className="menu-swatch" style={{ background: c }} />,
              active: lib.tags.get(menu.tag.toLowerCase())?.color === c,
              onSelect: () => act.setTagColor(menu.tag, c),
            })),
          ]}
        />
      )}
    </div>
  )
}
