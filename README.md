# Sonatelle

A quiet, self-hosted notes app with nested projects, tags, stars and "important" marks. Warm paper
tones in light and dark, calm serif reading, and agents that can write alongside you.

**Writing**

- **Blocks.** Hover any paragraph, heading, image, table or list item for a `+` and a grip. Drag the
  grip to move it (one checklist item moves on its own), click it for Turn into, Duplicate, Move and
  Delete. From the keyboard: `Ctrl /` for the block menu, `Alt Shift ↑ ↓` to move, `Ctrl D` to duplicate.
  On a phone, tap into a block and a grip appears at its right edge: hold and drag it to move the
  block, or tap it for the same menu.
- **Type `/`** for any block: headings, lists, checklists, quotes, callouts, code, tables, images,
  equations, collapsible sections, bookmarks, links. Type to filter, arrows and Enter to pick.
- **Select text** for a toolbar: bold, italic, underline, strike, code, links, text colour and
  highlight (palettes plus any custom colour), size, subscript, superscript, alignment, clear.
  `Alt F10` puts the keyboard in it.
- **Images** from the toolbar button, `/image`, paste or drag and drop, several at once. Resize with the
  handles, align left, centre, right or full width, add a caption and alt text, replace, or view larger.
- **Maths.** Type `$x^2$` for inline LaTeX, or insert a block equation. Click one to edit it with a live
  preview. Rendered with KaTeX.
- **Callouts** (note, tip, warning, important, success), **collapsible sections**, **code blocks** with
  highlighting, a language picker and copy, **tables** with resizable columns and a row and column bar.
- **Links between notes.** Type `[[` to link another note (or create one). A note shows what links to it.
- **Focus mode** with `Ctrl \` (or the expand icon): just the page and an optional word count. `Esc`
  leaves it. Turn on **typewriter scrolling** in Settings, Writing, and in focus mode the line you are
  typing stays near the middle of the screen while the page moves up beneath it.

**Organising**

- **One sidebar.** Recent, Starred, Important, Projects, Tags, All notes and Trash, each collapsible.
  Hide the whole sidebar with the panel icon at its top (or `Ctrl Shift \`); the same icon at the top
  left of the page brings it back.
  Projects nest as deep as you like. Drag notes and projects to move them. Right-click a note for
  rename, duplicate, move, star, tags, copy link, export (Markdown, or a PDF made on the server, with paper,
  orientation, margins, text size and what to include) and trash.
- **Tags** with colours, autocomplete and a page per tag.
- **Search** with `Ctrl K`: full text with highlighted snippets, filters for project, tag and date,
  and your recent searches. New note with `Alt N`.
- **Appearance** in Settings: light, dark or system; Paper, Sage, Lavender, Midnight and Graphite
  palettes; any accent colour (kept readable); reading type, size, width, spacing and density.

**Keeping notes safe**

- **History** on every note. Earlier versions are kept while you write, and always before an agent edits.
- **Works offline.** Edits are queued on the device and sent when the server is back.
- **Agents** can read and write notes over MCP. Their changes appear live in any open browser.

## Run it

Needs Node 22.18 or newer (the server runs TypeScript directly) and git.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The API runs on port 8787 behind it. Data goes in `./data`.
A new library starts with sample Guitar and Red Dead projects; delete them whenever you like.

```bash
npm test            # Markdown round trips, recovery, cache, history, search, import, migrations, MCP
npm run typecheck
npm run build && npm start   # production: one process on http://127.0.0.1:8787
```

## How it fits together

```mermaid
flowchart LR
  B["Browser<br/>IndexedDB cache + offline outbox"]
  A["Agents<br/>MCP at /mcp"]
  S["Sonatelle server<br/>Node + Hono"]
  L1["L1 memory cache"]
  R[("Redis<br/>cache + event stream")]
  P[("SQLite primary")]
  RP[("SQLite replica")]
  SN["Snapshots<br/>rotating copies"]
  M["Markdown mirror<br/>git repo, optional push"]

  B -- "HTTP + live events (SSE)" --> S
  A -- "Streamable HTTP" --> S
  S --> L1 --> R --> P
  P -. "read fallback" .-> RP
  S -- "write + outbox in one transaction" --> P
  P -- "copied every few seconds" --> RP
  S -- "events" --> R
  S -- "every 30 min" --> SN
  S -- "after changes settle" --> M
