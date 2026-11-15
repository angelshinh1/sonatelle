/**
 * Markdown <-> editor document conversion.
 *
 * The editor (TipTap / ProseMirror) stores notes as a JSON tree. Agents, the
 * git mirror and "copy as Markdown" all speak Markdown, so this module turns
 * one into the other. It covers what the editor can produce: headings,
 * paragraphs, bullet / ordered / task lists, quotes, code blocks, dividers,
 * and bold / italic / strike / code / highlight / link marks.
 */
import { Lexer, type Token, type Tokens } from 'marked'

export interface DocNode {
  type: string
  attrs?: Record<string, unknown>
  content?: DocNode[]
  text?: string
  marks?: { type: string; attrs?: Record<string, unknown> }[]
}

type Mark = NonNullable<DocNode['marks']>[number]

export const emptyDoc = (): DocNode => ({ type: 'doc', content: [{ type: 'paragraph' }] })

/* ------------------------------------------------------------------ */
/* Plain text                                                          */
/* ------------------------------------------------------------------ */

const BLOCKS = new Set(['doc', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'listItem', 'taskItem', 'table'])

/** Plain text of a document, one block per line. Used for search and previews. */
export function toPlainText(node: DocNode | null | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  const parts = (node.content ?? []).map(toPlainText)
  if (node.type === 'tableRow') return parts.join('  ')
  return BLOCKS.has(node.type) ? parts.join('\n') : parts.join('')
}

/* ------------------------------------------------------------------ */
/* Document -> Markdown                                                */
/* ------------------------------------------------------------------ */

