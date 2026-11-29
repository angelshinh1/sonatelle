import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/react'

interface Heading {
  level: number
  text: string
  el: HTMLElement
}

/** Notion-style page outline: short lines on the right, a list of headings on hover. */
export function Outline({ editor }: { editor: Editor | null }) {
  const [heads, setHeads] = useState<Heading[]>([])
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (!editor) return
    const read = () =>
      !editor.isDestroyed &&
      setHeads(
        [...editor.view.dom.querySelectorAll<HTMLElement>('h1, h2, h3')]
          .filter((el) => el.textContent?.trim())
          .map((el) => ({ level: Number(el.tagName[1]), text: el.textContent!.trim(), el })),
      )
    read()
    editor.on('update', read)
    return () => {
      editor.off('update', read)
    }
  }, [editor])

  // Highlight the last heading that has scrolled past the top of the page.
  useEffect(() => {
    const scroller = editor && !editor.isDestroyed ? editor.view.dom.closest('.pane-scroll') : null
    if (!scroller || !heads.length) return
    const onScroll = () => {
      const top = scroller.getBoundingClientRect().top + 120
      let i = 0
      heads.forEach((h, j) => {
        if (h.el.getBoundingClientRect().top <= top) i = j
      })
      setActive(i)
    }
    onScroll()
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => scroller.removeEventListener('scroll', onScroll)
  }, [editor, heads])

  if (heads.length < 2) return null
  const jump = (h: Heading) => h.el.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return (
    <nav className="outline" aria-label="On this page">
      <div className="outline-lines">
        {heads.map((h, i) => (
          <span key={i} className={`l${h.level}${i === active ? ' on' : ''}`} />
        ))}
      </div>
      <div className="outline-list">
        {heads.map((h, i) => (
          <button key={i} className={`l${h.level}${i === active ? ' on' : ''}`} onClick={() => jump(h)}>
            {h.text}
          </button>
        ))}
      </div>
    </nav>
  )
}
