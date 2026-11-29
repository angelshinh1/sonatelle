import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { uploadImage } from '../api'
import { toast } from '../components/Dialogs'

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']
const MAX = 10 * 1024 * 1024

/*
 * While an image uploads, a dimmed preview sits where it will land. It is a
 * decoration, not part of the document, so a half-finished upload can never
 * be saved into the note. When the upload finishes the real image replaces
 * it, wherever the surrounding text has moved to by then.
 */

type Action = { add: { id: object; pos: number; preview: string } } | { remove: { id: object } }
const key = new PluginKey<DecorationSet>('uploads')

function placeholder(preview: string) {
  const el = document.createElement('div')
  el.className = 'upload-placeholder'
  el.setAttribute('aria-label', 'Uploading image')
  const img = document.createElement('img')
  img.src = preview
  img.alt = ''
  const label = document.createElement('span')
  label.textContent = 'Uploading'
  el.append(img, label)
  return el
}

function find(state: EditorState, id: object): number | null {
  const found = key.getState(state)?.find(undefined, undefined, (spec) => spec.id === id)
  return found?.length ? found[0].from : null
}

export const Uploads = Extension.create({
  name: 'uploads',
  addStorage: () => ({ pick: () => {} }),
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            set = set.map(tr.mapping, tr.doc)
            const a = tr.getMeta(key) as Action | undefined
            if (a && 'add' in a) set = set.add(tr.doc, [Decoration.widget(a.add.pos, placeholder(a.add.preview), { id: a.add.id, side: -1 })])
            if (a && 'remove' in a) set = set.remove(set.find(undefined, undefined, (spec) => spec.id === a.remove.id))
            return set
          },
        },
        props: {
          decorations(state) {
            return key.getState(state)
          },
        },
      }),
    ]
  },
})

/** Images are blocks: one aimed into the middle of a paragraph goes after it (or before, at its very start) rather than splitting it. */
function blockBoundary(editor: Editor, pos: number) {
  const $pos = editor.state.doc.resolve(Math.max(0, Math.min(pos, editor.state.doc.content.size)))
  if (!$pos.parent.isTextblock) return $pos.pos
  return $pos.parentOffset === 0 ? $pos.before() : $pos.after()
}

/** Uploads image files and places each one at `pos` (or the caret). Returns false if there were none. */
export function insertImages(editor: Editor, files: File[], pos?: number): boolean {
  const images = files.filter((f) => f.type.startsWith('image/'))
  if (!images.length) return false
  for (const f of images) {
    if (!IMAGE_TYPES.includes(f.type)) {
      toast(`${f.name} is not a PNG, JPEG, GIF, WebP or AVIF image`)
      continue
    }
    if (f.size > MAX) {
      toast(`${f.name} is over 10 MB`)
      continue
    }
    const id = {}
    const preview = URL.createObjectURL(f)
    const at = blockBoundary(editor, pos ?? editor.state.selection.from)
    editor.view.dispatch(editor.state.tr.setMeta(key, { add: { id, pos: at, preview } }))
    uploadImage(f)
      .then(
        (src) => {
          if (editor.isDestroyed) return toast('An image finished uploading after the note closed. Add it again to place it.')
          const where = find(editor.state, id)
          editor.view.dispatch(editor.state.tr.setMeta(key, { remove: { id } }))
          if (where === null) return
          editor
            .chain()
            .setMeta('sonatelle:user', true)
            .insertContentAt(where, { type: 'image', attrs: { src, alt: f.name.replace(/\.[^.]+$/, '') } })
            .run()
        },
        (e) => {
          if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(key, { remove: { id } }))
          toast(`Could not add ${f.name}: ${(e as Error).message}`)
        },
      )
      .finally(() => URL.revokeObjectURL(preview))
  }
  return true
}
