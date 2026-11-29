import { describe, expect, it } from 'vitest'
import { fromMarkdown, noteLinks, toMarkdown, toPlainText, upgradeCallouts, type DocNode } from '../shared/markdown.ts'

const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content })
const p = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content })
const t = (text: string, ...marks: DocNode['marks'] & object): DocNode => (marks.length ? { type: 'text', text, marks } : { type: 'text', text })

/** JSON -> Markdown -> JSON must give back the same document. */
function roundTrip(d: DocNode) {
  const md = toMarkdown(d)
  expect(fromMarkdown(md)).toEqual(d)
  return md
}

describe('paragraphs never turn into quotes', () => {
  it('escapes text that starts like a block marker', () => {
    for (const s of ['> not a quote', '# not a heading', '- not a list', '1. not a list', '+ plus', '    four spaces']) {
      const md = roundTrip(doc(p(t(s))))
      expect(md.startsWith('>')).toBe(false)
    }
  })

  it('writes only real quotes with ">"', () => {
    const md = roundTrip(doc(p(t('Normal')), { type: 'blockquote', content: [p(t('Quoted'))] }, p(t('Normal again'))))
    expect(md).toBe('Normal\n\n> Quoted\n\nNormal again\n')
  })

  it('keeps special characters literal', () => {
    roundTrip(doc(p(t('a & b < c > d "q" $5 and $6 <u>not html</u> ==x== \\ * _'))))
  })
})

describe('marks', () => {
  it('round-trips underline, sub, sup, colour, size and coloured highlight', () => {
    roundTrip(
      doc(
        p(
          t('under', { type: 'underline' }),
          t(' H'),
          t('2', { type: 'subscript' }),
          t('O x'),
          t('2', { type: 'superscript' }),
          t(' '),
          t('red', { type: 'textStyle', attrs: { color: '#e03e3e', fontSize: null } }),
          t(' '),
          t('big', { type: 'textStyle', attrs: { color: null, fontSize: '24px' } }),
          t(' '),
          t('green', { type: 'highlight', attrs: { color: '#dbeddb' } }),
          t(' '),
          t('plain mark', { type: 'highlight' }),
          t(' '),
          t('bold link', { type: 'link', attrs: { href: 'https://example.com/a b' } }, { type: 'bold' }),
        ),
      ),
    )
  })

  it('reads inline HTML written by hand', () => {
    const d = fromMarkdown('<span style="color: blue; font-size: 18px">x</span> <mark style="background: yellow">y</mark>')
    expect(d.content![0].content![0].marks).toEqual([{ type: 'textStyle', attrs: { color: 'blue', fontSize: '18px' } }])
    expect(d.content![0].content![2].marks).toEqual([{ type: 'highlight', attrs: { color: 'yellow' } }])
  })
})

