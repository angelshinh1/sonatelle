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
