import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { fromMarkdown, toMarkdown } from '../shared/markdown.ts'
import type { Library, NoteMeta, Project } from '../shared/types.ts'
import type { Config } from './config.ts'
import { AppError, type Service } from './service.ts'

/*
 * MCP tools, so agents (Claude Code, Claude Desktop, anything that speaks
 * MCP) can read and update the library. Served over Streamable HTTP at /mcp.
 *
 * Agents read and write Markdown; it is converted to the editor format here.
 * Every agent edit stores the previous words in the note's history first,
 * so nothing an agent does is unrecoverable. Changes appear live in any
 * open browser.
 */

const SOURCE = 'mcp'

type Text = { content: { type: 'text'; text: string }[]; isError?: boolean }
const text = (t: string): Text => ({ content: [{ type: 'text', text: t }] })
const json = (v: unknown): Text => text(JSON.stringify(v, null, 2))

function pathOf(lib: Library, id: string | null): string {
  const byId = new Map(lib.projects.map((p) => [p.id, p]))
  const parts: string[] = []
  let cur = id ? byId.get(id) : undefined
  while (cur && parts.length < 32) {
    parts.unshift(cur.name)
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  }
  return parts.join(' / ')
}

const noteLine = (lib: Library, n: NoteMeta) => ({
  id: n.id,
  title: n.title || 'Untitled',
  project: pathOf(lib, n.projectId) || null,
  projectId: n.projectId,
  starred: n.starred,
  important: n.important,
  tags: n.tags,
  words: n.words,
  updated: new Date(n.updatedAt).toISOString(),
  ...(n.deletedAt ? { inTrash: true } : {}),
})

/** Finds a project by id or by a "Parent / Child" path, case-insensitive. */
function resolveProject(lib: Library, ref: string): Project | undefined {
  const byId = lib.projects.find((p) => p.id === ref)
  if (byId) return byId
  const want = ref
    .split('/')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  return lib.projects.find((p) => pathOf(lib, p.id).toLowerCase().split(' / ').join('/') === want.join('/'))
}

async function guard(fn: () => Promise<Text> | Text): Promise<Text> {
  try {
    return await fn()
  } catch (e) {
    const msg = e instanceof AppError ? e.message : 'Unexpected error: ' + (e as Error).message
    return { ...text(msg), isError: true }
  }
}