describe('math', () => {
  it('round-trips inline and block LaTeX', () => {
    const md = roundTrip(
      doc(
        p(t('The quadratic formula is '), { type: 'inlineMath', attrs: { latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}' } }, t('.')),
        { type: 'blockMath', attrs: { latex: '\\int_0^1 x^2\\,dx = \\frac{1}{3}' } },
      ),
    )
    expect(md).toContain('$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$')
    expect(md).toContain('$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$')
  })

  it('reads $$ on one line and leaves prices alone', () => {
    expect(fromMarkdown('$$a_1 + b_2$$').content).toEqual([{ type: 'blockMath', attrs: { latex: 'a_1 + b_2' } }])
    expect(toPlainText(fromMarkdown('It costs $5 and $6 today'))).toBe('It costs $5 and $6 today')
  })
})

describe('blocks', () => {
  it('round-trips callouts of every kind', () => {
    for (const kind of ['info', 'tip', 'warning', 'important', 'success']) {
      roundTrip(doc({ type: 'callout', attrs: { kind }, content: [p(t('Heads up')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('one'))] }] }] }))
    }
    expect(fromMarkdown('> [!CAUTION]\n> Careful').content![0]).toEqual({ type: 'callout', attrs: { kind: 'warning' }, content: [p(t('Careful'))] })
  })

  it('round-trips collapsible sections, nested too', () => {
    const inner = { type: 'details', attrs: { open: false }, content: [{ type: 'detailsSummary', content: [t('Inner')] }, { type: 'detailsContent', content: [p(t('deep'))] }] }
    roundTrip(
      doc(
        {
          type: 'details',
          attrs: { open: true },
          content: [{ type: 'detailsSummary', content: [t('More '), t('here', { type: 'bold' })] }, { type: 'detailsContent', content: [p(t('Hidden')), inner] }],
        },
        p(t('After')),
      ),
    )
  })

  it('round-trips image size, alignment and caption', () => {
    roundTrip(doc({ type: 'image', attrs: { src: './api/files/abc.png', alt: 'A cat', title: 'My cat, asleep', width: 420, align: 'left' } }))
    roundTrip(doc({ type: 'image', attrs: { src: './api/files/abc.png', alt: null, title: null, width: null, align: 'center' } }))
    const md = toMarkdown(doc({ type: 'image', attrs: { src: 'x.png', alt: 'a', title: null, width: 300, align: 'wide' } }))
    expect(md).toBe('<!-- sonatelle {"width":300,"align":"wide"} -->\n![a](x.png)\n')
  })

  it('reads <img> tags', () => {
    expect(fromMarkdown('<img src="a.png" alt="b" width="200" data-align="right">').content![0]).toEqual({
      type: 'image',
      attrs: { src: 'a.png', alt: 'b', title: null, width: 200, align: 'right' },
    })
  })

  it('round-trips text alignment', () => {
    roundTrip(doc({ type: 'paragraph', attrs: { textAlign: 'center' }, content: [t('Centred')] }, { type: 'heading', attrs: { level: 2, textAlign: 'right' }, content: [t('Right')] }))
  })

  it('round-trips bookmarks', () => {
    roundTrip(doc({ type: 'bookmark', attrs: { url: 'https://example.com/', title: 'Example', description: 'A site', image: 'https://example.com/i.png' } }))
  })

  it('round-trips code with backticks and tables', () => {
    roundTrip(doc({ type: 'codeBlock', attrs: { language: 'md' }, content: [t('```js\nx\n```')] }))
    roundTrip(
      doc({
        type: 'table',
        content: [
          { type: 'tableRow', content: [{ type: 'tableHeader', content: [p(t('A'))] }, { type: 'tableHeader', content: [p(t('B'))] }] },
          { type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('1 | 2'))] }, { type: 'tableCell', content: [p(t('x'))] }] },
        ],
      }),
    )
  })

  it('round-trips nested lists and checklists', () => {
    roundTrip(
      doc(
        { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('a')), { type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [p(t('b'))] }] }] }] },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(t('done')), { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p(t('sub'))] }] }] }] },
      ),
    )
  })
})

describe('note links', () => {
  it('finds links to other notes', () => {
    const d = fromMarkdown('See [Other](sonatelle:note/abc-1) and [web](https://x.y).')
    expect([...noteLinks(d)]).toEqual(['abc-1'])
    expect(toMarkdown(d)).toBe('See [Other](sonatelle:note/abc-1) and [web](https://x.y).\n')
  })
})

describe('old callouts', () => {
  it('turns agent-written "> **Title**" quotes into callouts and leaves real quotes alone', () => {
    const d = fromMarkdown('> **Exam scope**\n>\n> Not in the exam.\n\n> To be or not to be.\n\n> **Bold start** of a long quote in one paragraph.')
    const up = upgradeCallouts(d)!
    expect(up.content!.map((n) => n.type)).toEqual(['callout', 'blockquote', 'blockquote'])
    expect(upgradeCallouts(fromMarkdown('> just a quote'))).toBeNull()
  })
})
