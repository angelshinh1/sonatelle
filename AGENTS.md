# Sonatelle: notes for agents

A self-hosted notes app: React + TipTap editor in the browser, a Node server (Hono, SQLite, optional
Redis) and an MCP endpoint for AI agents. README.md explains features and hosting; ARCHITECTURE.md
explains consistency, failure and agent models. This file is how to work on the code safely, and what
has been done.

## Commands

```bash
npm install
npm run dev          # API on 8787 (restarts on server/ and shared/ changes) + Vite on 5173
npm test             # vitest: Markdown, server, migrations, MCP, colour
npm run typecheck    # browser and server tsconfigs
npm run build        # production web build into dist/
```

Run all three (test, typecheck, build) before calling anything done.

## Layout

| Path | What lives there |
| --- | --- |
| `server/` | Hono app, SQLite (`db.ts` has the migrations), service layer, MCP tools (`mcp.ts`), backups, mirror, link previews (`unfurl.ts`) |
| `shared/markdown.ts` | Editor JSON <-> Markdown. The JSON tree is canonical; Markdown is for agents, the git mirror and export |
| `src/editor/` | Editor extensions: block handle (desktop and touch), slash and `[[` menus, toolbars, image, callout, code, bookmark nodes, uploads |
| `src/components/` | Sidebar, note, project and tag views, dialogs, search, settings |
| `src/sync.ts` | Browser data layer: IndexedDB cache, offline outbox, live updates over SSE |
| `src/styles/tokens.css` | Every colour and font, per palette and theme |
| `tests/` | `markdown.test.ts`, `server.test.ts` (incl. migrations and MCP), `color.test.ts` |

## Rules

- **Never lose notes.** Every write goes through the service layer (one transaction, history first for
  agent and conflicting edits). Migrations never delete content; content-changing ones save a revision
  first. Anything that could drop content must refuse instead (see `moveBlockTo`, `insertImages`).
- **Server code is erasable TypeScript** run directly by Node: no enums, no parameter properties,
  imports with `.ts` extensions.
- **Every new editor node or mark needs a Markdown form** in `shared/markdown.ts` and a round-trip test
  in `tests/markdown.test.ts`. If the editor schema lacks a node that Markdown can produce, notes
  containing it fail to load.
- **Styling uses tokens** from `tokens.css` (`var(--ink)`, `var(--accent)`, ...), never raw colours in
  components. Check light and dark, and phone width (390px).
- **Copy style:** no ALL CAPS, no em dashes, plain sentences.
- **Commits:** short plain messages, no Co-Authored-By line, only when asked. Push over SSH:
  `git push git@github.com:angelshinh1/sonatelle.git main`.

## Testing against real data

The owner's live instance is the Docker container `sonatelle-sonatelle-1` on `127.0.0.1:8787`, using
`./data` (the real database), and reachable from the owner's devices over Tailscale.

- Never run dev servers or tests against `./data`, and never kill `node server/main.ts` by name (that
  can hit the container). Copy the database to a scratch folder and run on another port:
  `SONATELLE_DATA_DIR=<copy> SONATELLE_PORT=8799 MIRROR=off node server/main.ts`.
- Before rebuilding the container, take a snapshot:
  `docker compose exec -T sonatelle node -e "fetch('http://127.0.0.1:8787/api/backups/snapshot',{method:'POST',headers:{authorization:'Bearer '+process.env.SONATELLE_TOKEN}}).then(r=>r.text()).then(console.log)"`,
  then `docker compose up -d --build`.
- A pre-2.0 copy of the database is kept at `data/pre-2.0-upgrade.db`.

## Status

Done (Sonatelle 2.0, November 2026):

- **Editor:** block handles with drag and drop and a block menu (also by keyboard, and by touch on
  phones: grip at the block's right edge, hold to drag, tap for the menu); `/` slash menu; selection
  toolbar (marks, text colour, highlight, size, sub/superscript, alignment, clear); images (button,
  paste, drop, several at once, resize, align, caption, alt, replace, preview); KaTeX maths inline and
  block; callouts; collapsible sections; code blocks with highlighting; resizable tables with a toolbar;
  `[[` links between notes with backlinks; bookmark cards with server-side previews.
- **Look:** redesign on design tokens; Paper, Sage, Lavender, Midnight and Graphite palettes in light
  and dark; custom accent with contrast correction; font, size, width, spacing and density settings;
  focus mode with word count and typewriter scrolling.
- **Organising:** sidebar can be hidden (panel icon or `Ctrl Shift \`, remembered); tags with colours and a tag page (DB migration 2); sidebar with Recent, Starred,
  Important, Projects, Tags, All notes, Trash; note context menu; search filters (project, tag, date)
  and recent searches. Notes inside a project keep creation order, or the order you drag them into in the
  sidebar or on the project page (DB migration 5, `position`; carried in exports).
- **Data:** Markdown conventions for everything the editor makes (see README table); migration 3 turned
  agent-written `> **Title**` quotes into callouts, with history kept; export and import carry tags.
- **MCP:** 16 tools, including `list_tags`, `get_revision`, and project and tag
  filters on search. Connected in Claude Code at user scope as `sonatelle`.
- **Read mode** (eye icon in the note bar): notes open without editing. Tab in the text never leaves
  it (indents in lists, tables and code; otherwise does nothing).
- **Export as PDF** from the note menu: the server prints `print.html` (one note, read only) in headless
  Chromium (`server/pdf.ts`, `POST /api/notes/:id/pdf`) and the file downloads directly. Options: paper,
  orientation, margins, text size, page numbers, title, date and tags, open collapsed sections. Chromium
  is in the Docker image; elsewhere set `CHROMIUM_PATH` (and `PDF_BASE_URL` to the Vite server in dev).
- **Backups:** Markdown mirror pushes to a private GitHub repo (set in `.env`) with a write deploy key
  in `data/.ssh/`.
- **Fixes:** paragraphs could round-trip into quotes; double-escaped entities from Markdown; underline
  dropped in Markdown; confirmed changes briefly vanishing (lost focus on new notes); images splitting
  paragraphs; crash when a note changed remotely; nested list items showing the parent's handle; a tap on
  the phone grip hitting a menu item; turning a nested list item into another list flattening the list.

Known limits:

- Link previews need outbound internet from the server; without it a bookmark is a plain card.
- Images cannot be added offline (a clear message is shown; nothing is queued).
- Table column widths are not kept in Markdown, and table cells are one line each there.
- Agents that rewrite a whole note must keep inline HTML and `<!-- sonatelle {...} -->` lines, or that
  formatting is lost (it stays in history).
- Claude Desktop is not connected yet (it needs `mcp-remote` as a bridge; see README).
