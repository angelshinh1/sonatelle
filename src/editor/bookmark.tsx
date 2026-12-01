import { mergeAttributes, Node, type Editor } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { api } from '../api'
import { ask, toast } from '../components/Dialogs'
import * as I from '../components/Icons'

/** A link shown as a card: title, description, site and picture. */
function BookmarkView({ node, selected, editor, getPos }: ReactNodeViewProps) {
  const { url, title, description, image } = node.attrs as { url: string; title: string | null; description: string | null; image: string | null }
  let host = url
  try {
    host = new URL(url).hostname.replace(/^www\./, '')
  } catch {
    /* keep the raw text */
  }
  const edit = async () => {
    const next = await ask.prompt({ title: 'Edit bookmark', body: 'Link', initial: url, confirm: 'Next' })
    if (!next) return editor.commands.focus()
    const href = /^https?:\/\//i.test(next) ? next : 'https://' + next
    const attrs = href === url ? { ...node.attrs } : { ...(await unfurl(href)), url: href }
    const name = await ask.prompt({ title: 'Edit bookmark', body: 'Title', initial: attrs.title || host, confirm: 'Save' })
    if (name !== null) attrs.title = name
    const pos = getPos()
    if (editor.isDestroyed || typeof pos !== 'number' || editor.state.doc.nodeAt(pos)?.type.name !== 'bookmark') return
    editor.chain().focus().setMeta('sonatelle:user', true).command(({ tr }) => (tr.setNodeMarkup(pos, undefined, attrs), true)).run()
  }
  return (
    <NodeViewWrapper className={'bookmark' + (selected ? ' is-selected' : '')} data-drag-handle="">
      <a href={url} target="_blank" rel="noopener noreferrer" contentEditable={false} draggable={false} onClick={(e) => !(e.metaKey || e.ctrlKey) && e.preventDefault()} onDoubleClick={() => window.open(url, '_blank', 'noopener')} title={`${url}\nDouble-click or Ctrl-click to open`}>
        <span className="bm-text">
          <span className="bm-title">{title || host}</span>
          {description && <span className="bm-desc">{description}</span>}
          <span className="bm-host">
            <I.Link size={12} /> {host}
          </span>
        </span>
        {image && <img className="bm-img" src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => ((e.target as HTMLElement).style.display = 'none')} />}
      </a>
      {editor.isEditable && (
        <button type="button" className="bm-edit" contentEditable={false} aria-label="Edit bookmark" title="Edit bookmark" onClick={edit}>
          <I.Edit size={14} />
        </button>
      )}
    </NodeViewWrapper>
  )
}

export const Bookmark = Node.create({
  name: 'bookmark',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      url: { default: '' },
      title: { default: null },
      description: { default: null },
      image: { default: null },
    }
  },
  parseHTML: () => [{ tag: 'div[data-type="bookmark"]', getAttrs: (el) => ({ url: (el as HTMLElement).getAttribute('data-url') ?? '' }) }],
  renderHTML({ node, HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'bookmark', 'data-url': node.attrs.url }), ['a', { href: node.attrs.url }, node.attrs.title || node.attrs.url]]
  },
  addNodeView() {
    return ReactNodeViewRenderer(BookmarkView)
  },
})

export const isUrl = (s: string) => /^https?:\/\/[^\s]+$/i.test(s.trim())

/** Fetches a preview and puts a bookmark where `pos` points, replacing a paragraph that only holds the link. */
type Preview = { url: string; title: string | null; description: string | null; image: string | null }

async function unfurl(url: string): Promise<Preview> {
  try {
    return await api('GET', `/unfurl?url=${encodeURIComponent(url)}`, undefined, { timeoutMs: 8000 })
  } catch (e) {
    toast(`No preview for that link: ${(e as Error).message}`)
    return { url, title: null, description: null, image: null }
  }
}

export async function makeBookmark(editor: Editor, url: string, pos = editor.state.selection.from) {
  const preview = await unfurl(url)
  if (editor.isDestroyed) return
  const $pos = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size))
  const para = $pos.parent.isTextblock && $pos.depth > 0 ? { from: $pos.before(), to: $pos.after(), text: $pos.parent.textContent.trim() } : null
  const node = { type: 'bookmark', attrs: { ...preview, url } }
  const c = editor.chain().focus().setMeta('sonatelle:user', true)
  if (para && (para.text === url || para.text === '')) c.insertContentAt({ from: para.from, to: para.to }, node).run()
  else c.insertContentAt(para ? para.to : pos, node).run()
}

export async function askBookmark(editor: Editor) {
  const url = await ask.prompt({ title: 'Add a bookmark', placeholder: 'https://', confirm: 'Add' })
  if (!url) return editor.commands.focus()
  await makeBookmark(editor, /^https?:\/\//i.test(url) ? url : 'https://' + url)
}
