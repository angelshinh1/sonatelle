# Architecture

Boring underneath, helpful on top. One SQLite file, predictable transactions and recoverable
writes, with agents working through the same rules as you do. This page covers three things the
README only touches: what each part promises, what happens when it breaks, and how agents fit in.

## Consistency model

Three separate properties, often confused:

| Property | What it means here |
| --- | --- |
| Primary | The source of truth. Every write is one transaction, so a change is either fully saved or not at all. |
| Cache | Keys carry the change number (`note:abc:s1042`). A reader always asks for the current number, so an older entry can never be served as a newer one. |
| Replica | A copy of the primary made a couple of seconds after writes settle. Only read when the primary fails, and may be that far behind. |

**Writes.** A change, its history entry (when one is due) and its event row commit together in one
`BEGIN IMMEDIATE` transaction. SQLite allows one writer at a time, so writes are applied in order and
never interleave. Live updates, the replica, the git mirror and Redis are all notified only after
commit.

**Reads.** Memory cache, then Redis, then the primary. Reads from the primary are always current.
A read only falls back to the replica if the primary throws, and in that case may miss the last few
seconds of changes.

**Offline edits.** The browser applies each change on screen at once, saves it to an outbox in
IndexedDB and sends the queue in order when the server is reachable. Each save carries the version
the browser last saw. If the note has moved on since, the later save still wins, and the version it
replaces is saved to history first, in the same transaction.

**Events.** Outbox rows are marked sent only once Redis accepts them, so delivery is at least once.
The stream is capped at about 10,000 entries and sent rows are trimmed past the latest 20,000: a
bounded feed of recent changes, not a permanent history.

## Failure model

| What fails | What happens | What you lose |
| --- | --- | --- |
| Redis | A circuit breaker skips it. Reads use memory and SQLite, events wait in the outbox. | Nothing. Some speed until it is back. |
| Server process | Docker restarts it. Browsers keep working offline and resend their outbox. | Nothing that reached a browser outbox or the database. |
| Graceful shutdown | Requests finish, then a final snapshot is taken if anything changed. | Nothing. |
| Primary database damaged | On start-up the integrity check fails, the file is moved aside, and the primary is rebuilt from the replica, then the newest healthy snapshot. | At most the replica's few seconds, or back to the last snapshot. |
| Primary unreadable while running | Reads fall back to the replica. | Possibly the last few seconds, until restart. |
| Disk or machine lost | Everything local is gone, including the replica and local snapshots. | Everything since the last off-machine copy: the pushed git mirror, or snapshots in a synced `BACKUP_DIR`. |

The last row is why setting `MIRROR_GIT_REMOTE` matters more than any other setting.

## Agent execution model

Agents connect over MCP at `/mcp`, behind the same access token as the browser. There is no separate
agent path into the data:

- **Same service, same rules.** Every MCP tool calls the same service methods as the app, so agent
  writes get the same transactions, validation, rate limits and events. Open browsers see them live.
- **History first.** Every agent edit to a note saves the previous version to history before the
  change, in the same transaction, tagged as an agent edit. `list_revisions` and `restore_revision`
  let an agent (or you) undo it.
- **Nothing is hard-deleted.** `trash_note` moves a note to Trash. `delete_project` removes the project
  and moves its notes to Trash. Emptying the Trash is left to you in the app.
- **Markdown in, structure stored.** Agents read and write Markdown; the server converts it to the
  editor's structured format and back. Everything the editor makes has a Markdown form (see the table
  in the README); richer formatting rides along as inline HTML and `<!-- sonatelle {...} -->` comments,
  which an agent rewriting a whole note has to keep. History covers the rest.

## Schema changes

Migrations run in order at start-up, each in its own transaction, and are recorded in
`PRAGMA user_version`. Version 2 adds tags to notes and a small table of tag colours. Version 3 turns
quote blocks that agents wrote as callouts (a bold title line, then the body) into callout blocks;
each changed note's previous version is saved to history first, tagged `upgrade`, and real quotes are
left alone. Nothing is deleted.
- **Tools.** Projects (list, get, create, update, delete), notes (list, search, get, create, update,
  trash, restore), tags (list) and history (list, read, restore). Search and lists filter by project
  and tag; `get_note` also lists the notes that link to it.
- **Permissions.** One token grants full access. Tools are annotated as read-only or destructive, so
  an MCP client can ask before running the risky ones.