function escapeText(s: string) {
  return s.replace(/([\\`*_~[\]])/g, '\\$1').replace(/==/g, '\\=\\=')
}

function inlineMd(nodes: DocNode[] = []): string {
  let out = ''
  for (const n of nodes) {
    if (n.type === 'hardBreak') {
      out += '  \n'
      continue
    }
    if (n.type !== 'text') continue
    const marks = n.marks ?? []
    const has = (t: string) => marks.find((m) => m.type === t)
    let s = has('code') ? '`' + (n.text ?? '').replace(/`/g, '\\`') + '`' : escapeText(n.text ?? '')
    if (has('bold')) s = `**${s}**`
    if (has('italic')) s = `_${s}_`
    if (has('strike')) s = `~~${s}~~`
    if (has('highlight')) s = `==${s}==`
    const link = has('link')
    if (link) s = `[${s}](${String(link.attrs?.href ?? '')})`
    out += s
  }
  return out
}

function indent(text: string, pad: string) {
  return text
    .split('\n')
    .map((l, i) => (i === 0 || l === '' ? l : pad + l))
    .join('\n')
}

function blockMd(n: DocNode): string {
  switch (n.type) {
    case 'paragraph':
      return inlineMd(n.content)
    case 'heading':
      return '#'.repeat(Number(n.attrs?.level ?? 1)) + ' ' + inlineMd(n.content)
    case 'horizontalRule':
      return '---'
    case 'image': {
      const a = n.attrs ?? {}
      return `![${String(a.alt ?? '').replace(/[[\]]/g, '')}](${String(a.src ?? '')}${a.title ? ` "${String(a.title).replace(/"/g, '')}"` : ''})`
    }
    case 'table': {
      const rows = (n.content ?? []).map((row) =>
        (row.content ?? []).map((cell) => blocksMd(cell.content, true).replace(/\n/g, ' ').replace(/\|/g, '\\|').trim()),
      )
      if (!rows.length) return ''
      const cols = Math.max(...rows.map((r) => r.length))
      const line = (cells: string[]) => '| ' + Array.from({ length: cols }, (_, i) => cells[i] ?? '').join(' | ') + ' |'
      return [line(rows[0]), '| ' + Array(cols).fill('---').join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n')
    }
    case 'codeBlock':
      return '```' + String(n.attrs?.language ?? '') + '\n' + toPlainText(n) + '\n```'
    case 'blockquote':
      return blocksMd(n.content)
        .split('\n')
        .map((l) => (l ? '> ' + l : '>'))
        .join('\n')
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

function blocksMd(nodes: DocNode[] = [], tight = false): string {
  return nodes.map(blockMd).join(tight ? '\n' : '\n\n')
}

export function toMarkdown(doc: DocNode | null | undefined): string {
  if (!doc) return ''
  return blocksMd(doc.content).replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

/* ------------------------------------------------------------------ */
/* Markdown -> Document                                                */
/* ------------------------------------------------------------------ */

function textNodes(text: string, marks: Mark[]): DocNode[] {
  // ==highlight== isn't standard Markdown, so split it out by hand.
  const out: DocNode[] = []
  const parts = text.split(/(==[^=\n]+==)/g)
  for (const part of parts) {
    if (!part) continue
    const hi = /^==([^=\n]+)==$/.exec(part)
    const t = hi ? hi[1] : part
    const m = hi ? [...marks, { type: 'highlight' }] : marks
    out.push(m.length ? { type: 'text', text: t, marks: m } : { type: 'text', text: t })
  }
  return out
}

function inline(tokens: Token[] = [], marks: Mark[] = []): DocNode[] {
  const out: DocNode[] = []
  for (const tok of tokens) {
    switch (tok.type) {
      case 'text': {
        const t = tok as Tokens.Text
        if (t.tokens?.length) out.push(...inline(t.tokens, marks))
        else out.push(...textNodes(t.text, marks))
        break
      }
      case 'escape':
        out.push(...textNodes((tok as Tokens.Escape).text, marks))
        break
      case 'strong':
        out.push(...inline((tok as Tokens.Strong).tokens, [...marks, { type: 'bold' }]))
        break
      case 'em':
        out.push(...inline((tok as Tokens.Em).tokens, [...marks, { type: 'italic' }]))
        break
      case 'del':
        out.push(...inline((tok as Tokens.Del).tokens, [...marks, { type: 'strike' }]))
        break
      case 'codespan':
        out.push({ type: 'text', text: (tok as Tokens.Codespan).text, marks: [...marks, { type: 'code' }] })
        break
      case 'link': {
        const l = tok as Tokens.Link
        out.push(...inline(l.tokens, [...marks, { type: 'link', attrs: { href: l.href } }]))
        break
      }
      case 'br':
        out.push({ type: 'hardBreak' })
        break
      case 'checkbox':
        break
      default:
        if ('text' in tok && typeof tok.text === 'string') out.push(...textNodes(tok.text, marks))
    }
  }
  // Merge empty results away; ProseMirror rejects empty text nodes.
  return out.filter((n) => n.type !== 'text' || (n.text ?? '') !== '')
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

function blocksFrom(tokens: Token[]): DocNode[] {
  const out: DocNode[] = []
  for (const tok of tokens) {
    switch (tok.type) {
      case 'space':
        break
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
          if (t.type === 'image') {
            flush()
            const im = t as Tokens.Image
            out.push({ type: 'image', attrs: { src: im.href, alt: im.text || null, title: im.title || null } })
          } else run.push(t)
        }
        flush()
        break
      }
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
        const inner = blocksFrom((tok as Tokens.Blockquote).tokens)
        out.push({ type: 'blockquote', content: inner.length ? inner : [{ type: 'paragraph' }] })
        break
      }
      case 'list': {
        const l = tok as Tokens.List
        const isTask = l.items.length > 0 && l.items.every((i) => i.task)
        if (isTask) {
          out.push({
            type: 'taskList',
            content: l.items.map((i) => ({ type: 'taskItem', attrs: { checked: !!i.checked }, content: listItemBlocks(i) })),
          })
        } else {
          out.push({
            type: l.ordered ? 'orderedList' : 'bulletList',
            ...(l.ordered ? { attrs: { start: typeof l.start === 'number' ? l.start : 1 } } : {}),
            content: l.items.map((i) => ({ type: 'listItem', content: listItemBlocks(i) })),
          })
        }
        break
      }
      case 'text': {
        // Loose text at block level (rare): treat as a paragraph.
        const t = tok as Tokens.Text
        out.push(para(inline(t.tokens ?? [], [])))
        break
      }
      default:
        // Tables, raw HTML and anything else: keep the words as plain paragraphs.
        if ('raw' in tok && tok.raw.trim()) out.push(para(textNodes(tok.raw.trim(), [])))
    }
  }
  return out
}

export function fromMarkdown(md: string): DocNode {
  const tokens = new Lexer({ gfm: true }).lex(md.replace(/\r\n?/g, '\n'))
  const content = blocksFrom(tokens)
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}
