import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { mergeAttributes, Node } from '@tiptap/core'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import Image from '@tiptap/extension-image'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'
import { CALLOUT_KINDS, type CalloutKind } from '../../shared/markdown.ts'
import { MenuList } from '../components/Menu'
import { toast } from '../components/Dialogs'
import { openPreview } from './preview'
import * as I from '../components/Icons'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: {
      setCallout: (attrs?: { kind?: CalloutKind }) => ReturnType
      unsetCallout: () => ReturnType
    }
  }
}

/* ------------------------------------------------------------------ */
/* Callout                                                             */
/* ------------------------------------------------------------------ */

export const CALLOUTS: Record<CalloutKind, { label: string; icon: (p: { size?: number }) => React.ReactElement }> = {
  info: { label: 'Note', icon: I.Info },
  tip: { label: 'Tip', icon: I.Bulb },
  warning: { label: 'Warning', icon: I.Warning },
  important: { label: 'Important', icon: I.Spark },
  success: { label: 'Success', icon: I.CheckCircle },
}

function CalloutView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const kind = (CALLOUT_KINDS as readonly string[]).includes(node.attrs.kind) ? (node.attrs.kind as CalloutKind) : 'info'
  const Icon = CALLOUTS[kind].icon
  const btn = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState<DOMRect | null>(null)
  return (
    <NodeViewWrapper className="callout" data-kind={kind}>
      <button
        ref={btn}
        type="button"
        className="callout-icon"
        contentEditable={false}
        disabled={!editor.isEditable}
        aria-label={`${CALLOUTS[kind].label} callout. Change style`}
        title="Change style"
        onClick={() => setMenu(btn.current!.getBoundingClientRect())}
      >
        <Icon size={18} />
      </button>
      <NodeViewContent className="callout-body" />
      {menu && (
        <MenuList
          anchor={menu}
          align="start"
          onClose={() => setMenu(null)}
          items={CALLOUT_KINDS.map((k) => {
            const KIcon = CALLOUTS[k].icon
            return { label: CALLOUTS[k].label, icon: <KIcon />, active: k === kind, onSelect: () => updateAttributes({ kind: k }) }
          })}
        />
      )}
    </NodeViewWrapper>
  )
}

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      kind: {
        default: 'info',
        parseHTML: (el) => el.getAttribute('data-kind') ?? 'info',
        renderHTML: (a) => ({ 'data-kind': a.kind }),
      },
    }
  },
  parseHTML: () => [{ tag: 'div[data-type="callout"]' }],
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'callout', class: 'callout' }, HTMLAttributes), 0]
  },
  addCommands() {
    return {
      setCallout:
        (attrs) =>
        ({ commands }) =>
          commands.wrapIn(this.name, attrs),
      unsetCallout:
        () =>
        ({ commands }) =>
          commands.lift(this.name),
    }
  },
  addNodeView() {
    return ReactNodeViewRenderer(CalloutView)
  },
})

/* ------------------------------------------------------------------ */
/* Image: resize, align, caption                                       */
/* ------------------------------------------------------------------ */

export type ImageAlign = 'left' | 'center' | 'right' | 'wide'

