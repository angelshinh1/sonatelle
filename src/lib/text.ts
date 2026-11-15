const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const dateYearFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' })

/** "just now", "12 min ago", "yesterday", "Mar 4", "Mar 4, 2024". */
export function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.round((now - ts) / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return rtf.format(-m, 'minute')
  const h = Math.round(m / 60)
  if (h < 24) return rtf.format(-h, 'hour')
  const d = Math.round(h / 24)
  if (d < 7) return rtf.format(-d, 'day')
  const then = new Date(ts)
  return then.getFullYear() === new Date(now).getFullYear() ? dateFmt.format(then) : dateYearFmt.format(then)
}

export function fullDate(ts: number) {
  return fullFmt.format(new Date(ts))
}

export function wordCount(text: string) {
  const m = text.trim().match(/\S+/g)
  return m ? m.length : 0
}

export function snippet(text: string, max = 160) {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max).trimEnd() + '…' : t
}

export function plural(n: number, one: string, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`
}

/** Splits text around case-insensitive matches of q for <mark> rendering. */
export function splitMatch(text: string, q: string): { t: string; hit: boolean }[] {
  if (!q) return [{ t: text, hit: false }]
  const lower = text.toLowerCase()
  const needle = q.toLowerCase()
  const out: { t: string; hit: boolean }[] = []
  let i = 0
  while (i < text.length) {
    const j = lower.indexOf(needle, i)
    if (j === -1) {
      out.push({ t: text.slice(i), hit: false })
      break
    }
    if (j > i) out.push({ t: text.slice(i, j), hit: false })
    out.push({ t: text.slice(j, j + needle.length), hit: true })
    i = j + needle.length
  }
  return out
}

/** A window of text centred on the first match, for search results. */
export function matchWindow(text: string, q: string, span = 110) {
  const flat = text.replace(/\s+/g, ' ')
  const i = q ? flat.toLowerCase().indexOf(q.toLowerCase()) : -1
  if (i < 0) return snippet(flat, span)
  const start = Math.max(0, i - 40)
  return (start > 0 ? '…' : '') + flat.slice(start, start + span).trim() + (start + span < flat.length ? '…' : '')
}