```

**Reads** go L1 memory, then Redis, then the primary database, then the replica. Cache keys carry
the change number of what they hold (`note:abc:s1042`), so a write simply makes readers ask for a
new key. Entries are never overwritten, so an older cached note can't pass itself off as a newer
one. If Redis is slow or down, a circuit breaker skips it and reads go straight to SQLite.

**Start-up** follows a recovery chain: open the primary; if it is missing or fails its integrity
check, rebuild it from the replica; failing that, from the newest healthy snapshot; failing that,
create a fresh database. Anything damaged is moved aside, never deleted.

**Writes** happen in one SQLite transaction together with an event row (the outbox pattern). After
commit the event reaches open browsers (Server-Sent Events), the replica and mirror schedulers, and
the Redis Stream `sonatelle:events`. If Redis is away, events wait in the outbox and are sent later.

For the consistency, failure and agent models in more depth, see [ARCHITECTURE.md](ARCHITECTURE.md).

Also built in: access token (optional), rate limiting on writes, request size limits, strict
security headers with a hashed CSP, request IDs, structured JSON logs, `/metrics` for Prometheus,
`/api/health`, graceful shutdown that finishes backups first, and schema migrations.

## Backups and recovery

Sonatelle protects against the common failures: a bad edit, a damaged database file, an agent that
overwrites something. Protection against losing the machine itself depends on sending a copy
somewhere else, which takes one setting (see the table below). The layers:

1. **Snapshots.** A full, checked copy of the database every 30 minutes after changes, plus at
   start-up and shutdown. Kept: the newest 48, plus one a day for 30 days. Set `BACKUP_DIR` (or
   `SONATELLE_BACKUPS` with Docker) to a synced folder like Dropbox or a NAS and they leave the machine.
2. **Markdown mirror in git.** Every note as a `.md` file in folders matching your projects, committed
   a few seconds after changes. Set `MIRROR_GIT_REMOTE` to a private repo and every commit is pushed.
   Readable in any editor even if Sonatelle is gone, with git keeping every past version.
3. **Note history** inside the app, with one-click restore.
4. **Export** from Settings: one JSON file with everything. Import merges it back.

The replica is a fifth, live copy, used automatically when the primary can't be read.

**Images are not in snapshots.** They live in `data/uploads` and are copied into the Markdown
mirror's `files/` folder, so a pushed git mirror is the one backup that carries both your notes and
your images off the machine.

| Layer | Survives a bad edit | Survives a damaged database | Survives losing the machine |
| --- | --- | --- | --- |
| Note history | Yes | No, it lives in the database | No |
| Replica | No, it copies edits within seconds | Yes | No |
| Snapshots | Yes, up to 30 days back | Yes | Only if `BACKUP_DIR` is a synced folder |
| Git mirror | Yes, every commit | Yes | Only if `MIRROR_GIT_REMOTE` is set, and includes images |
| Export | Yes, as of when you exported | Yes | If you keep the file elsewhere |

For real protection, set `MIRROR_GIT_REMOTE`. It is the strongest single setting here.

**Restore a snapshot** (stop the server first; the current database is kept aside):

```bash
npm run restore -- data/backups/sonatelle-20261115-0930.db
```

To set up the git remote, create an empty **private** GitHub repo, then pick one:

- **SSH deploy key (recommended).** A key that can write to that one repo and nothing else:

  ```bash
  mkdir -p data/.ssh && ssh-keygen -t ed25519 -N "" -C sonatelle-mirror -f data/.ssh/mirror_ed25519
  ssh-keyscan -t ed25519 github.com > data/.ssh/known_hosts   # check it shows GitHub's published fingerprint
  gh repo deploy-key add data/.ssh/mirror_ed25519.pub -R <you>/sonatelle-backup --allow-write
  ```

  Then in `.env`:

  ```bash
  MIRROR_GIT_REMOTE=git@github.com:<you>/sonatelle-backup.git
  MIRROR_GIT_SSH_COMMAND=ssh -i /data/.ssh/mirror_ed25519 -o IdentitiesOnly=yes -o UserKnownHostsFile=/data/.ssh/known_hosts
  ```

- **HTTPS token.** A fine-grained token limited to that repo with *Contents: read and write*, and
  `MIRROR_GIT_REMOTE=https://x-access-token:<token>@github.com/<you>/sonatelle-backup.git` in `.env`.

