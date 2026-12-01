import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import { NodeSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { uploadImage } from '../api'
import { ask, toast } from '../components/Dialogs'
import { activeKind, COMMANDS, editLink, MOD, SHIFT } from './commands'
import { IMAGE_TYPES } from './upload'
import { openPreview } from './preview'
import type { ImageAlign } from './nodes'
import * as I from '../components/Icons'
import { defineTerm } from '../actions'

/* Colours that read well on light and dark pages (dark-mode versions live in prose.css). */
export const TEXT_COLORS: [string, string | null][] = [
  ['Default', null],
  ['Gray', '#787774'],
  ['Brown', '#9f6b53'],
  ['Orange', '#d9730d'],
  ['Yellow', '#cb912f'],
  ['Green', '#448361'],
  ['Blue', '#337ea9'],
  ['Purple', '#9065b0'],
  ['Pink', '#c14c8a'],
  ['Red', '#d44c47'],
]
export const HIGHLIGHTS: [string, string | null][] = [
  ['None', null],
  ['Gray', '#f1f1ef'],
  ['Brown', '#f4eeee'],
  ['Orange', '#fbecdd'],
  ['Yellow', '#fbf3db'],
  ['Green', '#edf3ec'],
  ['Blue', '#e7f3f8'],
  ['Purple', '#f6f3f9'],
  ['Pink', '#faf1f5'],
  ['Red', '#fdebec'],
]
const SIZES: [string, string | null][] = [
  ['Small', '0.85em'],
  ['Normal', null],
  ['Large', '1.25em'],
  ['Larger', '1.5em'],
  ['Huge', '2em'],
]

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

/** Arrow keys move between toolbar buttons; Escape goes back to the text. */
function toolbarKeys(editor: Editor) {
  return (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      editor.commands.focus()
      return
    }
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    if ((e.target as HTMLElement).tagName === 'INPUT') return
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>(':scope > button, :scope > .tb-group > button')]
    const i = all.indexOf(document.activeElement as HTMLElement)
    if (i < 0) return
    e.preventDefault()
    all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]?.focus()
  }
}

/** Alt+F10 (as in Word and Google Docs) moves focus into the visible toolbar. */
function useToolbarFocus(editor: Editor, ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const dom = editor.view.dom
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'F10' && ref.current?.offsetParent) {
        e.preventDefault()
        ref.current.querySelector<HTMLElement>('button')?.focus()
      }
    }
    dom.addEventListener('keydown', onKey)
    return () => dom.removeEventListener('keydown', onKey)
  }, [editor, ref])
}

function Btn({ label, hint, pressed, onClick, children, className }: { label: string; hint?: string; pressed?: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      aria-pressed={pressed}
      data-tip={hint ? `${label}  ${hint}` : label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/** A dropdown inside a toolbar. It stays inside the bubble so the selection never drops. */
function Drop({ label, button, children, wide }: { label: string; button: ReactNode; children: (close: () => void) => ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])
  return (
    <div className="tb-group" ref={ref}>
      <button
        type="button"
        className="tb-drop"
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        data-tip={open ? undefined : label}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('.tb-pop button')?.focus())
          }
        }}
      >
        {button}
      </button>
      {open && (
        <div
          className={'tb-pop' + (wide ? ' wide' : '')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              setOpen(false)
              ref.current?.querySelector<HTMLElement>('.tb-drop')?.focus()
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              e.stopPropagation()
              const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button')]
              const i = all.indexOf(document.activeElement as HTMLElement)
              all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
            }
          }}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

