import { useLibrary, TAG_PALETTE } from '../data'
import { useStore } from '../store'
import * as act from '../actions'
import { plural } from '../lib/text'
import { MenuButton } from './Menu'
import { NoteCard } from './ProjectView'
import { chipStyle } from './Tags'
import * as I from './Icons'

/** Every live note with one tag. */
export function TagView({ name }: { name: string }) {
  const lib = useLibrary()
  const set = useStore((s) => s.set)
  const info = lib.tags.get(name.toLowerCase())
  const notes = lib.live.filter((n) => n.tags.some((t) => t.toLowerCase() === name.toLowerCase()))
  const label = info?.name ?? name
  return (
    <main className="pane">
      <div className="pane-bar">
        <button className="icon-btn only-narrow" aria-label="Open library" onClick={() => set({ navOpen: true })}>
          <I.Menu size={18} />
        </button>
        <nav className="bar-crumbs" aria-label="Location">
          <span className="crumb-here">Tags</span>
        </nav>
        <span className="spacer" />
        <MenuButton
          label="Tag colour"
          icon={<I.Palette size={17} />}
          items={TAG_PALETTE.map((c) => ({
            label: c,
            icon: <span className="menu-swatch" style={{ background: c }} />,
            active: info?.color === c,
            onSelect: () => act.setTagColor(label, c),
          }))}
        />
      </div>
      <div className="pane-scroll">
        <article className="sheet project-sheet">
          <div className="crumbs">Tag</div>
          <h1 className="title-input tag-title">
            <span className="tag-hash" style={chipStyle(info?.color ?? TAG_PALETTE[8])}>
              #
            </span>
            {label}
          </h1>
          <div className="doc-meta">{plural(notes.length, 'note')}</div>
          <section className="p-section">
            {notes.length ? (
              <div className="p-list">
                {notes.map((n) => (
                  <NoteCard key={n.id} n={n} showProject />
                ))}
              </div>
            ) : (
              <p className="p-empty">No notes have this tag any more.</p>
            )}
          </section>
        </article>
      </div>
    </main>
  )
}
