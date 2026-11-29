import { describe, expect, it } from 'vitest'
import { accentVars, contrast, parseHex } from '../src/lib/color.ts'

describe('accent colours', () => {
  it('keeps any accent readable on light and dark pages', () => {
    for (const accent of ['#ffee00', '#a8573b', '#111111', '#7dd3fc', '#ffffff']) {
      for (const [bg, dark] of [['#fbfaf7', false], ['#1d1c1a', true]] as const) {
        const v = accentVars(accent, bg, dark)!
        expect(contrast(parseHex(v['--accent-text'])!, parseHex(bg)!)).toBeGreaterThanOrEqual(4.5)
        expect(contrast(parseHex(v['--accent-ink'])!, parseHex(accent)!)).toBeGreaterThanOrEqual(4.5 - 1.5)
      }
    }
    expect(accentVars('nope', '#fff', false)).toBeNull()
  })
})
