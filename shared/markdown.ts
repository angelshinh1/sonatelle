/**
 * Markdown <-> editor document conversion.
 *
 * The editor (TipTap / ProseMirror) stores notes as a JSON tree, which stays
 * the canonical format. Agents, the git mirror and "copy as Markdown" speak
 * Markdown, so this module turns one into the other.
 *
 * Standard Markdown covers headings, paragraphs, lists, checklists, quotes,
 * code, dividers, tables, images and bold / italic / strike / code / link.
 * Richer content uses conventions that GitHub and Obsidian also understand:
 *
 *   ==text==                         highlight (default colour)
 *   <mark style="background-color: #hex">   highlight in a colour
 *   <span style="color: #hex; font-size: 20px">  text colour and size
 *   <u> <sub> <sup>                  underline, subscript, superscript
 *   $x^2$  and  $$ ... $$            inline and block LaTeX
 *   > [!NOTE] / [!TIP] / [!WARNING] / [!IMPORTANT] / [!SUCCESS]   callouts
 *   <details><summary>..</summary> .. </details>   collapsible sections
 *   <!-- sonatelle {"width":480} -->  layout for the next block (image size and
 *                                    alignment, text alignment, bookmarks)
 *
 * Only real quote blocks are written with a leading "> ". Text that merely
 * starts with ">" or "#" is escaped so it comes back as a paragraph.
 */
import { Marked, type Token, type Tokens, type TokenizerAndRendererExtension } from 'marked'

export interface DocNode {
  type: string
  attrs?: Record<string, unknown>
  content?: DocNode[]
  text?: string
  marks?: { type: string; attrs?: Record<string, unknown> }[]
}

type Mark = NonNullable<DocNode['marks']>[number]

export const emptyDoc = (): DocNode => ({ type: 'doc', content: [{ type: 'paragraph' }] })

export const CALLOUT_KINDS = ['info', 'tip', 'warning', 'important', 'success'] as const
export type CalloutKind = (typeof CALLOUT_KINDS)[number]

/** Links between notes look like [Title](sonatelle:note/<id>). */
export const NOTE_LINK = 'sonatelle:note/'

/* ------------------------------------------------------------------ */
/* Plain text                                                          */
/* ------------------------------------------------------------------ */

const BLOCKS = new Set(['doc', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'listItem', 'taskItem', 'table', 'callout', 'details', 'detailsContent'])

/** Plain text of a document, one block per line. Used for search and previews. */
export function toPlainText(node: DocNode | null | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'inlineMath' || node.type === 'blockMath') return String(node.attrs?.latex ?? '')
  if (node.type === 'bookmark') return [node.attrs?.title, node.attrs?.url].filter(Boolean).join(' ')
  const parts = (node.content ?? []).map(toPlainText)
  if (node.type === 'tableRow') return parts.join('  ')
  return BLOCKS.has(node.type) ? parts.join('\n') : parts.join('')
}

/** Ids of the notes a document links to. */
export function noteLinks(node: DocNode | null | undefined, out = new Set<string>()): Set<string> {
  if (!node) return out
  for (const m of node.marks ?? []) {
    const href = String(m.attrs?.href ?? '')
    if (m.type === 'link' && href.startsWith(NOTE_LINK)) out.add(href.slice(NOTE_LINK.length))
  }
  for (const c of node.content ?? []) noteLinks(c, out)
  return out
}

/* ------------------------------------------------------------------ */
/* Document -> Markdown                                                */
/* ------------------------------------------------------------------ */