Run `docker compose up -d` to apply it. The mirror pushes after the next change; Settings, Backups and
data shows an error if a push fails.

## Agents (MCP)

The server speaks MCP over Streamable HTTP at `/mcp`. Tools: `list_projects`, `get_project`,
`create_project`, `update_project`, `delete_project`, `list_notes`, `search_notes`, `get_note`,
`create_note`, `update_note` (replace or `append_markdown`), `trash_note`, `restore_note`, `list_tags`,
`list_revisions`, `get_revision`, `restore_revision`, `list_glossary`, `define_term`. `search_notes` and `list_notes` filter by project and tag. Agents read and write Markdown. Projects can be named by
path, like `Guitar / Songs`. Notes can be tagged (`tags` on create and update, `tag` on `list_notes`),
and `get_note` lists the notes that link to it.

Markdown covers everything the editor makes. Where plain Markdown has no syntax, Sonatelle uses
conventions GitHub and Obsidian also read, so files stay readable anywhere:

| Content | Markdown |
| --- | --- |
| Callout | `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, `> [!IMPORTANT]`, `> [!SUCCESS]` on the first line |
| Quote | `> text` (only for real quotes) |
| Maths | `$inline$` and `$$` on its own lines for a block |
| Collapsible | `<details><summary>Title</summary>` ... `</details>` |
| Colour, size | `<span style="color: #d44c47; font-size: 1.25em">text</span>` |
| Highlight | `==text==`, or `<mark style="background-color: #fbf3db">text</mark>` for a colour |
| Underline, sub, sup | `<u>`, `<sub>`, `<sup>` |
| Image layout | `<!-- sonatelle {"width":420,"align":"left"} -->` on the line before `![alt](src "caption")` |
| Text alignment | `<!-- sonatelle {"textAlign":"center"} -->` before the paragraph or heading |
| Bookmark | `<!-- sonatelle {"type":"bookmark",...} -->` before `[title](url)` |
| Link to a note | `[Title](sonatelle:note/<id>)` |

Limits: an agent that rewrites a whole note with `markdown` should keep those comments and HTML
tags, or that formatting is lost (the previous version is in history either way). `append_markdown`
never touches what is already there. Table cells hold one line each in Markdown, and column widths
are not kept.

Claude Code:

```bash
claude mcp add --transport http --scope user sonatelle http://localhost:8787/mcp \
  --header "Authorization: Bearer <token>"
```

`--scope user` makes it available in every folder. Leave out the header if no token is set. From
another device on your tailnet, use `https://<machine-name>.<tailnet>.ts.net/mcp` instead. Check it
with `claude mcp list`. Clients that only run
local (stdio) servers can bridge with the community `mcp-remote` package:
`npx mcp-remote http://localhost:8787/mcp --header "Authorization: Bearer <token>"`.

## Trade-offs

Every choice here favours one person's notes being safe, fast and easy to run over scale nobody needs.

### Why these pieces

**SQLite over Postgres.** The whole library is one file. No database server to run, patch or tune;
backups are file copies; full-text search comes built in (FTS5). The cost is one writer at a time,
which is no cost at all for a personal notes app. If Sonatelle ever served a team, Postgres would be
the move. Keeping database access behind the service layer limits how much of the app that touches,
but storage, migrations, backups and recovery would all still need adapting.

**A replica next to the primary.** A second copy of the database, refreshed a couple of seconds after
writes. It gives an instant fallback for reads and for start-up if the primary file is damaged. The
costs are double the disk for the database, which for text is small, and a few seconds of lag: a read
served from the replica may miss the very latest change. It sits on the same disk, so it guards
against a damaged file, not a dead machine.

**Redis, but optional.** Redis holds the shared cache and an event stream for anything that wants to
follow changes. SQLite is already fast, so Redis earns its place mainly by keeping hot reads off the
disk and giving outside consumers a bounded event log (the latest 10,000 or so changes, not a full
history). Without `REDIS_URL` everything still works on the
in-memory cache. If Redis falls over, a circuit breaker skips it rather than slowing every request.

