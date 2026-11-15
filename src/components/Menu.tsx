import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type MenuEntry =
  | { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean }
  | 'sep'
  | null
  | false

/** A small popover menu, opened from an icon button. */
export function MenuButton({
  label,
  icon,
  items,
  className = 'icon-btn',
  onOpenChange,
}: {
  label: string
  icon: ReactNode
  items: MenuEntry[]
  className?: string
  onOpenChange?: (open: boolean) => void
}) {
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })

  const change = (v: boolean) => {
    setOpen(v)
    onOpenChange?.(v)
  }

  useLayoutEffect(() => {
    if (!open || !btn.current || !menu.current) return
    const r = btn.current.getBoundingClientRect()
    const m = menu.current.getBoundingClientRect()
    let left = r.right - m.width
    if (left < 8) left = Math.min(r.left, window.innerWidth - m.width - 8)
    let top = r.bottom + 4
    if (top + m.height > window.innerHeight - 8) top = Math.max(8, r.top - m.height - 4)
    setPos({ top, left })
    menu.current.querySelector<HTMLButtonElement>('.menu-item')?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) change(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        change(false)
        btn.current?.focus()
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const all = [...(menu.current?.querySelectorAll<HTMLButtonElement>('.menu-item') ?? [])]
        const i = all.indexOf(document.activeElement as HTMLButtonElement)
        const next = all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]
        next?.focus()
      }
    }
    const onScroll = () => change(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onScroll)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={className}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation()
          change(!open)
        }}
      >
        {icon}
      </button>
      {open &&
        createPortal(
          <div ref={menu} className="menu" role="menu" style={{ top: pos.top, left: pos.left }}>
            {items.map((it, i) =>
              !it ? null : it === 'sep' ? (
                <div key={i} className="menu-sep" />
              ) : (
                <button
                  key={i}
                  type="button"
                  role="menuitem"
                  className={'menu-item' + (it.danger ? ' danger' : '')}
                  onClick={(e) => {
                    e.stopPropagation()
                    change(false)
                    it.onSelect()
                  }}
                >
                  {it.icon}
                  {it.label}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  )
}
