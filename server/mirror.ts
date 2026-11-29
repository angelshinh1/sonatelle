import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { promisify } from 'node:util'
import { toMarkdown } from '../shared/markdown.ts'
import type { Note, Project } from '../shared/types.ts'
import { log } from './log.ts'
import { gauge } from './metrics.ts'

/*
 * Backup option 2: a Markdown mirror in git.
 *
 * Every note is written out as a plain .md file, in folders that match the
 * projects, and committed to a git repository a few seconds after changes
 * settle. With MIRROR_GIT_REMOTE set (a private GitHub repo, say) each commit
 * is pushed too. Even if Sonatelle itself is gone, the notes are readable in
 * any editor, and git keeps every past version.
 */

const run = promisify(execFile)

const safe = (s: string) =>
  s
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 80) || 'Untitled'

function frontMatter(n: Note, path: string) {
  const lines = [
    '---',
    `id: ${n.id}`,
    path ? `project: "${path.replace(/"/g, '\\"')}"` : null,
    n.starred ? 'starred: true' : null,
    n.important ? 'important: true' : null,
    n.tags?.length ? `tags: [${n.tags.map((t) => JSON.stringify(t)).join(', ')}]` : null,
    `created: ${new Date(n.createdAt).toISOString()}`,
    `updated: ${new Date(n.updatedAt).toISOString()}`,
    '---',
  ]
  return lines.filter(Boolean).join('\n')
}

export class Mirror {
  private timer: NodeJS.Timeout | null = null
  private running: Promise<void> | null = null
  private again = false
  lastRun: number | null = null
  lastError: string | null = null
  private opts: { dir: string; remote: string | null; delayMs: number; enabled: boolean; uploadsDir?: string }
  private loadAll: () => { projects: Project[]; notes: Note[] }

  constructor(opts: Mirror['opts'], loadAll: Mirror['loadAll']) {
    this.opts = opts
    this.loadAll = loadAll
  }

  get enabled() {
    return this.opts.enabled
  }

  touched() {
    if (!this.opts.enabled) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), this.opts.delayMs)
  }

  async flush(): Promise<void> {
    if (!this.opts.enabled) return
    if (this.timer) clearTimeout(this.timer)
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = this.write()
      .catch((e) => {
        this.lastError = (e as Error).message
        log.error({ err: this.lastError }, 'markdown mirror failed')
      })
      .finally(() => {
        this.running = null
        if (this.again) {
          this.again = false
          this.flush()
        }
      })
    return this.running
  }

  private git(...args: string[]) {
    return run('git', args, { cwd: this.opts.dir, timeout: 60_000 })
  }

  private async ensureRepo() {
    mkdirSync(this.opts.dir, { recursive: true })
    if (!existsSync(join(this.opts.dir, '.git'))) {
      await this.git('init', '-q', '-b', 'main')
      await this.git('config', 'user.name', 'Sonatelle')
      await this.git('config', 'user.email', 'sonatelle@localhost')
    }
    if (this.opts.remote) {
      const { stdout } = await this.git('remote')
      if (stdout.split('\n').includes('origin')) await this.git('remote', 'set-url', 'origin', this.opts.remote)
      else await this.git('remote', 'add', 'origin', this.opts.remote)
    }
  }

  private async write() {
    await this.ensureRepo()
    const { projects, notes } = this.loadAll()
    const byId = new Map(projects.map((p) => [p.id, p]))
    const folder = (pid: string | null): string[] => {
      const out: string[] = []
      let cur = pid ? byId.get(pid) : undefined
      while (cur && out.length < 32) {
        out.unshift(safe(cur.name))
        cur = cur.parentId ? byId.get(cur.parentId) : undefined
      }
      return out
    }

    const wanted = new Map<string, string>()
    for (const n of notes) {
      if (n.deletedAt !== null) continue
      const parts = folder(n.projectId)
      let file = join(this.opts.dir, ...parts, safe(n.title || 'Untitled') + '.md')
      if (wanted.has(file)) file = file.replace(/\.md$/, ` (${n.id.slice(0, 6)}).md`)
      // Images are copied to /files in the repo, so links point there.
      const md = toMarkdown(n.content).replaceAll('](./api/files/', '](/files/')
      const body = `${frontMatter(n, parts.join('/'))}\n\n# ${n.title || 'Untitled'}\n\n${md}`
      wanted.set(file, body)
    }

    // Write what changed, remove what no longer exists.
    for (const [file, body] of wanted) {
      if (existsSync(file) && readFileSync(file, 'utf8') === body) continue
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, body)
    }
    const sweep = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'files') continue
        const p = join(dir, entry.name)
        if (entry.isDirectory()) {
          sweep(p)
          if (!readdirSync(p).length) rmdirSync(p)
        } else if (entry.name.endsWith('.md') && !wanted.has(p)) rmSync(p)
      }
    }
    sweep(this.opts.dir)

    if (this.opts.uploadsDir && existsSync(this.opts.uploadsDir)) cpSync(this.opts.uploadsDir, join(this.opts.dir, 'files'), { recursive: true })
    await this.git('add', '-A')
    const changed = await this.git('diff', '--cached', '--quiet').then(
      () => false,
      () => true,
    )
    if (changed) {
      const { stdout } = await this.git('diff', '--cached', '--name-only')
      const files = stdout.trim().split('\n').filter(Boolean)
      const summary = files.length === 1 ? relative('.', files[0]) : `${files.length} files`
      await this.git('commit', '-q', '-m', `Update ${summary}`)
    }
    if (this.opts.remote && changed) {
      try {
        await this.git('push', '-q', 'origin', 'HEAD:main')
      } catch (e) {
        this.lastError = `push failed: ${(e as Error).message.split('\n')[0]}`
        log.warn({ err: this.lastError }, 'mirror push failed, will retry on the next change')
        this.lastRun = Date.now()
        return
      }
    }
    this.lastError = null
    this.lastRun = Date.now()
    gauge('sonatelle_backup_last_success_seconds', Math.floor(Date.now() / 1000), { kind: 'mirror' })
  }
}