**Versioned cache keys instead of invalidation.** Keys carry the change number (`note:abc:s1042`), so
a write never has to hunt down and delete stale entries. Readers simply ask for the new key. This keeps
the cache honest; it doesn't make the replica current, which is a separate property (see
[ARCHITECTURE.md](ARCHITECTURE.md)). The cost is a few dead keys in memory until their TTL ends.

**The outbox pattern.** A write and its event are saved in the same transaction, so a change can never
happen without its notification, or the other way round. Events are sent after commit and retried if
Redis is away. The cost is a small events table, which is trimmed (see below).

**Server-Sent Events, not WebSockets.** Updates only flow one way (server to browser), so plain HTTP
streaming is enough, works through proxies and reconnects on its own.

**Markdown for agents, rich documents in the app.** The editor stores structured JSON, which keeps
tables, tasks and images exact. Agents read and write Markdown, which is what they are good at, and
the server converts both ways. A few rare formats may not survive the round trip, which is why every
agent edit saves a history entry first.

**Self-hosted, not a cloud service.** Your notes live on your own machine, private over Tailscale. The
cost is that the machine has to stay on, and you look after it. Docker Compose and the backup layers
keep that small.

**Offline first in the browser.** The library is cached in IndexedDB and edits queue up when the server
is unreachable. If two devices edit the same note while apart, the later save wins and the earlier one
stays in history, so nothing is lost even when it isn't merged.

### How junk is kept from piling up

Something that writes all day will grow forever unless it is told not to. Each store has a limit:

| What | How it stays small |
| --- | --- |
| Snapshots | The newest 48 are kept, plus one a day for 30 days. Older ones are deleted. |
| Note history | At most one entry every 10 minutes while typing, and 100 per note. The oldest drop off. |
| Events table | Sent events are trimmed, keeping the latest 20,000. |
| Redis stream | Capped at about 10,000 entries (`MAXLEN ~`). |
| Cache | Entries expire after 10 minutes in Redis and a minute in memory, and the in-memory cache holds 500 at most. |
| Images | Named by a hash of their content, so the same image pasted twice is stored once. 10 MB each at most. |
| Trash | Deleted notes wait in Trash until you empty it, so a mistake is always undoable. |
| Runaway agents | Writes are rate limited per client and request bodies are capped at 4 MB. |
| Damaged files | Moved aside during recovery rather than deleted. Clear them out by hand once you're happy. |

All of these limits can be changed in `.env` (see Settings below). Two things are left to you on
purpose: emptying the Trash, and images that no note uses any more. Both are cheap to keep, and
deleting them automatically is the kind of tidiness that loses something you wanted.

### Operational guarantees

What the design commits to today. These are documented behaviours, not measured benchmarks.

| Property | Behaviour |
| --- | --- |
| Writes | One SQLite transaction per change, with its event recorded in the same transaction |
| Start-up | Integrity check, then recovery from replica, snapshot or a fresh database. Damaged files are kept aside |
| Reads | Cache, then primary, then replica. Replica reads may be a few seconds behind |
| Cache | Versioned keys, TTL expiry, skipped automatically if Redis is unhealthy |
| Events | Transactional outbox, retried until Redis accepts them. Bounded log, not full history |
| Offline edits | Queued in the browser until the server is back |
| Conflicts | Later save wins; the overwritten version is saved to history first |
| Agent edits | Always saved to history before the change, and restorable in one click |
| Snapshots | Every 30 minutes after changes, plus start-up and shutdown |
| History | Up to 100 versions per note |
| Images | 10 MB each, stored once per unique image |

Not measured yet, and worth measuring before quoting numbers: search latency at P50 and P95, the
largest library tested, time to recover from a damaged primary, and how long a change takes to reach
another open browser.

### What it doesn't try to do

- **Multiple users or sharing.** One access token, one library.
- **Live co-editing.** Changes appear live elsewhere, but two people typing in the same note at once
  is not merged character by character.
- **Running on serverless platforms.** Vercel and GitHub Pages have no lasting disk or long-lived
  connections, which Sonatelle relies on.

