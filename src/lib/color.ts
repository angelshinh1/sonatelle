/** Small colour helpers for the custom accent, so any choice stays readable. */

type RGB = [number, number, number]

export function parseHex(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB
}

const toHex = (c: RGB) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')

/** WCAG relative luminance. */
export function luminance([r, g, b]: RGB) {
  const f = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

export function contrast(a: RGB, b: RGB) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/**
 * CSS variables for an accent colour on a given page background:
 * --accent for fills, --accent-ink for text on those fills, --accent-text
 * for accent-coloured text (nudged until it reaches 4.5:1 on the page).
 */
export function accentVars(hex: string, bg: string, dark: boolean): Record<string, string> | null {
  const c = parseHex(hex)
  const page = parseHex(bg)
  if (!c || !page) return null
  const black: RGB = [20, 20, 20]
  const white: RGB = [255, 255, 255]
  const ink = contrast(c, white) >= contrast(c, black) ? '#ffffff' : '#141414'
  let text = c
  const toward = dark ? white : black
  for (let t = 0.05; contrast(text, page) < 4.5 && t <= 1; t += 0.05) text = mix(c, toward, t)
  return {
    '--accent': toHex(c),
    '--accent-ink': ink,
    '--accent-text': toHex(text),
    '--accent-soft': `rgba(${c.join(', ')}, ${dark ? 0.18 : 0.12})`,
    '--selection': `rgba(${c.join(', ')}, ${dark ? 0.32 : 0.2})`,
  }
}
