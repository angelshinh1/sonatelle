import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type MenuEntry =
  | { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; hint?: string; active?: boolean }
  | { heading: string }
  | 'sep'
  | null
  | false
  | undefined

/**
 * A popover list of actions next to an anchor rectangle. Arrow keys move,
 * Enter picks, Escape closes. Rendered in a portal so it is never clipped.
 */
export function MenuList({
  items,
  anchor,
  onClose,
  align = 'end',
  restoreFocus,
}: {
  items: MenuEntry[]
  anchor: DOMRect
  onClose: () => void
  align?: 'start' | 'end'
  /** Where focus goes when the menu closes with Escape. */
  restoreFocus?: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: -9999, left: -9999 })

  useLayoutEffect(() => {
    if (!menu.current) return
    const m = menu.current.getBoundingClientRect()
    let left = align === 'end' ? anchor.right - m.width : anchor.left
    left = Math.max(8, Math.min(left, window.innerWidth - m.width - 8))
    let top = anchor.bottom + 4
    if (top + m.height > window.innerHeight - 8) top = Math.max(8, anchor.top - m.height - 4)
    setPos({ top, left })
    menu.current.querySelector<HTMLButtonElement>('.menu-item')?.focus({ preventScroll: true })
  }, [anchor, align])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        restoreFocus?.()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault()
        e.stopPropagation()
        const all = [...(menu.current?.querySelectorAll<HTMLButtonElement>('.menu-item') ?? [])]
        const i = all.indexOf(document.activeElement as HTMLButtonElement)
        const next =
          e.key === 'Home' ? all[0] : e.key === 'End' ? all[all.length - 1] : all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]
        next?.focus()
      } else if (e.key === 'Tab') onClose()
    }
    // Wait a tick so the click that opened the menu does not close it.
    const t = window.setTimeout(() => document.addEventListener('mousedown', onDown), 0)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onClose)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose, restoreFocus])

  return createPortal(
    <div ref={menu} className="menu" role="menu" style={{ top: pos.top, left: pos.left }}>
      {items.map((it, i) =>
        !it ? null : it === 'sep' ? (
          <div key={i} className="menu-sep" role="separator" />
        ) : 'heading' in it ? (
          <div key={i} className="menu-heading">
            {it.heading}
          </div>
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            className={'menu-item' + (it.danger ? ' danger' : '') + (it.active ? ' active' : '')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation()
              onClose()
              it.onSelect()
            }}
          >
            {it.icon}
            <span className="menu-label">{it.label}</span>
            {it.hint && <span className="menu-hint">{it.hint}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  )
}

/** A small popover menu, opened from an icon button. */
export function MenuButton({
  label,
  icon,
  items,
  className = 'icon-btn',
  onOpenChange,
  title,
}: {
  label: string
  icon: ReactNode
  items: MenuEntry[] | (() => MenuEntry[])
  className?: string
  onOpenChange?: (open: boolean) => void
  title?: string
}) {
  const btn = useRef<HTMLButtonElement>(null)
  const [anchor, setAnchor] = useState<DOMRect | null>(null)

  const change = (r: DOMRect | null) => {
    setAnchor(r)
    onOpenChange?.(!!r)
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={className}
        aria-label={label}
        title={title ?? label}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onMouseDown={(e) => anchor && e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          change(anchor ? null : btn.current!.getBoundingClientRect())
        }}
      >
        {icon}
      </button>
      {anchor && (
        <MenuList items={typeof items === 'function' ? items() : items} anchor={anchor} onClose={() => change(null)} restoreFocus={() => btn.current?.focus()} />
      )}
    </>
  )
}