## Hosting

Sonatelle needs a machine that stays on: it keeps a database file and holds live connections open.
**Run it with Docker Compose** and reach it from your other devices privately with Tailscale.

### 1. Start it

```bash
cp .env.example .env        # then set SONATELLE_TOKEN (openssl rand -base64 32)
docker compose up -d --build
```

That starts Sonatelle and Redis, restarts both after a reboot, and publishes Sonatelle on
`127.0.0.1:8787` only. Data lives in `./data`. Open http://localhost:8787 and unlock once with the token.

Update later with `git pull && docker compose up -d --build`. Logs: `docker compose logs -f sonatelle`.

### 2. Reach it from your phone and laptop (Tailscale, recommended)

Install Tailscale on this machine and your devices, sign in to the same account, then on this machine:

```bash
sudo tailscale serve --bg 8787
```

Sonatelle is now at `https://<machine-name>.<tailnet>.ts.net` on your devices only, with HTTPS,
and nothing is open to the internet.

### Or: a public URL (Cloudflare Tunnel)

If you want it reachable from any browser, run `cloudflared tunnel` pointing at
`http://localhost:8787` on a domain you own. Set `SONATELLE_TOKEN` first: anyone who finds the URL
otherwise gets full access. Putting Cloudflare Access in front adds a proper login on top.

### Without Docker

```bash
npm ci && npm run build
HOST=127.0.0.1 SONATELLE_TOKEN=... REDIS_URL=redis://127.0.0.1:6379 npm start
```

Redis is optional; without `REDIS_URL` the server uses only its in-memory cache. A systemd unit:

```ini
# ~/.config/systemd/user/sonatelle.service
[Unit]
Description=Sonatelle
[Service]
WorkingDirectory=%h/dev/projects/sonatelle
EnvironmentFile=%h/dev/projects/sonatelle/.env
ExecStart=/usr/bin/env node server/main.ts
Restart=on-failure
KillSignal=SIGTERM
TimeoutStopSec=30
[Install]
WantedBy=default.target
```

### Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `SONATELLE_TOKEN` | none | Access token for the browser and agents. Required beyond localhost. |
| `SONATELLE_PORT` / `HOST` | `8787` / `127.0.0.1` | Where the server listens. |
| `SONATELLE_DATA_DIR` | `./data` | Database, replica, mirror. |
| `REDIS_URL` | none | Turns on the Redis cache and event stream. |
| `BACKUP_DIR` | `data/backups` | Where snapshots go. |
| `SNAPSHOT_EVERY_MIN` | `30` | Snapshot interval after changes. |
| `MIRROR_GIT_REMOTE` | none | Private git repo to push the Markdown mirror to. |
| `MIRROR_GIT_SSH_COMMAND` | `ssh` | How git connects for an SSH remote (key and known hosts). |
| `MIRROR` | on | `off` disables the Markdown mirror. |
| `LOG_LEVEL` | `info` | `debug` logs every read. Pipe through `npx pino-pretty` to read. |

## Code map

| Path | What it does |
| --- | --- |
| `server/main.ts` | Boot, HTTP, static files, security headers, MCP route, shutdown |
| `server/db.ts` | SQLite schema, migrations, the recovery chain |
| `server/service.ts` | Reads (cache, primary, replica) and writes (transaction, outbox, history) |
| `server/cache.ts` | Two-tier cache with versioned keys, circuit breaker, single flight |
| `server/events.ts` | Outbox publishing to browsers and the Redis Stream |
| `server/backup.ts`, `server/mirror.ts` | Snapshots and the git Markdown mirror |
| `server/mcp.ts` | MCP tools for agents |
| `shared/` | Types, Markdown conversion, sample content |
| `server/unfurl.ts` | Link previews for bookmarks, with private-address guards |
| `src/sync.ts` | Browser data: cached library, offline outbox, live updates |
| `src/editor/` | Editor extensions: blocks, slash menu, toolbars, images, maths, callouts, uploads |
| `src/components/` | Sidebar, project and tag pages, note view, history, search, settings |
| `src/styles/tokens.css` | Colours, type and palettes for light and dark |
| `tests/` | Markdown conversion, server, migrations, MCP |
