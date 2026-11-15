# Sonatelle

A quiet notes app with nested projects, stars and "important" marks. Black and white, with a
western wordmark and calm serif headings.

- **One sidebar.** Starred, Important, All notes, Projects and Trash each open in place. Projects
  open to show their sub-projects and notes, as deep as you like. Drag the sidebar edge to resize it.
- **Project pages.** Click a project to see its description, everything inside it, and every action.
- **Drag** notes and projects in the sidebar or on a project page to move them.
- **Star** anything (red). Mark a note **important** with the guitar pick (gold).
- **History** on every note. Earlier versions are kept while you write, and always before an agent edits.
- **Search** with `Ctrl K` (full text, on the server). New note with `Alt N`. Focus mode with `Ctrl \`.
- **Tables and images.** Insert them from a note's ··· menu, or paste and drop images straight in.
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
npm test            # server tests: recovery, cache, history, search, import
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
new key. Nothing is ever invalidated or overwritten, so the cache can't hand back stale notes. If
Redis is slow or down, a circuit breaker skips it and reads go straight to SQLite.

**Start-up** follows a recovery chain: open the primary; if it is missing or fails its integrity
check, rebuild it from the replica; failing that, from the newest healthy snapshot; failing that,
create a fresh database. Anything damaged is moved aside, never deleted.

**Writes** happen in one SQLite transaction together with an event row (the outbox pattern). After
commit the event reaches open browsers (Server-Sent Events), the replica and mirror schedulers, and
the Redis Stream `sonatelle:events`. If Redis is away, events wait in the outbox and are sent later.

**Kafka** was left out on purpose. A broker cluster for one person's notes adds a JVM and a lot of
moving parts for nothing Redis Streams doesn't already give (an append-only log with consumer
groups). The outbox makes Kafka a single extra sink later if it's ever wanted.

Also built in: access token (optional), rate limiting on writes, request size limits, strict
security headers with a hashed CSP, request IDs, structured JSON logs, `/metrics` for Prometheus,
`/api/health`, graceful shutdown that finishes backups first, and schema migrations.

## Your notes are not lost

Four layers, each independent of the others:

1. **Snapshots.** A full, checked copy of the database every 30 minutes after changes, plus at
   start-up and shutdown. Kept: the newest 48, plus one a day for 30 days. Set `BACKUP_DIR` (or
   `SONATELLE_BACKUPS` with Docker) to a synced folder like Dropbox or a NAS and they leave the machine.
2. **Markdown mirror in git.** Every note as a `.md` file in folders matching your projects, committed
   a few seconds after changes. Set `MIRROR_GIT_REMOTE` to a private repo and every commit is pushed.
   Readable in any editor even if Sonatelle is gone, with git keeping every past version.
3. **Note history** inside the app, with one-click restore.
4. **Export** from Settings: one JSON file with everything. Import merges it back.

Images live in `data/uploads` and are copied into the Markdown mirror's `files/` folder. Snapshots hold
the database only, so keep `data/` itself backed up (the Docker volume) if you rely on images.

The replica is a fifth, live copy, used automatically when the primary can't be read.

**Restore a snapshot** (stop the server first; the current database is kept aside):

```bash
npm run restore -- data/backups/sonatelle-20261115-0930.db
```

To set up the git remote: create an empty **private** GitHub repo, make a fine-grained token limited
to that one repo with *Contents: read and write*, and set
`MIRROR_GIT_REMOTE=https://x-access-token:<token>@github.com/<you>/sonatelle-backup.git` in `.env`.

## Agents (MCP)

The server speaks MCP over Streamable HTTP at `/mcp`. Tools: `list_projects`, `get_project`,
`create_project`, `update_project`, `delete_project`, `list_notes`, `search_notes`, `get_note`,
`create_note`, `update_note` (replace or `append_markdown`), `trash_note`, `restore_note`,
`list_revisions`, `restore_revision`. Agents read and write Markdown. Projects can be named by
path, like `Guitar / Songs`.

Claude Code:

```bash
claude mcp add --transport http sonatelle http://localhost:8787/mcp
```

With an access token set, add `--header "Authorization: Bearer <token>"`. Clients that only run
local (stdio) servers can bridge with the community `mcp-remote` package:
`npx mcp-remote http://localhost:8787/mcp --header "Authorization: Bearer <token>"`.

## Hosting

Sonatelle now has a server with a database file, a live event stream and git backups, so it needs a
machine that stays on. That rules out GitHub Pages (static only) and makes Vercel a poor fit (no
persistent disk, no long-lived connections, functions are short-lived). **Run it on this Linux
machine with Docker Compose**, and reach it from your other devices privately with Tailscale.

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
| `src/sync.ts` | Browser data: cached library, offline outbox, live updates |
| `src/components/` | Sidebar, project page, note view, history, search, settings |
| `tests/` | Server tests |
