import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }

function Base({ size = 16, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  )
}

export const Search = (p: P) => (
  <Base {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.2-4.2" />
  </Base>
)
export const Plus = (p: P) => (
  <Base {...p}>
    <path d="M12 5v14M5 12h14" />
  </Base>
)
export const Star = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Base {...p} fill={filled ? 'currentColor' : 'none'}>
    <path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" />
  </Base>
)
/** A guitar pick, Sonatelle's mark for "important". */
export const Pick = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Base {...p} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 21c-1.6 0-7.5-7.6-7.5-12.2C4.5 5 8 3.5 12 3.5s7.5 1.5 7.5 5.3C19.5 13.4 13.6 21 12 21Z" />
  </Base>
)
export const Notes = (p: P) => (
  <Base {...p}>
    <path d="M7 3.5h7.5L19 8v12.5H7z" />
    <path d="M14.5 3.5V8H19M10 12.5h6M10 16h4" />
  </Base>
)
export const Inbox = (p: P) => (
  <Base {...p}>
    <path d="M4 13.5 6.5 5h11l2.5 8.5V19H4z" />
    <path d="M4 13.5h4.5l1 2h5l1-2H20" />
  </Base>
)
export const Trash = (p: P) => (
  <Base {...p}>
    <path d="M4.5 7h15M10 7V4.5h4V7M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5" />
  </Base>
)
export const Folder = ({ open, ...p }: P & { open?: boolean }) =>
  open ? (
    <Base {...p}>
      <path d="M3.5 18.5V6h6l2 2h7v3" />
      <path d="M3.5 18.5 6 11h15l-2.5 7.5z" />
    </Base>
  ) : (
    <Base {...p}>
      <path d="M3.5 18.5V6h6l2 2h9v10.5z" />
    </Base>
  )