function ColorPanel({ editor, close }: { editor: Editor; close: () => void }) {
  const color = (editor.getAttributes('textStyle').color as string | undefined) ?? null
  const hi = (editor.getAttributes('highlight').color as string | undefined) ?? (editor.isActive('highlight') ? '#fbf3db' : null)
  const [hex, setHex] = useState('')
  const chain = () => editor.chain().focus()
  const setText = (c: string | null) => (c ? chain().setColor(c).run() : chain().unsetColor().run())
  const setHi = (c: string | null) => (c ? chain().setHighlight({ color: c }).run() : chain().unsetHighlight().run())
  return (
    <div className="color-panel">
      <div className="cp-label">Text colour</div>
      <div className="swatches">
        {TEXT_COLORS.map(([name, c]) => (
          <button key={name} type="button" className="swatch text" aria-label={`${name} text`} aria-pressed={color === c} title={name} onMouseDown={(e) => e.preventDefault()} onClick={() => setText(c)}>
            <span style={{ color: c ?? 'var(--ink)' }}>A</span>
          </button>
        ))}
      </div>
      <div className="cp-label">Highlight</div>
      <div className="swatches">
        {HIGHLIGHTS.map(([name, c]) => (
          <button key={name} type="button" className="swatch hl" aria-label={`${name} highlight`} aria-pressed={hi === c} title={name} onMouseDown={(e) => e.preventDefault()} onClick={() => setHi(c)}>
            <span data-hl={c ?? ''} style={c ? { background: c } : undefined}>
              {c ? '' : <I.Close size={12} />}
            </span>
          </button>
        ))}
      </div>
      <div className="cp-label">Custom</div>
      <div className="cp-custom">
        <label className="cp-pick" title="Pick a text colour">
          <input type="color" value={color && HEX.test(color) ? color : '#337ea9'} onChange={(e) => setText(e.target.value)} aria-label="Pick a text colour" />
          <span>Text</span>
        </label>
        <label className="cp-pick" title="Pick a highlight colour">
          <input type="color" value={hi && HEX.test(hi) ? hi : '#fbf3db'} onChange={(e) => setHi(e.target.value)} aria-label="Pick a highlight colour" />
          <span>Highlight</span>
        </label>
        <input
          className="cp-hex"
          value={hex}
          placeholder="#hex"
          aria-label="Hex colour for text"
          onChange={(e) => setHex(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              const v = hex.startsWith('#') ? hex : '#' + hex
              if (HEX.test(v)) {
                setText(v)
                close()
              } else toast('Use a hex colour like #3366cc')
            }
          }}
        />
      </div>
    </div>
  )
}