function ImageView({ node, updateAttributes, selected, editor }: ReactNodeViewProps) {
  const { src, alt, title, width, align } = node.attrs as { src: string; alt: string | null; title: string | null; width: number | null; align: ImageAlign }
  const [broken, setBroken] = useState(false)
  const [live, setLive] = useState<number | null>(null)
  const fig = useRef<HTMLElement>(null)
  const editable = editor.isEditable
  const shown = align === 'wide' ? null : (live ?? width)

  const resizing = useRef(false)
  const startResize = (e: ReactPointerEvent, side: 1 | -1) => {
    e.preventDefault()
    e.stopPropagation()
    const el = fig.current
    if (!el) return
    resizing.current = true
    const max = el.parentElement!.clientWidth
    const startW = el.getBoundingClientRect().width
    const startX = e.clientX
    // A centred image grows on both sides, so the pointer moves half as far.
    const k = align === 'center' ? 2 : 1
    let w = startW
    const move = (ev: PointerEvent) => {
      w = Math.round(Math.max(80, Math.min(max, startW + (ev.clientX - startX) * side * k)))
      setLive(w)
    }
    const up = () => {
      resizing.current = false
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setLive(null)
      updateAttributes({ width: w >= max - 2 ? null : w, align: align === 'wide' ? 'center' : align })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <NodeViewWrapper className={`img-block align-${align}${selected ? ' is-selected' : ''}`} data-drag-handle="" onDragStart={(e: React.DragEvent) => resizing.current && e.preventDefault()}>
      <figure ref={fig} style={shown ? { width: shown } : undefined}>
        {broken ? (
          <div className="img-missing" role="img" aria-label={alt ?? 'Missing image'}>
            <I.Image size={22} />
            <span>This image could not be loaded</span>
          </div>
        ) : (
          <img
            src={src}
            alt={alt ?? ''}
            draggable={false}
            loading="lazy"
            onError={() => setBroken(true)}
            onDoubleClick={() => openPreview(src, alt ?? title ?? '')}
            onClick={() => !editable && openPreview(src, alt ?? title ?? '')}
          />
        )}
        {editable && selected && !broken && (
          <>
            <span className="img-handle left" onPointerDown={(e) => startResize(e, -1)} aria-hidden="true" />
            <span className="img-handle right" onPointerDown={(e) => startResize(e, 1)} aria-hidden="true" />
            {live && <span className="img-size">{live}px</span>}
          </>
        )}
        {title !== null && (editable || title) && (
          <figcaption>
            {editable ? (
              <input
                value={title}
                placeholder="Add a caption"
                aria-label="Caption"
                autoFocus={title === '' && selected}
                onChange={(e) => updateAttributes({ title: e.target.value })}
                onBlur={(e) => !e.target.value.trim() && updateAttributes({ title: null })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    e.preventDefault()
                    editor.commands.focus()
                  }
                }}
              />
            ) : (
              title
            )}
          </figcaption>
        )}
      </figure>
    </NodeViewWrapper>
  )
}

export const SImage = Image.extend({
  draggable: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => Number(el.getAttribute('data-width') ?? el.getAttribute('width')) || null,
        renderHTML: (a) => (a.width ? { 'data-width': a.width } : {}),
      },
      align: {
        default: 'center',
        parseHTML: (el) => el.getAttribute('data-align') ?? 'center',
        renderHTML: (a) => ({ 'data-align': a.align }),
      },
    }
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView)
  },
})

/* ------------------------------------------------------------------ */
/* Code block: syntax highlighting, language picker, copy              */
/* ------------------------------------------------------------------ */

export const lowlight = createLowlight(common)

export const LANGUAGES: [string, string][] = [
  ['', 'Auto'],
  ['plaintext', 'Plain text'],
  ['bash', 'Bash'],
  ['c', 'C'],
  ['cpp', 'C++'],
  ['csharp', 'C#'],
  ['css', 'CSS'],
  ['diff', 'Diff'],
  ['go', 'Go'],
  ['xml', 'HTML / XML'],
  ['java', 'Java'],
  ['javascript', 'JavaScript'],
  ['json', 'JSON'],
  ['kotlin', 'Kotlin'],
  ['markdown', 'Markdown'],
  ['php', 'PHP'],
  ['python', 'Python'],
  ['r', 'R'],
  ['ruby', 'Ruby'],
  ['rust', 'Rust'],
  ['sql', 'SQL'],
  ['swift', 'Swift'],
  ['typescript', 'TypeScript'],
  ['yaml', 'YAML'],
]

const ALIASES: Record<string, string> = { js: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', shell: 'bash', html: 'xml', yml: 'yaml', md: 'markdown', 'c++': 'cpp', rs: 'rust' }

function CodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const raw = String(node.attrs.language ?? '')
  const lang = ALIASES[raw] ?? raw
  const known = LANGUAGES.some(([v]) => v === lang)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(node.textContent)
      toast('Code copied')
    } catch {
      toast('Copying needs clipboard access')
    }
  }
  return (
    <NodeViewWrapper className="code-block">
      <div className="code-head" contentEditable={false}>
        <select
          value={known ? lang : raw}
          disabled={!editor.isEditable}
          aria-label="Code language"
          onChange={(e) => updateAttributes({ language: e.target.value || null })}
        >
          {!known && <option value={raw}>{raw}</option>}
          {LANGUAGES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button type="button" className="code-copy" onClick={copy} aria-label="Copy code" title="Copy code">
          <I.Copy size={14} /> Copy
        </button>
      </div>
      <pre spellCheck={false}>
        <NodeViewContent<'code'> as="code" className={lang ? `language-${lang}` : undefined} />
      </pre>
    </NodeViewWrapper>
  )
}

export const CodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView)
  },
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // Tab indents inside code instead of leaving the editor.
      Tab: () => (this.editor.isActive('codeBlock') ? this.editor.commands.insertContent('  ') : false),
    }
  },
}).configure({ lowlight, defaultLanguage: null, enableTabIndentation: false })
