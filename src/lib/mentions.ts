import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node } from '@tiptap/pm/model'

// "@name" at the start of a word, not inside an email address.
const MENTION = /(^|[^\w@])(@[\p{L}\p{N}_][\p{L}\p{N}_.-]*[\p{L}\p{N}_])|(^|[^\w@])(@[\p{L}\p{N}_])/gu

function find(doc: Node) {
  const decos: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text || node.marks.some((m) => m.type.name === 'code')) return
    for (const m of node.text.matchAll(MENTION)) {
      const lead = m[1] ?? m[3] ?? ''
      const tag = m[2] ?? m[4]
      const from = pos + m.index! + lead.length
      decos.push(Decoration.inline(from, from + tag.length, { class: 'mention' }))
    }
  })
  return DecorationSet.create(doc, decos)
}

/** Colours "@someone" in the text as you type. Display only: the saved text is unchanged. */
export const Mentions = Extension.create({
  name: 'mentions',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('mentions'),
        state: {
          init: (_, { doc }) => find(doc),
          apply: (tr, old) => (tr.docChanged ? find(tr.doc) : old),
        },
        props: {
          decorations(state) {
            return this.getState(state)
          },
        },
      }),
    ]
  },
})
