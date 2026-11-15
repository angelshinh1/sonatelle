import { useRef } from 'react'
import { SIDEBAR, useStore } from '../store'

/**
 * The draggable line between sidebar and page. Drag it, or focus it and use
 * the arrow keys. Double-click puts it back to the default width.
 */
export function Resizer() {
  const width = useStore((s) => s.sidebarWidth)
  const setWidth = useStore((s) => s.setSidebarWidth)
  const start = useRef<{ x: number; w: number } | null>(null)

  return (
    <div
      className="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR.min}
      aria-valuemax={SIDEBAR.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, w: width }
        document.body.classList.add('resizing')
      }}
      onPointerMove={(e) => {
        if (!start.current) return
        setWidth(start.current.w + e.clientX - start.current.x)
      }}
      onPointerUp={(e) => {
        start.current = null
        e.currentTarget.releasePointerCapture(e.pointerId)
        document.body.classList.remove('resizing')
      }}
      onDoubleClick={() => setWidth(SIDEBAR.default)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 48 : 16
        if (e.key === 'ArrowLeft') setWidth(width - step)
        else if (e.key === 'ArrowRight') setWidth(width + step)
        else if (e.key === 'Home') setWidth(SIDEBAR.min)
        else if (e.key === 'End') setWidth(SIDEBAR.max)
        else return
        e.preventDefault()
      }}
    />
  )
}