export function buildMcpServer(svc: Service, config: Config) {
  const server = new McpServer(
    { name: 'sonatelle', version: config.version },
    {
      instructions:
        'Sonatelle is a personal notes app. Notes live in projects, and projects can nest. ' +
        'Use list_projects or search_notes to find things, get_note to read one as Markdown, and ' +
        'create_note / update_note to write. Prefer append_markdown when adding to a note, so you do not ' +
        'rewrite what the person wrote. Projects can be referenced by id or by path like "Guitar / Songs". ' +
        'Notes can carry tags (list_tags shows them); filter list_notes and search_notes by tag or project. ' +
        'Every edit you make keeps the previous version: list_revisions, get_revision to read one, restore_revision to undo. ' +
        'Markdown supports headings, lists, checklists (- [ ]), code, ==highlight==, GitHub-style tables ' +
        '(a header row, then | --- | under it), images as ![alt](https://...) and LaTeX as $inline$ or $$ block $$. ' +
        'For a highlighted aside (a key point, a warning, a tip) use a callout: "> [!NOTE]", "> [!TIP]", "> [!WARNING]", ' +
        '"> [!IMPORTANT]" or "> [!SUCCESS]" on the first line, then the body on "> " lines. Use a plain "> " quote only for ' +
        'words someone actually said or wrote. Collapsible sections are <details><summary>Title</summary> ... </details>. ' +
        'Link to another note with [Its title](sonatelle:note/<id>). Text colour, underline and similar styling appear as ' +
        'inline HTML (<span style="color: ...">, <u>); keep it when rewriting a note so the formatting survives. ' +
        'Lines like <!-- sonatelle {...} --> hold layout (image size, alignment) for the block after them; keep them too. ' +
        'The person keeps a glossary of terms with their own definitions (list_glossary, define_term); terms are ' +
        'underlined in notes automatically, so never mark them up in Markdown.',
    },
  )

  const ro = { readOnlyHint: true, openWorldHint: false }
  const rw = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }

  server.registerTool(
    'list_projects',
    { title: 'List projects', description: 'All projects as a tree, with ids, descriptions and note counts.', inputSchema: {}, annotations: ro },
    () =>
      guard(async () => {
        const lib = await svc.library()
        const counts = new Map<string, number>()
        for (const n of lib.notes) if (!n.deletedAt && n.projectId) counts.set(n.projectId, (counts.get(n.projectId) ?? 0) + 1)
        const lines: string[] = []
        const walk = (parent: string | null, depth: number) => {
          for (const p of lib.projects.filter((x) => x.parentId === parent).sort((a, b) => a.name.localeCompare(b.name))) {
            lines.push(`${'  '.repeat(depth)}- ${p.name}${p.starred ? ' ★' : ''} (id: ${p.id}, ${counts.get(p.id) ?? 0} notes)${p.description ? `: ${p.description}` : ''}`)
            walk(p.id, depth + 1)
          }
        }
        walk(null, 0)
        const loose = lib.notes.filter((n) => !n.deletedAt && !n.projectId).length
        return text((lines.length ? lines.join('\n') : 'No projects yet.') + `\n\nNotes outside any project: ${loose}`)
      }),
  )

  server.registerTool(
    'get_project',
    {
      title: 'Get a project',
      description: 'A project with its description, sub-projects and notes.',
      inputSchema: { project: z.string().describe('Project id or path, like "Guitar / Songs"') },
      annotations: ro,
    },
    ({ project }) =>
      guard(async () => {
        const lib = await svc.library()
        const p = resolveProject(lib, project)
        if (!p) throw new AppError(404, `No project matches "${project}"`)
        return json({
          id: p.id,
          name: p.name,
          path: pathOf(lib, p.id),
          description: p.description,
          starred: p.starred,
          subProjects: lib.projects.filter((x) => x.parentId === p.id).map((x) => ({ id: x.id, name: x.name })),
          notes: lib.notes.filter((n) => n.projectId === p.id && !n.deletedAt).map((n) => noteLine(lib, n)),
        })
      }),
  )

  server.registerTool(
    'create_project',
    {
      title: 'Create a project',
      description: 'Creates a project, optionally inside another one.',
      inputSchema: {
        name: z.string().min(1).max(120),
        parent: z.string().optional().describe('Parent project id or path. Omit for the top level.'),
        description: z.string().max(4000).optional(),
      },
      annotations: rw,
    },
    ({ name, parent, description }) =>
      guard(async () => {
        const lib = await svc.library()
        const parentP = parent ? resolveProject(lib, parent) : undefined
        if (parent && !parentP) throw new AppError(404, `No project matches "${parent}"`)
        const p = svc.createProject({ name, description, parentId: parentP?.id ?? null }, SOURCE)
        return json({ created: { id: p.id, name: p.name } })
      }),
  )

  server.registerTool(
    'update_project',
    {
      title: 'Update a project',
      description: 'Rename, describe, star, or move a project. Set parent to "" to move it to the top level.',
      inputSchema: {
        project: z.string().describe('Project id or path'),
        name: z.string().min(1).max(120).optional(),
        description: z.string().max(4000).optional(),
        starred: z.boolean().optional(),
        parent: z.string().optional(),
      },
      annotations: rw,
    },
    ({ project, name, description, starred, parent }) =>
      guard(async () => {
        const lib = await svc.library()
        const p = resolveProject(lib, project)
        if (!p) throw new AppError(404, `No project matches "${project}"`)
        let parentId: string | null | undefined
        if (parent !== undefined) {
          if (parent === '') parentId = null
          else {
            const pp = resolveProject(lib, parent)
            if (!pp) throw new AppError(404, `No project matches "${parent}"`)
            parentId = pp.id
          }
        }
        const out = svc.updateProject(p.id, { name, description, starred, parentId }, SOURCE)
        return json({ updated: { id: out.id, name: out.name, parent: pathOf(lib, out.parentId) || null } })
      }),
  )

  server.registerTool(
    'delete_project',
    {
      title: 'Delete a project',
      description: 'Deletes a project and its sub-projects. Their notes go to the Trash, where they can be restored.',
      inputSchema: { project: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    ({ project }) =>
      guard(async () => {
        const lib = await svc.library()
        const p = resolveProject(lib, project)
        if (!p) throw new AppError(404, `No project matches "${project}"`)
        return json(svc.deleteProject(p.id, SOURCE))
      }),
  )

  server.registerTool(
    'list_notes',
    {
      title: 'List notes',
      description: 'Notes, newest first. Filter by project, starred or important.',
      inputSchema: {
        project: z.string().optional().describe('Project id or path. Use "none" for notes outside any project.'),
        starred: z.boolean().optional(),
        important: z.boolean().optional(),
        tag: z.string().optional().describe('Only notes with this tag'),
        includeTrash: z.boolean().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: ro,
    },
    ({ project, starred, important, tag, includeTrash, limit }) =>
      guard(async () => {
        const lib = await svc.library()
        let pid: string | null | undefined
        if (project === 'none') pid = null
        else if (project) {
          const p = resolveProject(lib, project)
          if (!p) throw new AppError(404, `No project matches "${project}"`)
          pid = p.id
        }
        const list = lib.notes
          .filter((n) => (includeTrash ? true : !n.deletedAt))
          .filter((n) => (pid === undefined ? true : n.projectId === pid))
          .filter((n) => (starred === undefined ? true : n.starred === starred))
          .filter((n) => (important === undefined ? true : n.important === important))
          .filter((n) => (tag === undefined ? true : n.tags.some((t) => t.toLowerCase() === tag.replace(/^#/, '').toLowerCase())))
          .slice(0, limit ?? 50)
        return json(list.map((n) => noteLine(lib, n)))
      }),
  )

  server.registerTool(
    'list_glossary',
    { title: 'List glossary', description: 'Every glossary term with its definition. Terms are underlined wherever they appear in notes.', inputSchema: {}, annotations: ro },
    () => guard(async () => json((await svc.library()).glossary)),
  )

  server.registerTool(
    'define_term',
    {
      title: 'Define a glossary term',
      description: 'Adds a term to the glossary, or replaces its definition (matching is case-insensitive). An empty definition removes the term.',
      inputSchema: { term: z.string().min(1).max(80), definition: z.string().max(2000) },
      annotations: rw,
    },
    ({ term, definition }) =>
      guard(() => {
        svc.setGlossaryTerm(term, definition || null, SOURCE)
        return text(definition.trim() ? `Defined "${term.trim()}".` : `Removed "${term.trim()}".`)
      }),
  )

  server.registerTool(
    'list_tags',
    { title: 'List tags', description: 'Every tag in use, with how many notes have it.', inputSchema: {}, annotations: ro },
    () =>
      guard(async () => {
        const lib = await svc.library()
        const counts = new Map<string, { name: string; notes: number }>()
        for (const n of lib.notes)
          if (!n.deletedAt)
            for (const t of n.tags) {
              const c = counts.get(t.toLowerCase()) ?? { name: t, notes: 0 }
              c.notes++
              counts.set(t.toLowerCase(), c)
            }
        return json([...counts.values()].sort((a, b) => b.notes - a.notes))
      }),
  )

  server.registerTool(
    'search_notes',
    {
      title: 'Search notes',
      description: 'Full-text search over titles and bodies. Optionally only inside a project (and its sub-projects) or with a tag.',
      inputSchema: {
        query: z.string().min(1).max(200),
        project: z.string().optional().describe('Project id or path'),
        tag: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      },
      annotations: ro,
    },
    ({ query, project, tag, limit }) =>
      guard(async () => {
        const lib = await svc.library()
        let inside: Set<string> | null = null
        if (project) {
          const p = resolveProject(lib, project)
          if (!p) throw new AppError(404, `No project matches "${project}"`)
          inside = new Set([p.id])
          for (let grew = true; grew; ) {
            grew = false
            for (const x of lib.projects) if (x.parentId && inside.has(x.parentId) && !inside.has(x.id)) grew = !!inside.add(x.id)
          }
        }
        const want = tag?.replace(/^#/, '').toLowerCase()
        const hits = (await svc.search(query, 50))
          .filter((h) => !inside || (h.projectId !== null && inside.has(h.projectId)))
          .filter((h) => !want || h.tags.some((t) => t.toLowerCase() === want))
          .slice(0, limit ?? 15)
        return json(hits.map((h) => ({ ...noteLine(lib, h), match: h.snippet.replace(/\[\[|\]\]/g, '') })))
      }),
  )

  server.registerTool(
    'get_note',
    { title: 'Read a note', description: 'A note as Markdown, with its metadata.', inputSchema: { id: z.string() }, annotations: ro },
    ({ id }) =>
      guard(async () => {
        const lib = await svc.library()
        const n = await svc.note(id)
        const links = await svc.backlinks(id)
        const meta = { ...noteLine(lib, n), tags: n.tags.join(', ') || null, linkedFrom: links.map((l) => `${l.title || 'Untitled'} (${l.id})`).join('; ') || null }
        return text(`---\n${Object.entries(meta).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n# ${n.title || 'Untitled'}\n\n${toMarkdown(n.content)}`)
      }),
  )

  server.registerTool(
    'create_note',
    {
      title: 'Create a note',
      description: 'Creates a note from Markdown (tables and image links included). Do not repeat the title as a heading in the body.',
      inputSchema: {
        title: z.string().max(300),
        markdown: z.string().max(500_000).default(''),
        project: z.string().optional().describe('Project id or path. Omit to leave the note outside any project.'),
        starred: z.boolean().optional(),
        important: z.boolean().optional(),
        tags: z.array(z.string().max(40)).max(20).optional(),
      },
      annotations: rw,
    },
    ({ title, markdown, project, starred, important, tags }) =>
      guard(async () => {
        const lib = await svc.library()
        const p = project ? resolveProject(lib, project) : undefined
        if (project && !p) throw new AppError(404, `No project matches "${project}". Create it first with create_project.`)
        const n = svc.createNote({ title, markdown, projectId: p?.id ?? null, starred, important, tags }, SOURCE)
        return json({ created: { id: n.id, title: n.title, project: p ? pathOf(lib, p.id) : null } })
      }),
  )

  server.registerTool(
    'update_note',
    {
      title: 'Update a note',
      description:
        'Changes a note. Use append_markdown to add to the end, or markdown to replace the whole body. ' +
        'The previous version is kept in the note history either way.',
      inputSchema: {
        id: z.string(),
        title: z.string().max(300).optional(),
        markdown: z.string().max(500_000).optional().describe('Replaces the entire body'),
        append_markdown: z.string().max(500_000).optional().describe('Added after the current body'),
        project: z.string().optional().describe('Move to this project id or path; "none" for no project'),
        starred: z.boolean().optional(),
        important: z.boolean().optional(),
        tags: z.array(z.string().max(40)).max(20).optional().describe('Replaces the note tags'),
      },
      annotations: rw,
    },
    ({ id, title, markdown, append_markdown, project, starred, important, tags }) =>
      guard(async () => {
        if (markdown !== undefined && append_markdown !== undefined) throw new AppError(400, 'Use markdown or append_markdown, not both')
        const lib = await svc.library()
        let projectId: string | null | undefined
        if (project !== undefined) {
          if (project === 'none') projectId = null
          else {
            const p = resolveProject(lib, project)
            if (!p) throw new AppError(404, `No project matches "${project}"`)
            projectId = p.id
          }
        }
        let content
        if (markdown !== undefined) content = fromMarkdown(markdown)
        if (append_markdown !== undefined) {
          const cur = await svc.note(id)
          const add = fromMarkdown(append_markdown).content ?? []
          const base = (cur.content?.content ?? []).filter((b, i, a) => !(i === a.length - 1 && b.type === 'paragraph' && !b.content?.length))
          content = { type: 'doc', content: [...base, ...add] }
        }
        const n = svc.updateNote(id, { title, content, projectId, starred, important, tags }, SOURCE)
        return json({ updated: { id: n.id, title: n.title, words: n.words, version: n.version } })
      }),
  )

  server.registerTool(
    'trash_note',
    {
      title: 'Move a note to the Trash',
      description: 'Moves a note to the Trash. It can be restored with restore_note.',
      inputSchema: { id: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    ({ id }) => guard(() => json({ trashed: svc.trashNote(id, SOURCE).id })),
  )

  server.registerTool(
    'restore_note',
    { title: 'Restore a note', description: 'Brings a note back from the Trash.', inputSchema: { id: z.string() }, annotations: rw },
    ({ id }) => guard(() => json({ restored: svc.restoreNote(id, SOURCE).id })),
  )

  server.registerTool(
    'list_revisions',
    { title: 'Note history', description: 'Earlier versions of a note, newest first.', inputSchema: { id: z.string() }, annotations: ro },
    ({ id }) => guard(() => json(svc.revisions(id).map((r) => ({ revisionId: r.id, title: r.title, words: r.words, reason: r.source, at: new Date(r.createdAt).toISOString() })))),
  )

  server.registerTool(
    'get_revision',
    {
      title: 'Read an earlier version',
      description: 'An earlier version of a note as Markdown, to compare before restoring.',
      inputSchema: { revisionId: z.number().int() },
      annotations: ro,
    },
    ({ revisionId }) =>
      guard(() => {
        const r = svc.revision(revisionId)
        return text(`---\nrevisionId: ${r.id}\nnoteId: ${r.noteId}\nsaved: ${new Date(r.createdAt).toISOString()}\n---\n\n# ${r.title || 'Untitled'}\n\n${toMarkdown(r.content)}`)
      }),
  )

  server.registerTool(
    'restore_revision',
    {
      title: 'Restore an earlier version',
      description: 'Puts an earlier version back. The current version is saved to history first.',
      inputSchema: { id: z.string(), revisionId: z.number().int() },
      annotations: rw,
    },
    ({ id, revisionId }) => guard(() => json({ restored: svc.restoreRevision(id, revisionId, SOURCE).version })),
  )

  return server
}
