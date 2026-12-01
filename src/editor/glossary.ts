import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { useSync } from '../sync'

/*
 * Glossary terms are underlined wherever they appear in a note, and show their
 * definition on hover (or tap). Only a decoration: nothing is stored in the note.
 */

const key = new PluginKey<DecorationSet>('glossary')

function matcher(glossary: Record<string, string>) {
  const terms = Object.keys(glossary).sort((a, b) => b.length - a.length)
  if (!terms.length) return null
  const esc = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'))
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${esc.join('|')})(?![\\p{L}\\p{N}])`, 'giu')
  const lower = new Map(terms.map((t) => [t.toLowerCase().replace(/\s+/g, ' '), glossary[t]]))
  return { re, define: (s: string) => lower.get(s.toLowerCase().replace(/\s+/g, ' ')) }
}

function decorate(doc: PMNode): DecorationSet {
  const m = matcher(useSync.getState().glossary)
  if (!m) return DecorationSet.empty
  const out: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'codeBlock') return false
    if (!node.isText || node.marks.some((k) => k.type.name === 'code')) return
    for (const hit of node.text!.matchAll(m.re)) {
      const def = m.define(hit[0])
      if (def) out.push(Decoration.inline(pos + hit.index, pos + hit.index + hit[0].length, { class: 'gloss', 'data-def': def }))
    }
  })
  return DecorationSet.create(doc, out)
}

/** One tooltip for the page, fixed so the pane's edges never clip it. */
function tooltip() {
  const tip = document.createElement('div')
  tip.className = 'gloss-tip'
  tip.setAttribute('role', 'tooltip')
  const show = (e: Event) => {
    const el = (e.target as HTMLElement).closest?.('.gloss') as HTMLElement | null
    if (!el) return
    tip.textContent = el.dataset.def ?? ''
    document.body.appendChild(tip)
    const r = el.getBoundingClientRect()
    const w = tip.offsetWidth
    tip.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`
    tip.style.top = `${r.bottom + 6}px`
  }
  const hide = (e: Event) => (e.target as HTMLElement).closest?.('.gloss') && tip.remove()
  return { show, hide, remove: () => tip.remove() }
}

export const Glossary = Extension.create({
  name: 'glossary',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        state: {
          init: (_, { doc }) => decorate(doc),
          apply: (tr, old) => (tr.docChanged || tr.getMeta(key) ? decorate(tr.doc) : old),
        },
        props: { decorations: (state) => key.getState(state) },
        view(view) {
          const t = tooltip()
          view.dom.addEventListener('mouseover', t.show)
          view.dom.addEventListener('mouseout', t.hide)
          // Terms added or changed elsewhere redraw the underlines here.
          const off = useSync.subscribe((s, prev) => s.glossary !== prev.glossary && !view.isDestroyed && view.dispatch(view.state.tr.setMeta(key, true)))
          return {
            destroy() {
              off()
              t.remove()
              view.dom.removeEventListener('mouseover', t.show)
              view.dom.removeEventListener('mouseout', t.hide)
            },
          }
        },
      }),
    ]
  },
})