export const Chevron = (p: P) => (
  <Base {...p}>
    <path d="m9.5 6.5 5.5 5.5-5.5 5.5" />
  </Base>
)
export const More = (p: P) => (
  <Base {...p} strokeWidth={2.4}>
    <path d="M6 12h.01M12 12h.01M18 12h.01" />
  </Base>
)
export const Settings = (p: P) => (
  <Base {...p}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </Base>
)
export const Sun = (p: P) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
  </Base>
)
export const Moon = (p: P) => (
  <Base {...p}>
    <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" />
  </Base>
)
export const Monitor = (p: P) => (
  <Base {...p}>
    <rect x="3.5" y="4.5" width="17" height="11.5" rx="1.5" />
    <path d="M9 20h6M12 16v4" />
  </Base>
)
export const Menu = (p: P) => (
  <Base {...p}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Base>
)
export const Expand = (p: P) => (
  <Base {...p}>
    <path d="M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5 14 10M4.5 19.5 10 14" />
  </Base>
)
export const Collapse = (p: P) => (
  <Base {...p}>
    <path d="M19.5 9.5h-5v-5M4.5 14.5h5v5M14.5 9.5 20 4M9.5 14.5 4 20" />
  </Base>
)
export const ArrowLeft = (p: P) => (
  <Base {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Base>
)
export const Restore = (p: P) => (
  <Base {...p}>
    <path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5" />
    <path d="M4 4v4.5h4.5" />
  </Base>
)
export const Move = (p: P) => (
  <Base {...p}>
    <path d="M3.5 18.5V6h6l2 2h9v10.5z" />
    <path d="M10 13.5h6M13.5 11l2.5 2.5-2.5 2.5" />
  </Base>
)
export const Edit = (p: P) => (
  <Base {...p}>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="m13.5 6.5 4 4" />
  </Base>
)
export const FolderPlus = (p: P) => (
  <Base {...p}>
    <path d="M3.5 18.5V6h6l2 2h9v10.5z" />
    <path d="M12 11v5M9.5 13.5h5" />
  </Base>
)
export const Download = (p: P) => (
  <Base {...p}>
    <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
  </Base>
)
export const Upload = (p: P) => (
  <Base {...p}>
    <path d="M12 16V5M7 9.5l5-5 5 5M5 20h14" />
  </Base>
)
export const Close = (p: P) => (
  <Base {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Base>
)
export const Link = (p: P) => (
  <Base {...p}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Base>
)
export const Clock = (p: P) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Base>
)
export const Table = (p: P) => (
  <Base {...p}>
    <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
    <path d="M3.5 10h17M3.5 14.5h17M10 5v14" />
  </Base>
)
export const Image = (p: P) => (
  <Base {...p}>
    <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m4 17 5-4.5 3.5 3 3-2.5 4.5 4" />
  </Base>
)
export const Grip = (p: P) => (
  <Base {...p} fill="currentColor" stroke="none">
    <circle cx="9" cy="6" r="1.5" />
    <circle cx="15" cy="6" r="1.5" />
    <circle cx="9" cy="12" r="1.5" />
    <circle cx="15" cy="12" r="1.5" />
    <circle cx="9" cy="18" r="1.5" />
    <circle cx="15" cy="18" r="1.5" />
  </Base>
)
export const Text = (p: P) => (
  <Base {...p}>
    <path d="M5 6h14M12 6v13" />
  </Base>
)
export const H1 = (p: P) => (
  <Base {...p}>
    <path d="M4 6v12M12 6v12M4 12h8M17 10l3-2v10" />
  </Base>
)
export const H2 = (p: P) => (
  <Base {...p}>
    <path d="M4 6v12M12 6v12M4 12h8M16 10.5a2.3 2.3 0 0 1 4.5.7c0 1.6-4.5 4-4.5 6.8h4.6" />
  </Base>
)
export const H3 = (p: P) => (
  <Base {...p}>
    <path d="M4 6v12M12 6v12M4 12h8M16.2 9.2a2.2 2.2 0 1 1 2 3.3 2.3 2.3 0 1 1-2 3.6" />
  </Base>
)
export const List = (p: P) => (
  <Base {...p}>
    <path d="M10 6h10M10 12h10M10 18h10" />
    <circle cx="5" cy="6" r="1" fill="currentColor" />
    <circle cx="5" cy="12" r="1" fill="currentColor" />
    <circle cx="5" cy="18" r="1" fill="currentColor" />
  </Base>
)
export const ListOrdered = (p: P) => (
  <Base {...p}>
    <path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 14.2a1.3 1.3 0 0 1 2.5.4c0 .9-2.5 1.8-2.5 3.4h2.6" />
  </Base>
)
export const Check = (p: P) => (
  <Base {...p}>
    <path d="m5 12.5 4.2 4.2L19 7" />
  </Base>
)
export const Todo = (p: P) => (
  <Base {...p}>
    <rect x="4" y="4" width="16" height="16" rx="3.5" />
    <path d="m8.5 12.2 2.4 2.4 4.6-5" />
  </Base>
)
export const Quote = (p: P) => (
  <Base {...p}>
    <path d="M6 5v14M10 8h9M10 12h9M10 16h6" />
  </Base>
)
export const Callout = (p: P) => (
  <Base {...p}>
    <rect x="3.5" y="5" width="17" height="14" rx="3" />
    <path d="M8 10h8M8 14h5" />
  </Base>
)
export const Code = (p: P) => (
  <Base {...p}>
    <path d="m9 7-5 5 5 5M15 7l5 5-5 5" />
  </Base>
)
export const Divider = (p: P) => (
  <Base {...p}>
    <path d="M4 12h16" />
    <path d="M8 6h8M8 18h8" opacity="0.4" />
  </Base>
)
export const Sigma = (p: P) => (
  <Base {...p}>
    <path d="M17 5H7l5.5 7L7 19h10" />
  </Base>
)
export const Toggle = (p: P) => (
  <Base {...p}>
    <path d="m6 8 3 3-3 3M12 9h8M12 13h6M12 17h5" />
  </Base>
)
export const Copy = (p: P) => (
  <Base {...p}>
    <rect x="8" y="8" width="12" height="12" rx="2.5" />
    <path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" />
  </Base>
)
export const ArrowUp = (p: P) => (
  <Base {...p}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Base>
)
export const ArrowDown = (p: P) => (
  <Base {...p}>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </Base>
)
export const Bold = (p: P) => (
  <Base {...p} strokeWidth={2.2}>
    <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />
  </Base>
)
export const Italic = (p: P) => (
  <Base {...p}>
    <path d="M14 5h-4M14 19h-4M14 5l-4 14" transform="translate(1 0)" />
  </Base>
)
export const Underline = (p: P) => (
  <Base {...p}>
    <path d="M7 5v6a5 5 0 0 0 10 0V5M5 20h14" />
  </Base>
)
export const Strike = (p: P) => (
  <Base {...p}>
    <path d="M4 12h16M16.5 7.5C16 5.9 14.3 5 12 5 9.2 5 7.5 6.4 7.5 8.2c0 1.5.9 2.4 2.5 3M8 16.5c.6 1.6 2.3 2.5 4.4 2.5 2.8 0 4.6-1.4 4.6-3.3 0-.7-.2-1.3-.6-1.7" />
  </Base>
)
export const Color = (p: P) => (
  <Base {...p}>
    <path d="m7 16 5-11 5 11M8.8 12h6.4" />
  </Base>
)
export const AlignLeft = (p: P) => (
  <Base {...p}>
    <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />
  </Base>
)
export const AlignCenter = (p: P) => (
  <Base {...p}>
    <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />
  </Base>
)
export const AlignRight = (p: P) => (
  <Base {...p}>
    <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />
  </Base>
)
export const AlignWide = (p: P) => (
  <Base {...p}>
    <path d="M3 7h18v10H3zM7 4h10M7 20h10" />
  </Base>
)
export const Eraser = (p: P) => (
  <Base {...p}>
    <path d="m15 5 4 4-9 9H6l-2-2 11-11zM14 18h6" />
  </Base>
)
export const Tag = (p: P) => (
  <Base {...p}>
    <path d="M4 12.6V5.5A1.5 1.5 0 0 1 5.5 4h7.1l7.4 7.4-8.6 8.6z" />
    <circle cx="8.5" cy="8.5" r="1.3" />
  </Base>
)
export const Bookmark = (p: P) => (
  <Base {...p}>
    <path d="M7 4h10v16l-5-3.5L7 20z" />
  </Base>
)
export const Eye = (p: P) => (
  <Base {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </Base>
)
export const Keyboard = (p: P) => (
  <Base {...p}>
    <rect x="3" y="6" width="18" height="12" rx="2.5" />
    <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
  </Base>
)
export const Palette = (p: P) => (
  <Base {...p}>
    <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.2-1.6-1.2-2.8 0-1 .8-1.7 1.8-1.7h2.2a3.9 3.9 0 0 0 3.9-3.9C20.5 6.6 16.7 3.5 12 3.5z" />
    <circle cx="7.8" cy="11" r="1" fill="currentColor" />
    <circle cx="10.5" cy="7.6" r="1" fill="currentColor" />
    <circle cx="14.8" cy="7.8" r="1" fill="currentColor" />
  </Base>
)
export const Database = (p: P) => (
  <Base {...p}>
    <ellipse cx="12" cy="6" rx="7" ry="2.5" />
    <path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" />
  </Base>
)
export const Hash = (p: P) => (
  <Base {...p}>
    <path d="M9 4 7 20M17 4l-2 16M4.5 9h16M3.5 15h16" />
  </Base>
)
export const Recent = Clock
export const PanelLeft = (p: P) => (
  <Base {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
    <path d="M9.5 4.5v15" />
  </Base>
)
export const Info = (p: P) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8h.01" />
  </Base>
)
export const Bulb = (p: P) => (
  <Base {...p}>
    <path d="M9 17.5h6M10 20.5h4M12 3.5a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-.6c0-.8.4-1.5 1-2A6 6 0 0 0 12 3.5z" />
  </Base>
)
export const Warning = (p: P) => (
  <Base {...p}>
    <path d="M10.3 4.6 3 17.5a2 2 0 0 0 1.7 3h14.6a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0zM12 10v4M12 17h.01" />
  </Base>
)
export const Spark = (p: P) => (
  <Base {...p}>
    <path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4M6 6l2.6 2.6M15.4 15.4 18 18M18 6l-2.6 2.6M8.6 15.4 6 18" />
  </Base>
)
export const CheckCircle = (p: P) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="m8.3 12.3 2.5 2.5 4.9-5.3" />
  </Base>
)
export const Sub = (p: P) => (
  <Base {...p}>
    <path d="m4 6 8 10M12 6l-8 10M16.5 15.2a1.4 1.4 0 0 1 2.7.4c0 1-2.7 2-2.7 3.9h2.9" />
  </Base>
)
export const Sup = (p: P) => (
  <Base {...p}>
    <path d="m4 8 8 10M12 8l-8 10M16.5 4.7a1.4 1.4 0 0 1 2.7.4c0 1-2.7 2-2.7 3.9h2.9" />
  </Base>
)
