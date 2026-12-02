import { Extension, InputRule, type Editor, type AnyExtension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Highlight from '@tiptap/extension-highlight'
import Typography from '@tiptap/extension-typography'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import TextAlign from '@tiptap/extension-text-align'
import { TextStyle, Color, FontSize } from '@tiptap/extension-text-style'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import { Mathematics } from '@tiptap/extension-mathematics'
import { ask } from '../components/Dialogs'
import { Mentions } from '../lib/mentions'
import { Callout, CodeBlock, SImage } from './nodes'
import { Uploads } from './upload'
import { Bookmark } from './bookmark'
import { Glossary } from './glossary'
import { NoteLinks, SlashCommands } from './suggest'
import { duplicateBlock, moveBlock } from './blocks'

/** Edits an existing equation in the LaTeX dialog. An empty result removes it. */
async function editMathAt(editor: Editor, pos: number, display: boolean) {
  if (!editor.isEditable) return
  const node = editor.state.doc.nodeAt(pos)
  if (!node) return
  const latex = await ask.math({ latex: String(node.attrs.latex ?? ''), display })
  if (latex === null) return void editor.commands.focus()
  const at = editor.state.doc.nodeAt(pos) === node ? pos : null
  if (at === null) return
  if (latex === '') editor.chain().focus().deleteRange({ from: at, to: at + node.nodeSize }).run()
  else
    editor
      .chain()
      .focus()
      .command(({ tr }) => {
        tr.setNodeMarkup(at, undefined, { ...node.attrs, latex })
        return true
      })
      .run()
}

/** "$x^2$" typed in text becomes inline maths. A space just inside a dollar or a digit after it keeps "$5" as money. */
const DollarMath = Extension.create({
  name: 'dollarMath',
  addInputRules() {
    return [
      new InputRule({
        find: /(?:^|[^\\$\w])\$([^\s$](?:[^$\n]*[^\s$\\])?)\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1]
          // The match may start with the character before the opening "$".
          const from = range.from + match[0].length - latex.length - 2
          state.tr.replaceWith(from, range.to, state.schema.nodes.inlineMath.create({ latex }))
        },
      }),
    ]
  },
})

/** Keyboard ways to do what the block handle does with the mouse. */
const BlockKeys = Extension.create({
  name: 'blockKeys',
  // Below lists and tables, so Tab still indents list items and moves between cells.
  priority: 10,
  addKeyboardShortcuts() {
    // Tab never leaves the text for a button at the top of the page: in code it indents, elsewhere it does nothing.
    const tab = () => (this.editor.isActive('codeBlock') ? this.editor.commands.insertContent('  ') : true)
    return {
      Tab: tab,
      'Shift-Tab': () => true,
      'Mod-Shift-x': () => this.editor.commands.toggleStrike(),
      'Alt-Shift-ArrowUp': () => moveBlock(this.editor, -1),
      'Alt-Shift-ArrowDown': () => moveBlock(this.editor, 1),
      'Mod-d': () => duplicateBlock(this.editor),
      'Mod-/': () => {
        this.editor.view.dom.dispatchEvent(new CustomEvent('sonatelle:block-menu', { bubbles: true }))
        return true
      },
    }
  },
})

/** The editor's extensions. `get` returns this editor, for callbacks that are not handed one. */
export function extensions(get: () => Editor | null = () => null): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      codeBlock: false,
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https', protocols: ['sonatelle'] },
      dropcursor: { color: 'var(--accent)', width: 3, class: 'drop-cursor' },
    }),
    Placeholder.configure({
      includeChildren: true,
      placeholder: ({ editor, node, pos }) => {
        if (node.type.name === 'heading') return `Heading ${node.attrs.level}`
        if (node.type.name === 'detailsSummary') return 'Section title'
        if (node.type.name !== 'paragraph') return ''
        if (editor.isEmpty) return 'Start writing, or press / for blocks'
        const parent = editor.state.doc.resolve(pos).parent.type.name
        return parent === 'doc' || parent === 'detailsContent' || parent === 'callout' ? 'Press / for blocks' : ''
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight.configure({ multicolor: true }),
    TextStyle,
    Color,
    FontSize,
    Subscript,
    Superscript,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    // Fractions and superscripts stay as typed, so maths and dates are not rewritten.
    Typography.configure({ emDash: false, oneHalf: false, oneQuarter: false, threeQuarters: false, superscriptTwo: false, superscriptThree: false, plusMinus: false, notEqual: false, laquo: false, raquo: false, multiplication: false }),
    Table.configure({ resizable: true, cellMinWidth: 60, lastColumnResizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    SImage,
    Callout,
    CodeBlock,
    Bookmark,
    Details.configure({ persist: true, HTMLAttributes: { class: 'details' } }),
    DetailsSummary,
    DetailsContent,
    Mathematics.configure({
      katexOptions: { throwOnError: false },
      inlineOptions: { onClick: (_node, pos) => void (get() && editMathAt(get()!, pos, false)) },
      blockOptions: { onClick: (_node, pos) => void (get() && editMathAt(get()!, pos, true)) },
    }),
    DollarMath,
    BlockKeys,
    Uploads,
    SlashCommands,
    NoteLinks,
    Mentions,
    Glossary,
  ]
}
