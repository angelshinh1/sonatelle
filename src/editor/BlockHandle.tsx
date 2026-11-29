import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { MenuList, type MenuEntry } from '../components/Menu'
import { blockAt, deleteBlock, duplicateBlock, focusBlock, moveBlock, type Block } from './blocks'
import { ALT, COMMANDS, MOD, SHIFT } from './commands'
import * as I from '../components/Icons'

/*
 * Notion-style block handle. Hovering a block shows a "+" (insert below) and
 * a grip. Dragging the grip moves the block using ProseMirror's own drag and
 * drop, so the drop cursor shows where it will land and undo works. Clicking
 * the grip opens the block menu. Alt+Shift+Up/Down, Ctrl+D and Ctrl+/ do the
 * same from the keyboard.
 */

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
      setSpot({ block, top: r.top - box.top + (atom ? 4 : pad + Math.min(line, r.height) / 2 - 12), left: r.left - box.left })
    },
    [editor, wrap],
  )

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const onMove = (e: MouseEvent) => {
      if (menu || el.classList.contains('dragging')) return
      if ((e.target as HTMLElement).closest('.block-handle')) return
      const dom = editor.view.dom.getBoundingClientRect()
      const hit = editor.view.posAtCoords({ left: Math.max(dom.left + 4, Math.min(e.clientX, dom.right - 4)), top: e.clientY })
      if (!hit) return
      const block = blockAt(editor.state, hit.inside >= 0 ? hit.inside : hit.pos)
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
  }, [editor, wrap, place, menu])

  // The document changed under the handle: drop it rather than point at the wrong block.
  useEffect(() => {
    const onUpdate = () => !menu && setSpot(null)
    editor.on('update', onUpdate)
    return () => {
      editor.off('update', onUpdate)
    }
  }, [editor, menu])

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
        <div className="block-handle" style={{ top: spot.top, left: spot.left }} contentEditable={false}>
          <button type="button" className="bh-btn" aria-label="Add a block below" title="Add a block below" onMouseDown={(e) => e.preventDefault()} onClick={insertBelow}>
            <I.Plus size={16} />
          </button>
          <button
            ref={grip}
            type="button"
            className="bh-btn bh-grip"
            draggable
            aria-label="Drag to move, click for options"
            title={`Drag to move. Click for options (${MOD} /)`}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => {
              const s = spotRef.current
              if (!s) return
              editor.view.dispatch(editor.state.tr.setSelection(s.block.node.isAtom ? NodeSelection.create(editor.state.doc, s.block.pos) : TextSelection.near(editor.state.doc.resolve(s.block.pos + 1))))
              setMenu({ anchor: grip.current!.getBoundingClientRect(), block: s.block })
            }}
          >
            <I.Grip size={14} />
          </button>
        </div>
      )}
      {menu && (
        <MenuList
          anchor={menu.anchor}
          align="start"
          items={items(menu.block)}
          onClose={() => {
            setMenu(null)
            setSpot(null)
          }}
          restoreFocus={() => editor.commands.focus()}
        />
      )}
    </>
  )
}