function escapeText(s: string) {
  return s.replace(/([\\`*_~[\]<$])/g, '\\$1').replace(/==/g, '\\=\\=')
}

/** Keeps a paragraph a paragraph: text that starts like a block marker gets escaped. */
function escapeLineStarts(s: string) {
  return s
    .split('\n')
    .map((l) =>
      l
        .replace(/^(\s*)([>#+-])(?=\s|$|#)/, '$1\\$2')
        .replace(/^(\s*)(\d+)([.)])(?=\s|$)/, '$1$2\\$3')
        .replace(/^ {4,}/, (sp) => '&#32;' + sp.slice(1)),
    )
    .join('\n')
}

const cssValue = (s: unknown) => String(s ?? '').replace(/[;"<>]/g, '')

function inlineMd(nodes: DocNode[] = []): string {
  let out = ''
  for (const n of nodes) {
    if (n.type === 'hardBreak') {
      out += '  \n'
      continue
    }
    if (n.type === 'inlineMath') {
      out += '$' + String(n.attrs?.latex ?? '') + '$'
      continue
    }
    if (n.type !== 'text') continue
    const marks = n.marks ?? []
    const has = (t: string) => marks.find((m) => m.type === t)
    let s = has('code') ? codeSpan(n.text ?? '') : escapeText(n.text ?? '')
    if (has('subscript')) s = `<sub>${s}</sub>`
    if (has('superscript')) s = `<sup>${s}</sup>`
    if (has('underline')) s = `<u>${s}</u>`
    const style = has('textStyle')?.attrs ?? {}
    const css = [style.color && `color: ${cssValue(style.color)}`, style.fontSize && `font-size: ${cssValue(style.fontSize)}`].filter(Boolean)
    if (css.length) s = `<span style="${css.join('; ')}">${s}</span>`
    const hi = has('highlight')
    if (hi?.attrs?.color) s = `<mark style="background-color: ${cssValue(hi.attrs.color)}">${s}</mark>`
    if (has('bold')) s = `**${s}**`
    if (has('italic')) s = `_${s}_`
    if (has('strike')) s = `~~${s}~~`
    if (hi && !hi.attrs?.color) s = `==${s}==`
    const link = has('link')
    if (link) s = `[${s}](${String(link.attrs?.href ?? '').replace(/[()\s]/g, encodeURIComponent)})`
    out += s
  }
  return out
}

function codeSpan(t: string) {
  const ticks = '`'.repeat((t.match(/`+/g) ?? ['']).reduce((a, b) => Math.max(a, b.length), 0) + 1)
  const pad = t.startsWith('`') || t.endsWith('`') ? ' ' : ''
  return ticks + pad + t + pad + ticks
}

function indent(text: string, pad: string) {
  return text
    .split('\n')
    .map((l, i) => (i === 0 || l === '' ? l : pad + l))
    .join('\n')
}

/** Layout and other attributes that Markdown has no syntax for, kept in a comment before the block. */
function meta(attrs: Record<string, unknown>) {
  const kept = Object.fromEntries(Object.entries(attrs).filter(([, v]) => v !== null && v !== undefined && v !== ''))
  return Object.keys(kept).length ? `<!-- sonatelle ${JSON.stringify(kept).replace(/--/g, '\\u002d\\u002d')} -->\n` : ''
}

const align = (n: DocNode) => (n.attrs?.textAlign && n.attrs.textAlign !== 'left' ? meta({ textAlign: n.attrs.textAlign }) : '')

const CALLOUT_OUT: Record<string, string> = { info: 'NOTE', tip: 'TIP', warning: 'WARNING', important: 'IMPORTANT', success: 'SUCCESS' }

const quote = (body: string) =>
  body
    .split('\n')
    .map((l) => (l ? '> ' + l : '>'))
    .join('\n')

function blockMd(n: DocNode): string {
  switch (n.type) {
    case 'paragraph':
      return align(n) + escapeLineStarts(inlineMd(n.content))
    case 'heading':
      return align(n) + '#'.repeat(Number(n.attrs?.level ?? 1)) + ' ' + inlineMd(n.content)
    case 'horizontalRule':
      return '---'
    case 'image': {
      const a = n.attrs ?? {}
      const layout = meta({ width: a.width ?? null, align: a.align && a.align !== 'center' ? a.align : null })
      const title = a.title ? ` "${String(a.title).replace(/"/g, '\\"')}"` : ''
      return `${layout}![${String(a.alt ?? '').replace(/[[\]\\]/g, '')}](${String(a.src ?? '').replace(/[()\s]/g, encodeURIComponent)}${title})`
    }
    case 'bookmark': {
      const a = n.attrs ?? {}
      return meta({ type: 'bookmark', description: a.description ?? null, image: a.image ?? null }) + `[${escapeText(String(a.title || a.url || ''))}](${String(a.url ?? '')})`
    }
    case 'blockMath':
      return '$$\n' + String(n.attrs?.latex ?? '') + '\n$$'
    case 'table': {
      const rows = (n.content ?? []).map((row) =>
        (row.content ?? []).map((cell) => blocksMd(cell.content, true).replace(/\n/g, ' ').replace(/\|/g, '\\|').trim()),
      )
      if (!rows.length) return ''
      const cols = Math.max(...rows.map((r) => r.length))
      const line = (cells: string[]) => '| ' + Array.from({ length: cols }, (_, i) => cells[i] ?? '').join(' | ') + ' |'
      return [line(rows[0]), '| ' + Array(cols).fill('---').join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n')
    }
    case 'codeBlock': {
      const code = toPlainText(n)
      const fence = '`'.repeat(Math.max(3, ...(code.match(/`{3,}/g) ?? []).map((f) => f.length + 1)))
      return fence + String(n.attrs?.language ?? '') + '\n' + code + '\n' + fence
    }
    case 'blockquote':
      return quote(blocksMd(n.content))
    case 'callout':
      return quote(`[!${CALLOUT_OUT[String(n.attrs?.kind)] ?? 'NOTE'}]\n` + blocksMd(n.content))
    case 'details': {
      const summary = n.content?.find((c) => c.type === 'detailsSummary')
      const body = n.content?.find((c) => c.type === 'detailsContent')
      return `<details${n.attrs?.open ? ' open' : ''}>\n<summary>${inlineMd(summary?.content)}</summary>\n\n${blocksMd(body?.content)}\n\n</details>`
    }
    case 'bulletList':
      return (n.content ?? []).map((li) => '- ' + indent(blocksMd(li.content, true), '  ')).join('\n')
    case 'orderedList': {
      const start = Number(n.attrs?.start ?? 1)
      return (n.content ?? []).map((li, i) => `${start + i}. ` + indent(blocksMd(li.content, true), '   ')).join('\n')
    }
    case 'taskList':
      return (n.content ?? [])
        .map((li) => `- [${li.attrs?.checked ? 'x' : ' '}] ` + indent(blocksMd(li.content, true), '  '))
        .join('\n')
    default:
      return n.content ? blocksMd(n.content) : ''
  }
}

const marker = (n: DocNode) => (n.type === 'orderedList' ? '1' : n.type === 'bulletList' || n.type === 'taskList' ? '-' : '')

function blocksMd(nodes: DocNode[] = [], tight = false): string {
  // Two lists in a row would merge into one in Markdown; an empty comment keeps them apart.
  return nodes.map((n, i) => (i && marker(n) && marker(n) === marker(nodes[i - 1]) ? '<!-- -->\n\n' : '') + blockMd(n)).join(tight ? '\n' : '\n\n')
}

export function toMarkdown(doc: DocNode | null | undefined): string {
  if (!doc) return ''
  return blocksMd(doc.content).replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

/* ------------------------------------------------------------------ */
/* Markdown -> Document                                                */
/* ------------------------------------------------------------------ */

// $...$: no space just inside the dollars and no digit right after, so "$5 and $6" stays text.
const inlineMath: TokenizerAndRendererExtension = {
  name: 'inlineMath',
  level: 'inline',
  start: (src) => src.indexOf('$'),
  tokenizer(src) {
    const m = /^\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/.exec(src)
    if (m && !src.startsWith('$$')) return { type: 'inlineMath', raw: m[0], text: m[1] }
  },
  renderer: () => '',
}
const blockMath: TokenizerAndRendererExtension = {
  name: 'blockMath',
  level: 'block',
  start: (src) => src.match(/^\$\$/m)?.index,
  tokenizer(src) {
    const m = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/.exec(src)
    if (m) return { type: 'blockMath', raw: m[0], text: m[1].trim() }
  },
  renderer: () => '',
}
const md = new Marked({ gfm: true }).use({ extensions: [blockMath, inlineMath] })
const lexer = () => new md.Lexer({ ...md.defaults, gfm: true })

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }
/** marked hands back text HTML-escaped once an entity is involved; undo that. */
const decode = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, e: string) =>
    e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(e[1] === 'x' || e[1] === 'X' ? 2 : 1), e[1] === 'x' || e[1] === 'X' ? 16 : 10)) : (ENTITIES[e.toLowerCase()] ?? all),
  )

function textNodes(text: string, marks: Mark[]): DocNode[] {
  // ==highlight== isn't standard Markdown, so split it out by hand.
  const out: DocNode[] = []
  const parts = decode(text).split(/(==[^=\n]+==)/g)
  for (const part of parts) {
    if (!part) continue
    const hi = /^==([^=\n]+)==$/.exec(part)
    const t = hi ? hi[1] : part
    const m = hi ? [...marks, { type: 'highlight' }] : marks
    out.push(m.length ? { type: 'text', text: t, marks: m } : { type: 'text', text: t })
  }
  return out
}

/** Reads a CSS declaration list like "color: red; font-size: 20px". */
function styles(tag: string): Record<string, string> {
  const s = /style\s*=\s*"([^"]*)"/i.exec(tag)?.[1] ?? /style\s*=\s*'([^']*)'/i.exec(tag)?.[1] ?? ''
  return Object.fromEntries(
    s
      .split(';')
      .map((d) => d.split(':').map((x) => x.trim()))
      .filter((d) => d.length === 2 && d[0] && d[1])
      .map(([k, v]) => [k.toLowerCase(), v]),
  )
}

/** An inline HTML tag that maps to a mark, or null. */
function tagMark(tag: string): { name: string; mark: Mark | null } | null {
  const m = /^<\s*(\/)?\s*(u|ins|sub|sup|span|mark)\b[^>]*>$/i.exec(tag.trim())
  if (!m) return null
  const name = m[2].toLowerCase() === 'ins' ? 'u' : m[2].toLowerCase()
  if (m[1]) return { name, mark: null }
  if (name === 'u') return { name, mark: { type: 'underline' } }
  if (name === 'sub') return { name, mark: { type: 'subscript' } }
  if (name === 'sup') return { name, mark: { type: 'superscript' } }
  const css = styles(tag)
  if (name === 'mark') return { name, mark: { type: 'highlight', attrs: { color: css['background-color'] ?? css.background ?? null } } }
  const ts: Record<string, string | null> = { color: css.color ?? null, fontSize: css['font-size'] ?? null }
  return { name, mark: ts.color || ts.fontSize ? { type: 'textStyle', attrs: ts } : { type: 'textStyle', attrs: {} } }
}

function imgFromTag(tag: string): DocNode | null {
  if (!/^<img\b/i.test(tag.trim())) return null
  const get = (a: string) => decode(new RegExp(`\\b${a}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)?.[1] ?? '')
  const src = get('src')
  if (!src) return null
  const width = Number(get('width')) || null
  return { type: 'image', attrs: { src, alt: get('alt') || null, title: get('title') || null, width, align: get('data-align') || 'center' } }
}

function inline(tokens: Token[] = [], marks: Mark[] = []): DocNode[] {
  const out: DocNode[] = []
  // Marks opened by inline HTML tags (<u>, <span style>, ...), closed by their end tags.
  const open: { name: string; mark: Mark }[] = []
  const all = () => [...marks, ...open.map((o) => o.mark).filter((m) => m.type !== 'textStyle' || Object.values(m.attrs ?? {}).some(Boolean))]
  for (const tok of tokens) {
    switch (tok.type) {
      case 'text': {
        const t = tok as Tokens.Text
        if (t.tokens?.length) out.push(...inline(t.tokens, all()))
        else out.push(...textNodes(t.text, all()))
        break
      }
      case 'escape':
        out.push(...textNodes((tok as Tokens.Escape).text, all()))
        break
      case 'strong':
        out.push(...inline((tok as Tokens.Strong).tokens, [...all(), { type: 'bold' }]))
        break
      case 'em':
        out.push(...inline((tok as Tokens.Em).tokens, [...all(), { type: 'italic' }]))
        break
      case 'del':
        out.push(...inline((tok as Tokens.Del).tokens, [...all(), { type: 'strike' }]))
        break
      case 'codespan':
        out.push({ type: 'text', text: decode((tok as Tokens.Codespan).text), marks: [...all(), { type: 'code' }] })
        break
      case 'link': {
        const l = tok as Tokens.Link
        out.push(...inline(l.tokens, [...all(), { type: 'link', attrs: { href: safeDecode(l.href) } }]))
        break
      }
      case 'inlineMath':
        out.push({ type: 'inlineMath', attrs: { latex: (tok as Tokens.Generic).text } })
        break
      case 'html': {
        const raw = (tok as Tokens.HTML).text
        const t = tagMark(raw)
        if (t?.mark) open.push({ name: t.name, mark: t.mark })
        else if (t) {
          const i = open.map((o) => o.name).lastIndexOf(t.name)
          if (i >= 0) open.splice(i, 1)
        } else if (/^<br\s*\/?>$/i.test(raw.trim())) out.push({ type: 'hardBreak' })
        else if (!/^<!--/.test(raw.trim())) out.push(...textNodes(raw, all()))
        break
      }
      case 'br':
        out.push({ type: 'hardBreak' })
        break
      case 'checkbox':
        break
      default:
        if ('text' in tok && typeof tok.text === 'string') out.push(...textNodes(tok.text, all()))
    }
  }
  // ProseMirror rejects empty text nodes, and joins neighbours with the same marks.
  const merged: DocNode[] = []
  for (const n of out) {
    if (n.type === 'text' && !n.text) continue
    const prev = merged[merged.length - 1]
    if (prev?.type === 'text' && n.type === 'text' && JSON.stringify(prev.marks ?? []) === JSON.stringify(n.marks ?? [])) prev.text += n.text!
    else merged.push({ ...n })
  }
  return merged
}

function safeDecode(s: string) {
  try {
    return decodeURI(s)
  } catch {
    return s
  }
}

function para(content: DocNode[]): DocNode {
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
}

function listItemBlocks(item: Tokens.ListItem): DocNode[] {
  const blocks: DocNode[] = []
  for (const t of item.tokens) {
    if (t.type === 'text') blocks.push(para(inline((t as Tokens.Text).tokens ?? [{ type: 'text', raw: t.raw, text: (t as Tokens.Text).text } as Token])))
    else if (t.type === 'checkbox' || t.type === 'space') continue
    else blocks.push(...blocksFrom([t]))
  }
  if (!blocks.length || blocks[0].type !== 'paragraph') blocks.unshift({ type: 'paragraph' })
  return blocks
}

const CALLOUT_IN: Record<string, CalloutKind> = { NOTE: 'info', INFO: 'info', TIP: 'tip', HINT: 'tip', WARNING: 'warning', CAUTION: 'warning', DANGER: 'warning', IMPORTANT: 'important', SUCCESS: 'success', CHECK: 'success', DONE: 'success' }

const META = /^<!--\s*sonatelle\s+(\{[\s\S]*\})\s*-->\s*$/

function blocksFrom(tokens: Token[]): DocNode[] {
  const out: DocNode[] = []
  let pending: Record<string, unknown> | null = null
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    const start = out.length
    switch (tok.type) {
      case 'space':
        continue
      case 'heading': {
        const h = tok as Tokens.Heading
        out.push({ type: 'heading', attrs: { level: Math.min(3, h.depth) }, content: inline(h.tokens) })
        break
      }
      case 'paragraph': {
        // Images are blocks in the editor, so they split a paragraph around them.
        const toks = (tok as Tokens.Paragraph).tokens
        let run: Token[] = []
        const flush = () => {
          const c = inline(run)
          if (c.some((n) => n.type !== 'text' || (n.text ?? '').trim())) out.push(para(c))
          run = []
        }
        for (const t of toks) {
          const img = t.type === 'html' ? imgFromTag((t as Tokens.HTML).text) : null
          if (t.type === 'image') {
            flush()
            const im = t as Tokens.Image
            out.push({ type: 'image', attrs: { src: safeDecode(im.href), alt: decode(im.text) || null, title: im.title ? decode(im.title) : null, width: null, align: 'center' } })
          } else if (img) {
            flush()
            out.push(img)
          } else run.push(t)
        }
        flush()
        break
      }
      case 'blockMath':
        out.push({ type: 'blockMath', attrs: { latex: (tok as Tokens.Generic).text } })
        break
      case 'table': {
        const t = tok as Tokens.Table
        const cell = (type: string, c: Tokens.TableCell): DocNode => ({ type, content: [para(inline(c.tokens))] })
        out.push({
          type: 'table',
          content: [
            { type: 'tableRow', content: t.header.map((c) => cell('tableHeader', c)) },
            ...t.rows.map((row) => ({ type: 'tableRow', content: row.map((c) => cell('tableCell', c)) })),
          ],
        })
        break
      }
      case 'hr':
        out.push({ type: 'horizontalRule' })
        break
      case 'code': {
        const c = tok as Tokens.Code
        out.push({ type: 'codeBlock', attrs: { language: c.lang || null }, content: c.text ? [{ type: 'text', text: c.text }] : [] })
        break
      }
      case 'blockquote': {
        const q = tok as Tokens.Blockquote
        const alert = /^\[!(\w+)\][^\S\n]*(?:\n|$)/.exec(q.text)
        const kind = alert && CALLOUT_IN[alert[1].toUpperCase()]
        if (kind) {
          const inner = blocksFrom(lexer().lex(q.text.slice(alert[0].length)))
          out.push({ type: 'callout', attrs: { kind }, content: inner.length ? inner : [{ type: 'paragraph' }] })
        } else {
          const inner = blocksFrom(q.tokens)
          out.push({ type: 'blockquote', content: inner.length ? inner : [{ type: 'paragraph' }] })
        }
        break
      }
      case 'list': {
        const l = tok as Tokens.List
        const isTask = l.items.length > 0 && l.items.every((it) => it.task)
        if (isTask) {
          out.push({
            type: 'taskList',
            content: l.items.map((it) => ({ type: 'taskItem', attrs: { checked: !!it.checked }, content: listItemBlocks(it) })),
          })
        } else {
          out.push({
            type: l.ordered ? 'orderedList' : 'bulletList',
            ...(l.ordered ? { attrs: { start: typeof l.start === 'number' ? l.start : 1 } } : {}),
            content: l.items.map((it) => ({ type: 'listItem', content: listItemBlocks(it) })),
          })
        }
        break
      }
      case 'html': {
        const raw = (tok as Tokens.HTML).text.trim()
        const m = META.exec(raw)
        if (m) {
          try {
            pending = JSON.parse(m[1])
          } catch {
            /* a broken comment is just ignored */
          }
          continue
        }
        const d = /^<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?([\s\S]*)$/i.exec(raw)
        if (d) {
          // Everything up to the matching </details> is the body.
          let depth = 1
          const body: Token[] = []
          let rest = d[3].replace(/<\/details>\s*$/i, () => ((depth = 0), ''))
          if (rest.trim()) body.push(...lexer().lex(rest))
          if (depth) for (i++; depth > 0 && i < tokens.length; i++) {
            const t = tokens[i]
            if (t.type === 'html') {
              const h = (t as Tokens.HTML).text.trim()
              if (/^<details\b/i.test(h)) depth++
              if (/<\/details>\s*$/i.test(h)) {
                depth--
                if (!depth) {
                  rest = h.replace(/<\/details>\s*$/i, '')
                  if (rest.trim()) body.push(...lexer().lex(rest))
                  break
                }
              }
            }
            body.push(t)
          }
          const inner = blocksFrom(body)
          const summary = inline(lexer().inlineTokens(d[2]?.trim() ?? ''))
          out.push({
            type: 'details',
            attrs: { open: !!d[1] },
            content: [
              summary.length ? { type: 'detailsSummary', content: summary } : { type: 'detailsSummary' },
              { type: 'detailsContent', content: inner.length ? inner : [{ type: 'paragraph' }] },
            ],
          })
          break
        }
        const img = imgFromTag(raw)
        if (img) out.push(img)
        else if (!/^<!--[\s\S]*-->$/.test(raw) && raw) out.push(para(textNodes(raw, [])))
        break
      }
      case 'text': {
        // Loose text at block level (rare): treat as a paragraph.
        const t = tok as Tokens.Text
        out.push(para(inline(t.tokens ?? [], [])))
        break
      }
      default:
        // Anything else: keep the words as plain paragraphs.
        if ('raw' in tok && tok.raw.trim()) out.push(para(textNodes(tok.raw.trim(), [])))
    }
    if (pending && out.length > start) applyMeta(out, start, pending)
    pending = null
  }
  return out
}

/** Applies a <!-- sonatelle {...} --> comment to the block that follows it. */
function applyMeta(out: DocNode[], i: number, m: Record<string, unknown>) {
  const n = out[i]
  if (m.type === 'bookmark') {
    const link = n.type === 'paragraph' ? n.content?.find((c) => c.marks?.some((k) => k.type === 'link')) : undefined
    const href = link?.marks?.find((k) => k.type === 'link')?.attrs?.href
    if (href) out[i] = { type: 'bookmark', attrs: { url: href, title: toPlainText(n) || null, description: m.description ?? null, image: m.image ?? null } }
    return
  }
  const allowed: Record<string, string[]> = { image: ['width', 'align'], paragraph: ['textAlign'], heading: ['textAlign'] }
  const keys = allowed[n.type] ?? []
  for (const k of keys) if (k in m) n.attrs = { ...n.attrs, [k]: m[k] }
}

export function fromMarkdown(src: string): DocNode {
  const content = blocksFrom(lexer().lex(src.replace(/\r\n?/g, '\n')))
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

/* ------------------------------------------------------------------ */
/* Old notes                                                           */
/* ------------------------------------------------------------------ */

/**
 * Before Sonatelle had callouts, agents wrote them as quotes: a bold title
 * line, then the body. Returns the document with those turned into callouts,
 * or null when there is nothing to change. Real quotes are left alone.
 */
export function upgradeCallouts(doc: DocNode | null): DocNode | null {
  if (!doc?.content) return null
  let changed = false
  const walk = (nodes: DocNode[]): DocNode[] =>
    nodes.map((n) => {
      if (n.type === 'blockquote' && looksLikeCallout(n)) {
        changed = true
        return { type: 'callout', attrs: { kind: 'info' }, content: n.content }
      }
      return n.content && n.type !== 'blockquote' ? { ...n, content: walk(n.content) } : n
    })
  const content = walk(doc.content)
  return changed ? { ...doc, content } : null
}

function looksLikeCallout(q: DocNode) {
  const [first, ...rest] = q.content ?? []
  if (!first || first.type !== 'paragraph' || !rest.length || !first.content?.length) return false
  const text = first.content.filter((c) => c.type === 'text')
  return text.length === first.content.length && text.every((c) => c.marks?.some((m) => m.type === 'bold')) && toPlainText(first).trim().length <= 80
}