/** Shows when text is selected: the everyday formatting, with the rarer bits folded into dropdowns. */
export function FormatBubble({ editor }: { editor: Editor }) {
  const ref = useRef<HTMLDivElement>(null)
  useToolbarFocus(editor, ref)
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      kind: activeKind(e),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      sub: e.isActive('subscript'),
      sup: e.isActive('superscript'),
      color: (e.getAttributes('textStyle').color as string | undefined) ?? null,
      hi: (e.getAttributes('highlight').color as string | undefined) ?? (e.isActive('highlight') ? 'var(--mark)' : null),
      size: (e.getAttributes('textStyle').fontSize as string | undefined) ?? null,
      align: (['left', 'center', 'right', 'justify'].find((a) => e.isActive({ textAlign: a })) ?? 'left') as string,
    }),
  })
  const chain = () => editor.chain().focus()
  const current = COMMANDS.find((c) => c.id === s.kind)!

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="format"
      options={{ placement: 'top', offset: 8, flip: true, shift: { padding: 8 } }}
      shouldShow={({ editor: e, state, from, to }) => {
        const sel = state.selection
        if (!e.isEditable || sel.empty || sel instanceof NodeSelection || sel instanceof CellSelection || e.isActive('codeBlock')) return false
        return state.doc.textBetween(from, to, ' ').trim().length > 0
      }}
    >
      <div className="bubble" role="toolbar" aria-label="Formatting" ref={ref} onKeyDown={toolbarKeys(editor)}>
        <Drop label="Turn into" button={<span className="tb-kind">{current.label}<I.Chevron size={12} className="tb-caret" /></span>}>
          {(close) =>
            COMMANDS.filter((c) => c.convert).map((c) => (
              <button
                key={c.id}
                type="button"
                className={'tb-item' + (c.id === s.kind ? ' active' : '')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  close()
                  c.run(editor)
                }}
              >
                {c.icon}
                {c.label}
              </button>
            ))
          }
        </Drop>
        <span className="sep" />
        <Btn label="Bold" hint={`${MOD} B`} pressed={s.bold} onClick={() => chain().toggleBold().run()}>
          <I.Bold size={15} />
        </Btn>
        <Btn label="Italic" hint={`${MOD} I`} pressed={s.italic} onClick={() => chain().toggleItalic().run()}>
          <I.Italic size={15} />
        </Btn>
        <Btn label="Underline" hint={`${MOD} U`} pressed={s.underline} onClick={() => chain().toggleUnderline().run()}>
          <I.Underline size={15} />
        </Btn>
        <Btn label="Strikethrough" hint={`${MOD} ${SHIFT} X`} pressed={s.strike} onClick={() => chain().toggleStrike().run()}>
          <I.Strike size={15} />
        </Btn>
        <Btn label="Inline code" hint={`${MOD} E`} pressed={s.code} onClick={() => chain().toggleCode().run()}>
          <I.Code size={15} />
        </Btn>
        <Btn label={s.link ? 'Edit link' : 'Link'} pressed={s.link} onClick={() => void editLink(editor)}>
          <I.Link size={15} />
        </Btn>
        <span className="sep" />
        <Drop
          label="Colour and highlight"
          wide
          button={
            <span className="tb-color" style={{ color: s.color ?? undefined }}>
              <span className="tb-color-a" style={s.hi ? { background: s.hi } : undefined}>
                A
              </span>
              <I.Chevron size={12} className="tb-caret" />
            </span>
          }
        >
          {(close) => <ColorPanel editor={editor} close={close} />}
        </Drop>
        <Drop label="More formatting" button={<I.More size={15} />}>
          {(close) => (
            <>
              <div className="tb-label">Size</div>
              {SIZES.map(([name, v]) => (
                <button
                  key={name}
                  type="button"
                  className={'tb-item' + (s.size === v ? ' active' : '')}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    close()
                    if (v) chain().setFontSize(v).run()
                    else chain().unsetFontSize().run()
                  }}
                >
                  <span style={{ fontSize: v ? `calc(13px * ${parseFloat(v)})` : 13, lineHeight: 1 }}>{name}</span>
                </button>
              ))}
              <div className="tb-sep" />
              <button type="button" className={'tb-item' + (s.sub ? ' active' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => chain().toggleSubscript().run()}>
                <I.Sub /> Subscript <span className="menu-hint">{MOD} ,</span>
              </button>
              <button type="button" className={'tb-item' + (s.sup ? ' active' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => chain().toggleSuperscript().run()}>
                <I.Sup /> Superscript <span className="menu-hint">{MOD} .</span>
              </button>
              <div className="tb-sep" />
              <div className="tb-label">Align</div>
              <div className="tb-row">
                {(
                  [
                    ['left', <I.AlignLeft key="l" />],
                    ['center', <I.AlignCenter key="c" />],
                    ['right', <I.AlignRight key="r" />],
                  ] as const
                ).map(([a, icon]) => (
                  <button key={a} type="button" aria-label={`Align ${a}`} aria-pressed={s.align === a} onMouseDown={(e) => e.preventDefault()} onClick={() => chain().setTextAlign(a).run()}>
                    {icon}
                  </button>
                ))}
              </div>
              <div className="tb-sep" />
              <button
                type="button"
                className="tb-item"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  close()
                  const { from, to } = editor.state.selection
                  void defineTerm(editor.state.doc.textBetween(from, to, ' '))
                }}
              >
                <I.Info /> Add to glossary
              </button>
              <button
                type="button"
                className="tb-item"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  close()
                  chain().unsetAllMarks().unsetTextAlign().run()
                }}
              >
                <I.Eraser /> Clear formatting
              </button>
            </>
          )}
        </Drop>
      </div>
    </BubbleMenu>
  )
}

