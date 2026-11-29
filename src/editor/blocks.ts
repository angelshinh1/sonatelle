import type { Editor } from '@tiptap/react'
import { NodeSelection, TextSelection, type EditorState } from '@tiptap/pm/state'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'

/**
 * A "block" is what the handle grabs: a list item when inside a list (so one
 * checklist item moves on its own), otherwise the top-level block, or the
 * nearest block inside a callout, quote or collapsible section.
 */
export interface Block {
  pos: number
  node: PMNode
}

const ITEMS = new Set(['listItem', 'taskItem'])
const CONTAINERS = new Set(['callout', 'blockquote', 'detailsContent'])

export function blockAt(state: EditorState, pos: number): Block | null {
  const doc = state.doc
  if (pos < 0 || pos > doc.content.size) return null
  const $pos = doc.resolve(pos)
  if ($pos.depth === 0) {
    const node = doc.nodeAt(pos)
    return node ? { pos, node } : null
  }
  for (let d = $pos.depth; d > 0; d--) if (ITEMS.has($pos.node(d).type.name)) return { pos: $pos.before(d), node: $pos.node(d) }
  // Inside a callout, quote or collapsible: the child block, not the whole container.
  for (let d = 1; d < $pos.depth; d++) {
    if (CONTAINERS.has($pos.node(d).type.name)) return { pos: $pos.before(d + 1), node: $pos.node(d + 1) }
  }
  return { pos: $pos.before(1), node: $pos.node(1) }
}

export const currentBlock = (editor: Editor) => {
  const sel = editor.state.selection
  if (sel instanceof NodeSelection) return blockAt(editor.state, sel.from) ?? { pos: sel.from, node: sel.node }
  return blockAt(editor.state, sel.from)
}

/** Moves the block one step up or down among its siblings, keeping the caret in it. */
export function moveBlock(editor: Editor, dir: -1 | 1, block = currentBlock(editor)): boolean {
  if (!block) return false
  const { state } = editor
  const $b = state.doc.resolve(block.pos)
  const index = $b.index()
  const parent = $b.parent
  const sibling = dir < 0 ? (index > 0 ? parent.child(index - 1) : null) : index < parent.childCount - 1 ? parent.child(index + 1) : null
  if (!sibling) return false
  const size = block.node.nodeSize
  const offset = Math.max(0, Math.min(state.selection.from - block.pos, size - 1))
  const tr = state.tr.delete(block.pos, block.pos + size)
  const at = dir < 0 ? block.pos - sibling.nodeSize : block.pos + sibling.nodeSize
  tr.insert(at, block.node)
  const sel = block.node.isTextblock || block.node.childCount ? TextSelection.near(tr.doc.resolve(at + offset)) : NodeSelection.create(tr.doc, at)
  editor.view.dispatch(tr.setSelection(sel).scrollIntoView())
  editor.view.focus()
  return true
}

export function duplicateBlock(editor: Editor, block = currentBlock(editor)): boolean {
  if (!block) return false
  const at = block.pos + block.node.nodeSize
  const tr = editor.state.tr.insert(at, block.node.copy(block.node.content))
  editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1))).scrollIntoView())
  editor.view.focus()
  return true
}

export function deleteBlock(editor: Editor, block = currentBlock(editor)): boolean {
  if (!block) return false
  editor.chain().focus().deleteRange({ from: block.pos, to: block.pos + block.node.nodeSize }).run()
  return true
}

/** Puts the caret inside a block so "turn into" commands act on it. */
export function focusBlock(editor: Editor, block: Block) {
  const inside = block.node.isAtom ? NodeSelection.create(editor.state.doc, block.pos) : TextSelection.near(editor.state.doc.resolve(block.pos + 1))
  editor.view.dispatch(editor.state.tr.setSelection(inside))
  editor.view.focus()
}

/**
 * Moves a block to a boundary position (for touch dragging). A list item
 * dropped outside a list gets a list of its own. Refuses any move that would
 * lose content.
 */
export function moveBlockTo(editor: Editor, block: Block, target: number): boolean {
  const { state } = editor
  const end = block.pos + block.node.nodeSize
  if (target >= block.pos && target <= end) return false
  const tr = state.tr.delete(block.pos, end)
  const at = tr.mapping.map(target)
  try {
    tr.replaceRange(at, at, new Slice(Fragment.from(block.node), 0, 0))
  } catch {
    return false
  }
  if (weight(tr.doc) !== weight(state.doc)) return false
  editor.view.dispatch(tr.scrollIntoView())
  return true
}

/** Text plus atoms (images, maths, dividers): equal before and after a move means nothing was dropped. */
function weight(doc: PMNode) {
  let n = 0
  doc.descendants((node) => {
    n += node.isText ? node.text!.length : node.isAtom ? 1 : 0
  })
  return n
}
