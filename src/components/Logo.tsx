import { useId } from 'react'
import { HORSE_DETAILED, MARK_CUTS, MARK_FILL, MARK_MANE } from './horse-art'

/*
 * Sonatelle's horse, drawn in ink. Every line is a tapered brush stroke,
 * thick in the middle and thin at the ends, so it reads hand drawn. The mane
 * is six strands swept back like strings. One colour (currentColor), so it
 * follows light and dark themes.
 *
 * Two forms of the same drawing:
 *   HorseIllustration  the full line drawing, for large spots
 *   Logo               a solid mark for small sizes (sidebar, browser tab)
 */

export function Logo({ size = 40, className, title = 'Sonatelle' }: { size?: number; className?: string; title?: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 240 240" role="img" aria-label={title}>
      <defs>
        <mask id={`${id}-m`}>
          <rect width="240" height="240" fill="#fff" />
          <path d={MARK_CUTS} fill="#000" />
        </mask>
        <clipPath id={`${id}-c`}>
          <circle cx="120" cy="120" r="118" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}-c)`} fill="currentColor">
        <path d={MARK_FILL} mask={`url(#${id}-m)`} />
        <path d={MARK_MANE} />
      </g>
    </svg>
  )
}

export function HorseIllustration({ className, size = 220 }: { className?: string; size?: number }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 240 240" role="img" aria-label="An ink drawing of a horse">
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.68" stopColor="#fff" />
          <stop offset="0.98" stopColor="#000" />
        </linearGradient>
        <mask id={`${id}-f`}>
          <rect width="240" height="240" fill={`url(#${id}-g)`} />
        </mask>
      </defs>
      <path d={HORSE_DETAILED} fill="currentColor" mask={`url(#${id}-f)`} />
    </svg>
  )
}