/** Shows when an image is selected. */
export function ImageBubble({ editor }: { editor: Editor }) {
  const ref = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  useToolbarFocus(editor, ref)
  const a = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const sel = e.state.selection
      const node = sel instanceof NodeSelection && sel.node.type.name === 'image' ? sel.node : null
      return node ? { align: node.attrs.align as ImageAlign, width: node.attrs.width as number | null, title: node.attrs.title as string | null, alt: node.attrs.alt as string | null, src: node.attrs.src as string } : null
    },
  })
  const update = (attrs: Record<string, unknown>) => editor.chain().focus().updateAttributes('image', attrs).run()
  const column = () => editor.view.dom.clientWidth
  const sizeTo = (f: number) => update({ width: f >= 1 ? null : Math.round(column() * f), align: a?.align === 'wide' ? 'center' : a?.align })

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="image"
      options={{ placement: 'top', offset: 8, flip: true }}
      shouldShow={({ editor: e, state }) => e.isEditable && state.selection instanceof NodeSelection && state.selection.node.type.name === 'image'}
    >
      <div className="bubble" role="toolbar" aria-label="Image" ref={ref} onKeyDown={toolbarKeys(editor)}>
        <Btn label="Align left" pressed={a?.align === 'left'} onClick={() => update({ align: 'left' })}>
          <I.AlignLeft size={15} />
        </Btn>
        <Btn label="Centre" pressed={a?.align === 'center'} onClick={() => update({ align: 'center' })}>
          <I.AlignCenter size={15} />
        </Btn>
        <Btn label="Align right" pressed={a?.align === 'right'} onClick={() => update({ align: 'right' })}>
          <I.AlignRight size={15} />
        </Btn>
        <Btn label="Full width" pressed={a?.align === 'wide'} onClick={() => update({ align: 'wide', width: null })}>
          <I.AlignWide size={15} />
        </Btn>
        <span className="sep" />
        <Drop label="Size" button={<span className="tb-kind">Size<I.Chevron size={12} className="tb-caret" /></span>}>
          {(close) =>
            (
              [
                ['Small', 0.33],
                ['Medium', 0.5],
                ['Large', 0.75],
                ['Full', 1],
              ] as const
            ).map(([name, f]) => (
              <button
                key={name}
                type="button"
                className="tb-item"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  close()
                  sizeTo(f)
                }}
              >
                {name}
                <span className="menu-hint">{Math.round(f * 100)}%</span>
              </button>
            ))
          }
        </Drop>
        <Btn label={a?.title !== null && a?.title !== undefined ? 'Remove caption' : 'Add caption'} pressed={a?.title !== null && a?.title !== undefined} onClick={() => update({ title: a?.title === null || a?.title === undefined ? '' : null })}>
          <span className="tb-text">Caption</span>
        </Btn>
        <Btn
          label="Alt text"
          onClick={async () => {
            const alt = await ask.prompt({ title: 'Alt text', body: 'Describe the image for screen readers and for when it cannot load.', initial: a?.alt ?? '', confirm: 'Save' })
            if (alt !== null) update({ alt })
            else editor.commands.focus()
          }}
        >
          <span className="tb-text">Alt</span>
        </Btn>
        <span className="sep" />
        <Btn label="Replace image" onClick={() => file.current?.click()}>
          <I.Upload size={15} />
        </Btn>
        <Btn label="View larger" onClick={() => a && openPreview(a.src, a.alt ?? '')}>
          <I.Eye size={15} />
        </Btn>
        <Btn label="Delete image" className="danger" onClick={() => editor.chain().focus().deleteSelection().run()}>
          <I.Trash size={15} />
        </Btn>
        <input
          ref={file}
          type="file"
          accept={IMAGE_TYPES.join(',')}
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            const pos = editor.state.selection.from
            try {
              toast('Uploading the new image')
              const src = await uploadImage(f)
              if (editor.state.doc.nodeAt(pos)?.type.name === 'image') editor.chain().setNodeSelection(pos).updateAttributes('image', { src }).run()
              toast('Image replaced')
            } catch (err) {
              toast(`Could not replace the image: ${(err as Error).message}`)
            }
          }}
        />
      </div>
    </BubbleMenu>
  )
}

