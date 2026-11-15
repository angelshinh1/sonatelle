import { useEffect, useRef } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Highlight from '@tiptap/extension-highlight'
import Typography from '@tiptap/extension-typography'
import { ask } from './Dialogs'
import * as I from './Icons'

/** The rich-text editor for a note body (TipTap). */
export function Body({
  initial,
  editable,
  className,
  onChange,
}: {
  initial: JSONContent | null
  editable: boolean
  className: string
  onChange?: (json: JSONContent, text: string) => void
}) {
  // Only save once the reader actually does something. Loading a note can
  // normalise its content, and that alone shouldn't count as an edit.
  const touched = useRef(false)
  const touch = () => {
    touched.current = true
    return false
  }

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
        }),
        Placeholder.configure({ placeholder: 'Start writing' }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Highlight,
        Typography.configure({ emDash: false }),
      ],
      content: initial ?? '',
      editable,
      shouldRerenderOnTransaction: false,
      editorProps: {
        handleDOMEvents: { keydown: touch, mousedown: touch, paste: touch, drop: touch, cut: touch },
        attributes: { class: className, spellcheck: 'true', 'aria-label': 'Note body' },
        // Ctrl/Cmd-click opens links; a plain click just places the caret.
        handleClick: (_view, _pos, event) => {
          const a = (event.target as HTMLElement).closest('a')
          if (a && (event.metaKey || event.ctrlKey)) {
            window.open(a.href, '_blank', 'noopener')
            return true
          }
          return false
        },
      },
      onUpdate: ({ editor }) => touched.current && onChange?.(editor.getJSON(), editor.getText({ blockSeparator: '\n' })),
    },
    [],
  )

  // Keep class (font / size) in sync with settings without rebuilding.
  useEffect(() => {
    editor?.setOptions({ editorProps: { ...editor.options.editorProps, attributes: { class: className, spellcheck: 'true', 'aria-label': 'Note body' } } })
  }, [editor, className])

  if (!editor) return null
  return (
    <>
      {editable && <FormatBubble editor={editor} />}
      <EditorContent editor={editor} />
    </>
  )
}

function FormatBubble({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      mark: e.isActive('highlight'),
      link: e.isActive('link'),
      h2: e.isActive('heading', { level: 2 }),
      quote: e.isActive('blockquote'),
    }),
  })
  const chain = () => editor.chain().focus()

  const setLink = async () => {
    if (s.link) {
      chain().unsetLink().run()
      return
    }
    const prev = editor.getAttributes('link').href as string | undefined
    const url = await ask.prompt({ title: 'Add a link', initial: prev ?? '', placeholder: 'https://', confirm: 'Link' })
    if (url) chain().extendMarkRange('link').setLink({ href: url }).run()
    else editor.commands.focus()
  }

  return (
    <BubbleMenu editor={editor} options={{ placement: 'top' }}>
      <div className="bubble">
        <button aria-pressed={s.bold} title="Bold (Ctrl B)" onClick={() => chain().toggleBold().run()}>
          B
        </button>
        <button aria-pressed={s.italic} title="Italic (Ctrl I)" style={{ fontStyle: 'italic', fontFamily: 'var(--font-serif)' }} onClick={() => chain().toggleItalic().run()}>
          i
        </button>
        <button aria-pressed={s.strike} title="Strikethrough" style={{ textDecoration: 'line-through' }} onClick={() => chain().toggleStrike().run()}>
          S
        </button>
        <button aria-pressed={s.code} title="Inline code" style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }} onClick={() => chain().toggleCode().run()}>
          {'</>'}
        </button>
        <button aria-pressed={s.mark} title="Highlight" onClick={() => chain().toggleHighlight().run()}>
          <span style={{ background: 'var(--mark)', padding: '0 4px', borderRadius: 2 }}>H</span>
        </button>
        <span className="sep" />
        <button aria-pressed={s.link} title={s.link ? 'Remove link' : 'Link'} onClick={setLink}>
          <I.Link size={15} />
        </button>
        <button aria-pressed={s.h2} title="Heading" style={{ fontFamily: 'var(--font-serif)' }} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
          H2
        </button>
        <button aria-pressed={s.quote} title="Quote" style={{ fontFamily: 'var(--font-serif)', fontSize: 18 }} onClick={() => chain().toggleBlockquote().run()}>
          “
        </button>
      </div>
    </BubbleMenu>
  )
}
