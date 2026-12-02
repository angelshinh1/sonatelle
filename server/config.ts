import { resolve } from 'node:path'

/** All runtime settings come from the environment, with safe defaults. */

const env = process.env

function int(name: string, fallback: number) {
  const v = Number(env[name])
  return Number.isFinite(v) && v > 0 ? v : fallback
}

const dataDir = resolve(env.SONATELLE_DATA_DIR ?? 'data')

export const config = {
  version: '0.3.0',
  port: int('SONATELLE_PORT', int('PORT', 8787)),
  /** Localhost by default. Docker sets 0.0.0.0 and publishes the port to localhost only. */
  host: env.HOST ?? '127.0.0.1',
  /** When set, every API and MCP call needs this token. */
  token: env.SONATELLE_TOKEN?.trim() || null,
  logLevel: env.LOG_LEVEL ?? 'info',

  dataDir,
  primaryDb: resolve(dataDir, 'sonatelle.db'),
  replicaDb: resolve(dataDir, 'sonatelle.replica.db'),
  /** Images added to notes. */
  uploadsDir: resolve(dataDir, 'uploads'),
  /** Replica lag: copy primary to replica this long after the last write. */
  replicaDelayMs: int('REPLICA_DELAY_MS', 2_000),

  redisUrl: env.REDIS_URL?.trim() || null,
  cacheTtlSec: int('CACHE_TTL_SEC', 600),

  /** Backup option 1: SQLite snapshots. Point at a synced folder for an off-machine copy. */
  snapshotDir: resolve(env.BACKUP_DIR ?? resolve(dataDir, 'backups')),
  snapshotEveryMin: int('SNAPSHOT_EVERY_MIN', 30),
  snapshotKeepRecent: int('SNAPSHOT_KEEP_RECENT', 48),
  snapshotKeepDays: int('SNAPSHOT_KEEP_DAYS', 30),

  /** Backup option 2: Markdown files in a git repo, optionally pushed to a private remote. */
  mirrorEnabled: env.MIRROR !== 'off',
  mirrorDir: resolve(env.MIRROR_DIR ?? resolve(dataDir, 'mirror')),
  mirrorRemote: env.MIRROR_GIT_REMOTE?.trim() || null,
  mirrorDelayMs: int('MIRROR_DELAY_MS', 15_000),

  revisionsPerNote: int('REVISIONS_PER_NOTE', 100),
  /** A new history entry at most this often while someone keeps typing. */
  revisionEveryMin: int('REVISION_EVERY_MIN', 10),

  staticDir: resolve(env.STATIC_DIR ?? 'dist'),
  /** Chromium for PDF export. The Docker image installs it here. */
  chromiumPath: env.CHROMIUM_PATH?.trim() || '/usr/bin/chromium',
  /** Where headless Chromium finds print.html. Defaults to this server; in development, the Vite server. */
  pdfBaseUrl: env.PDF_BASE_URL?.trim() || null,
  bodyLimitBytes: int('BODY_LIMIT_BYTES', 4 * 1024 * 1024),
  /** Write requests allowed per client per second (burst), to stop a runaway agent. */
  writeRatePerSec: int('WRITE_RATE_PER_SEC', 30),
}

export type Config = typeof config