/** Shows while the caret is in a table. */
export function TableBubble({ editor }: { editor: Editor }) {
  const ref = useRef<HTMLDivElement>(null)
  useToolbarFocus(editor, ref)
  const chain = () => editor.chain().focus()
  const tableRect = () => {
    const { node } = editor.view.domAtPos(editor.state.selection.from)
    const el = (node.nodeType === 3 ? node.parentElement : (node as HTMLElement))?.closest('.tableWrapper, table') as HTMLElement | null
    return el ? { getBoundingClientRect: () => el.getBoundingClientRect(), getClientRects: () => el.getClientRects() } : null
  }
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="table"
      getReferencedVirtualElement={tableRect}
      options={{ placement: 'top-start', offset: 6, flip: false }}
      shouldShow={({ editor: e, state }) => e.isEditable && e.isActive('table') && (state.selection.empty || state.selection instanceof CellSelection)}
    >
      <div className="bubble table-bar" role="toolbar" aria-label="Table" ref={ref} onKeyDown={toolbarKeys(editor)}>
        <Btn label="Row above" onClick={() => chain().addRowBefore().run()}>
          <span className="tb-text">+ Row above</span>
        </Btn>
        <Btn label="Row below" onClick={() => chain().addRowAfter().run()}>
          <span className="tb-text">+ Row below</span>
        </Btn>
        <Btn label="Column left" onClick={() => chain().addColumnBefore().run()}>
          <span className="tb-text">+ Col left</span>
        </Btn>
        <Btn label="Column right" onClick={() => chain().addColumnAfter().run()}>
          <span className="tb-text">+ Col right</span>
        </Btn>
        <span className="sep" />
        <Drop label="More table actions" button={<I.More size={15} />}>
          {(close) => (
            <>
              <button type="button" className="tb-item" onMouseDown={(e) => e.preventDefault()} onClick={() => (close(), chain().toggleHeaderRow().run())}>
                <I.Table /> Header row on or off
              </button>
              <button type="button" className="tb-item" onMouseDown={(e) => e.preventDefault()} onClick={() => (close(), chain().toggleHeaderColumn().run())}>
                <I.Table /> Header column on or off
              </button>
              <button type="button" className="tb-item" onMouseDown={(e) => e.preventDefault()} onClick={() => (close(), chain().mergeOrSplit().run())}>
                <I.Callout /> Merge or split cells
              </button>
              <div className="tb-sep" />
              <button type="button" className="tb-item" onMouseDown={(e) => e.preventDefault()} onClick={() => (close(), chain().deleteRow().run())}>
                <I.Close /> Delete row
              </button>
              <button type="button" className="tb-item" onMouseDown={(e) => e.preventDefault()} onClick={() => (close(), chain().deleteColumn().run())}>
                <I.Close /> Delete column
              </button>
              <button
                type="button"
                className="tb-item danger"
                onMouseDown={(e) => e.preventDefault()}
                onClick={async () => {
                  close()
                  if (await ask.confirm({ title: 'Delete this table?', body: 'Undo brings it back if you change your mind.', confirm: 'Delete table', danger: true })) chain().deleteTable().run()
                }}
              >
                <I.Trash /> Delete table
              </button>
            </>
          )}
        </Drop>
      </div>
    </BubbleMenu>
  )
}

