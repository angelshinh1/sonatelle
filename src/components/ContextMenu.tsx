import type { MouseEvent } from 'react'
import { create } from 'zustand'
import { MenuList, type MenuEntry } from './Menu'

/** Right-click menus: one at a time, at the pointer. */
const useCtx = create<{ anchor: DOMRect | null; items: MenuEntry[] }>(() => ({ anchor: null, items: [] }))

export function openContextMenu(e: MouseEvent, items: MenuEntry[]) {
  e.preventDefault()
  e.stopPropagation()
  useCtx.setState({ anchor: new DOMRect(e.clientX, e.clientY, 0, 0), items })
}

export function ContextMenuHost() {
  const { anchor, items } = useCtx()
  if (!anchor) return null
  return <MenuList anchor={anchor} items={items} align="start" onClose={() => useCtx.setState({ anchor: null })} />
}
