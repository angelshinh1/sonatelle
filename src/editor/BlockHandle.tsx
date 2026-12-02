import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { MenuList, type MenuEntry } from '../components/Menu'
import { blockAt, deleteBlock, duplicateBlock, focusBlock, moveBlock, moveBlockTo, type Block } from './blocks'
import { ALT, COMMANDS, MOD, SHIFT } from './commands'
import * as I from '../components/Icons'

/*
 * Notion-style block handle. Hovering a block shows a "+" (insert below) and
 * a grip. Dragging the grip moves the block using ProseMirror's own drag and
 * drop, so the drop cursor shows where it will land and undo works. Clicking
 * the grip opens the block menu. Alt+Shift+Up/Down, Ctrl+D and Ctrl+/ do the
 * same from the keyboard.
 *
 * On touch screens (and narrow windows) there is no hover, so the grip follows
 * the caret and sits at the right edge of the block. Tap it for the menu, or
 * press and drag it to move the block; a line shows where it will land.
 */

const isTouch = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: none), (max-width: 640px)').matches

interface Spot {
  block: Block
  top: number
  left: number
}

export function BlockHandle({ editor, wrap }: { editor: Editor; wrap: React.RefObject<HTMLDivElement | null> }) {
  const [spot, setSpot] = useState<Spot | null>(null)
  const [menu, setMenu] = useState<{ anchor: DOMRect; block: Block } | null>(null)
  const grip = useRef<HTMLButtonElement>(null)
  const spotRef = useRef(spot)
  spotRef.current = spot
  const [touch] = useState(isTouch)
  const [line, setLine] = useState<{ top: number; left: number; width: number } | null>(null)
  const dragged = useRef(false) // a touch drag just ended: its click must not open the menu
  const drag = useRef<{ x: number; y: number; moving: boolean; target: number | null; lastY: number; timer?: number } | null>(null)

  const place = useCallback(
    (block: Block) => {
      const el = editor.view.nodeDOM(block.pos) as HTMLElement | null
      const box = wrap.current?.getBoundingClientRect()
      if (!el || !box || !(el instanceof HTMLElement)) return setSpot(null)
      const r = el.getBoundingClientRect()
      // Line up with the first line of text, whatever its size.
      const cs = getComputedStyle(el.matches('ul, ol, li') ? (el.querySelector('p') ?? el) : el)
      const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5 || 24
      const pad = parseFloat(cs.paddingTop) || 0
      const atom = block.node.isAtom || block.node.type.name === 'table'
      setSpot({ block, top: r.top - box.top + (atom ? 4 : pad + Math.min(line, r.height) / 2 - 12), left: (touch ? r.right : r.left) - box.left })
    },
    [editor, wrap, touch],
  )

  // Touch: the grip follows the block the caret is in.
  useEffect(() => {
    if (!touch) return
    const follow = () => {
      if (drag.current?.moving || !editor.isFocused) return
      const block = blockAt(editor.state, editor.state.selection.from)
      if (block) place(block)
    }
    const hide = () => window.setTimeout(() => !editor.isFocused && !drag.current && setSpot(null), 150)
    editor.on('selectionUpdate', follow)
    editor.on('update', follow)
    editor.on('focus', follow)
    editor.on('blur', hide)
    return () => {
      editor.off('selectionUpdate', follow)
      editor.off('update', follow)
      editor.off('focus', follow)
      editor.off('blur', hide)
    }
  }, [editor, touch, place])

  useEffect(() => {
    const el = wrap.current
    if (!el || touch) return
    const onMove = (e: MouseEvent) => {
      if (menu) return
      // No mousemove fires during a drag, so one now means it ended. (Its dragend is often lost: the drop
      // re-renders the document and the grip it was sent to is gone.)
      el.classList.remove('dragging')
      if ((e.target as HTMLElement).closest('.block-handle')) return
      // On the way left to a nested item's handle the pointer crosses its parent's indent, and a hand drifts
      // a little up or down: anywhere left of the block, on its rows give or take a few pixels, keeps the handle.
      const cur = spotRef.current && editor.view.nodeDOM(spotRef.current.block.pos)
      if (cur instanceof HTMLElement) {
        const r = cur.getBoundingClientRect()
        if (e.clientX < r.left && e.clientY >= r.top - 10 && e.clientY <= r.bottom + 10) return
      }
      // Over a list item's bullet or checkbox (not text), the editor's own hit test answers with the parent item.
      const li = (e.target as HTMLElement).closest('li')
      const content = li && editor.view.dom.contains(li) ? (li.querySelector(':scope > div') ?? li) : null
      const dom = editor.view.dom.getBoundingClientRect()
      const hit = content ? null : editor.view.posAtCoords({ left: Math.max(dom.left + 4, Math.min(e.clientX, dom.right - 4)), top: e.clientY })
      if (!content && !hit) return
      const block = blockAt(editor.state, content ? editor.view.posAtDOM(content, 0) : hit!.inside >= 0 ? hit!.inside : hit!.pos)
      if (!block) return
      if (spotRef.current?.block.pos === block.pos && spotRef.current.block.node === block.node) return
      place(block)
    }
    const onLeave = () => !menu && setSpot(null)
    const onKey = () => setSpot(null)
    el.addEventListener('mousemove', onMove)
    el.addEventListener('mouseleave', onLeave)
    const view = editor.view.dom
    view.addEventListener('keydown', onKey)
    return () => {
      el.removeEventListener('mousemove', onMove)
      el.removeEventListener('mouseleave', onLeave)
      view.removeEventListener('keydown', onKey)
    }
  }, [editor, wrap, place, menu, touch])

  // The document changed under the handle: drop it rather than point at the wrong block.
  useEffect(() => {
    if (touch) return
    const onUpdate = () => !menu && setSpot(null)
    editor.on('update', onUpdate)
    return () => {
      editor.off('update', onUpdate)
    }
  }, [editor, menu, touch])

  // Ctrl+/ opens the menu for the block the caret is in.
  useEffect(() => {
    const onMenu = () => {
      const sel = editor.state.selection
      const block = blockAt(editor.state, sel instanceof NodeSelection ? sel.from : sel.from)
      const el = block && (editor.view.nodeDOM(block.pos) as HTMLElement | null)
      if (!block || !el) return
      const r = el.getBoundingClientRect()
      setMenu({ anchor: new DOMRect(r.left, r.top, 0, Math.min(r.height, 28)), block })
    }
    // Keep the element: the editor may be gone by the time this cleans up.
    const view = editor.view.dom
    view.addEventListener('sonatelle:block-menu', onMenu)
    return () => view.removeEventListener('sonatelle:block-menu', onMenu)
  }, [editor])

  const onDragStart = (e: React.DragEvent) => {
    const s = spotRef.current
    if (!s) return
    const { view } = editor
    const sel = NodeSelection.create(view.state.doc, s.block.pos)
    view.dispatch(view.state.tr.setSelection(sel))
    const slice = sel.content()
    const el = view.nodeDOM(s.block.pos) as HTMLElement | null
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.clearData()
    e.dataTransfer.setData('text/plain', s.block.node.textContent)
    if (el) e.dataTransfer.setDragImage(el, 0, 0)
    view.dragging = { slice, move: true }
    wrap.current?.classList.add('dragging')
  }

  const onDragEnd = () => {
    wrap.current?.classList.remove('dragging')
    setSpot(null)
  }

  const openMenu = () => {
    const s = spotRef.current
    if (!s) return
    editor.view.dispatch(editor.state.tr.setSelection(s.block.node.isAtom ? NodeSelection.create(editor.state.doc, s.block.pos) : TextSelection.near(editor.state.doc.resolve(s.block.pos + 1))))
    setMenu({ anchor: grip.current!.getBoundingClientRect(), block: s.block })
  }

  /** Where a block dragged to (x, y) would land: before or after the block under the finger. */
  const dropAt = (x: number, y: number) => {
    const s = spotRef.current
    const box = wrap.current?.getBoundingClientRect()
    const dom = editor.view.dom.getBoundingClientRect()
    const hit = editor.view.posAtCoords({ left: Math.max(dom.left + 4, Math.min(x, dom.right - 4)), top: Math.max(dom.top + 1, Math.min(y, dom.bottom - 1)) })
    const over = hit && blockAt(editor.state, hit.inside >= 0 ? hit.inside : hit.pos)
    const el = over && (editor.view.nodeDOM(over.pos) as HTMLElement | null)
    if (!s || !box || !over || !(el instanceof HTMLElement)) return null
    const src = s.block
    if (over.pos >= src.pos && over.pos < src.pos + src.node.nodeSize) return null
    const r = el.getBoundingClientRect()
    const after = y > r.top + r.height / 2
    return { target: after ? over.pos + over.node.nodeSize : over.pos, line: { top: (after ? r.bottom : r.top) - box.top, left: r.left - box.left, width: r.width } }
  }

  // Touch dragging with pointer events (HTML drag and drop does not work with fingers).
  const onPointerDown = (e: React.PointerEvent) => {
    if (!touch) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, moving: false, target: null, lastY: e.clientY }
    dragged.current = false
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    d.lastY = e.clientY
    if (!d.moving && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return
    if (!d.moving) {
      d.moving = true
      wrap.current?.classList.add('dragging')
      // Scroll the page while the finger rests near the top or bottom edge.
      const scroller = editor.view.dom.closest('.pane-scroll')
      d.timer = window.setInterval(() => {
        const r = scroller?.getBoundingClientRect()
        if (!r || !drag.current) return
        if (drag.current.lastY < r.top + 70) scroller!.scrollTop -= 10
        else if (drag.current.lastY > r.bottom - 70) scroller!.scrollTop += 10
      }, 16)
    }
    const at = dropAt(e.clientX, e.clientY)
    d.target = at?.target ?? null
    setLine(at?.line ?? null)
  }
  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    window.clearInterval(d.timer)
    wrap.current?.classList.remove('dragging')
    setLine(null)
    const s = spotRef.current
    // A tap opens the menu from onClick: opened here, the tap's own click would land on a menu item.
    if (!d.moving) return
    dragged.current = true
    if (s && d.target !== null && moveBlockTo(editor, s.block, d.target)) {
      const block = blockAt(editor.state, editor.state.selection.from)
      if (block) place(block)
    }
  }

  /** "+" adds an empty line below the block and opens the block picker on it. */
  const insertBelow = () => {
    const s = spotRef.current
    if (!s) return
    const { node, pos } = s.block
    const { state } = editor
    if (node.type.name === 'paragraph' && node.content.size === 0) {
      editor.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos + 1)))
    } else {
      const at = pos + node.nodeSize
      const empty = node.type.name === 'listItem' || node.type.name === 'taskItem' ? node.type.createAndFill()! : state.schema.nodes.paragraph.create()
      const tr = state.tr.insert(at, empty)
      editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1))))
    }
    editor.view.focus()
    editor.commands.insertContent('/')
  }

  const items = (block: Block): MenuEntry[] => [
    { heading: 'Turn into' },
    ...COMMANDS.filter((c) => c.convert).map((c) => ({
      label: c.label,
      icon: c.icon,
      onSelect: () => {
        focusBlock(editor, block)
        c.run(editor)
      },
    })),
    'sep',
    { label: 'Duplicate', icon: <I.Copy />, hint: `${MOD} D`, onSelect: () => duplicateBlock(editor, block) },
    { label: 'Move up', icon: <I.ArrowUp />, hint: `${ALT} ${SHIFT} ↑`, onSelect: () => (focusBlock(editor, block), moveBlock(editor, -1)) },
    { label: 'Move down', icon: <I.ArrowDown />, hint: `${ALT} ${SHIFT} ↓`, onSelect: () => (focusBlock(editor, block), moveBlock(editor, 1)) },
    'sep',
    { label: 'Delete', icon: <I.Trash />, danger: true, hint: 'Del', onSelect: () => deleteBlock(editor, block) },
  ]

  return (
    <>
      {spot && (
        <div className={'block-handle' + (touch ? ' touch' : '')} style={{ top: spot.top, left: spot.left }} contentEditable={false}>
          {!touch && (
            <button type="button" className="bh-btn" aria-label="Add a block below" title="Add a block below" onMouseDown={(e) => e.preventDefault()} onClick={insertBelow}>
              <I.Plus size={16} />
            </button>
          )}
          <button
            ref={grip}
            type="button"
            className="bh-btn bh-grip"
            draggable={!touch}
            aria-label={touch ? 'Hold and drag to move, tap for options' : 'Drag to move, click for options'}
            title={touch ? undefined : `Drag to move. Click for options (${MOD} /)`}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onClick={() => {
              if (dragged.current) dragged.current = false
              else openMenu()
            }}
          >
            <I.Grip size={14} />
          </button>
        </div>
      )}
      {line && <div className="drop-line" style={{ top: line.top - 1.5, left: line.left, width: line.width }} />}
      {menu && (
        <MenuList
          anchor={menu.anchor}
          align="start"
          items={items(menu.block)}
          onClose={() => {
            setMenu(null)
            if (!touch) setSpot(null)
          }}
          restoreFocus={() => editor.commands.focus()}
        />
      )}
    </>
  )
}
