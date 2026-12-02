import { useEffect, useRef } from 'react'
import { EditorContent, useEditor, type Editor, type JSONContent } from '@tiptap/react'
import { NOTE_LINK } from '../../shared/markdown.ts'
import * as act from '../actions'
import { extensions } from '../editor/extensions'
import { IMAGE_TYPES, insertImages } from '../editor/upload'
import { FormatBubble, ImageBubble, TableBubble } from '../editor/Toolbar'
import { BlockHandle } from '../editor/BlockHandle'
import { isUrl, makeBookmark } from '../editor/bookmark'
import { toast } from './Dialogs'
import { SuggestMenu } from '../editor/suggest'

/** The rich-text editor for a note body (TipTap). */
export function Body({
  initial,
  editable,
  className,
  onChange,
  onReady,
}: {
  initial: JSONContent | null
  editable: boolean
  className: string
  onChange?: (json: JSONContent, text: string) => void
  onReady?: (editor: Editor) => void
}) {
  // Only save once the reader actually does something. Loading a note can
  // normalise its content, and that alone shouldn't count as an edit.
  const touched = useRef(false)
  const touch = () => {
    touched.current = true
    return false
  }
  const ref = useRef<Editor | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)

  const editor = useEditor(
    {
      extensions: extensions(() => ref.current),
      content: initial ?? '',
      editable,
      shouldRerenderOnTransaction: false,
      editorProps: {
        handleDOMEvents: { keydown: touch, mousedown: touch, paste: touch, drop: touch, cut: touch, focus: touch },
        attributes: { class: className, spellcheck: 'true', 'aria-label': 'Note body' },
        // Pasted or dropped image files are uploaded, then placed where they landed.
        handlePaste: (view, event) => {
          const ed = ref.current
          if (!ed) return false
          if (insertImages(ed, [...(event.clipboardData?.files ?? [])])) return true
          // A bare link pasted on an empty line can become a bookmark card, if wanted.
          const text = event.clipboardData?.getData('text/plain') ?? ''
          const $from = view.state.selection.$from
          if (isUrl(text) && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0) {
            const url = text.trim()
            const pos = $from.pos
            window.setTimeout(() => toast('Show this link as a bookmark?', { label: 'Make bookmark', run: () => void makeBookmark(ed, url, pos) }), 0)
          }
          return false
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved || !ref.current) return false
          const files = [...((event as DragEvent).dataTransfer?.files ?? [])]
          if (!files.some((f) => f.type.startsWith('image/'))) return false
          event.preventDefault()
          const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
          return insertImages(ref.current, files, pos)
        },
        // Links to other notes open them. Web links open with Ctrl/Cmd-click; a plain click places the caret.
        handleClick: (view, _pos, event) => {
          const a = (event.target as HTMLElement).closest('a')
          const href = a?.getAttribute('href') ?? ''
          if (a && href.startsWith(NOTE_LINK)) {
            act.openNoteById(href.slice(NOTE_LINK.length))
            return true
          }
          if (a && (event.metaKey || event.ctrlKey || !view.editable)) {
            window.open(a.href, '_blank', 'noopener')
            return true
          }
          return false
        },
      },
      onUpdate: ({ editor, transaction }) => {
        if (touched.current || transaction.getMeta('sonatelle:user')) {
          touched.current = true
          onChange?.(editor.getJSON(), editor.getText({ blockSeparator: '\n' }))
        }
      },
    },
    [],
  )

  useEffect(() => {
    ref.current = editor
    if (!editor) return
    ;(editor.storage as unknown as { uploads: { pick: () => void } }).uploads.pick = () => file.current?.click()
    onReady?.(editor)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  // Read mode and the Trash switch editing on and off without rebuilding.
  useEffect(() => {
    editor?.setEditable(editable, false)
  }, [editor, editable])

  // Keep class (font / size) in sync with settings without rebuilding.
  useEffect(() => {
    editor?.setOptions({ editorProps: { ...editor.options.editorProps, attributes: { class: className, spellcheck: 'true', 'aria-label': 'Note body' } } })
  }, [editor, className])

  if (!editor) return null
  return (
    <div className="editor-wrap" ref={wrap}>
      {editable && (
        <>
          <FormatBubble editor={editor} />
          <ImageBubble editor={editor} />
          <TableBubble editor={editor} />
          <BlockHandle editor={editor} wrap={wrap} />
          <SuggestMenu />
          <input
            ref={file}
            type="file"
            accept={IMAGE_TYPES.join(',')}
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              touched.current = true
              insertImages(editor, files)
            }}
          />
        </>
      )}
      <EditorContent editor={editor} />
    </div>
  )
}
