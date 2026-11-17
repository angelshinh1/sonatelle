import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { apiRoutes, countRequests, metricsRoute } from './api.ts'
import { requireAuth } from './auth.ts'
import { Backups } from './backup.ts'
import { Cache } from './cache.ts'
import { config } from './config.ts'
import { openPrimary } from './db.ts'
import { EventBus } from './events.ts'
import { rateLimit } from './limits.ts'
import { log } from './log.ts'
import { buildMcpServer } from './mcp.ts'
import { Mirror } from './mirror.ts'
import { Service } from './service.ts'

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

const opened = openPrimary({ primary: config.primaryDb, replica: config.replicaDb, snapshotDir: config.snapshotDir })
const cache = new Cache({ redisUrl: config.redisUrl, ttlSec: config.cacheTtlSec })
const bus = new EventBus(opened.db, cache.redis)
const backups = new Backups(opened.db, {
  replica: config.replicaDb,
  dir: config.snapshotDir,
  everyMin: config.snapshotEveryMin,
  keepRecent: config.snapshotKeepRecent,
  keepDays: config.snapshotKeepDays,
  replicaDelayMs: config.replicaDelayMs,
})
// The mirror reads everything through the service, which isn't built yet.
let service!: Service
const mirror = new Mirror(
  { dir: config.mirrorDir, remote: config.mirrorRemote, delayMs: config.mirrorDelayMs, enabled: config.mirrorEnabled, uploadsDir: config.uploadsDir },
  () => service.everything(),
)
service = new Service(opened.db, config.replicaDb, cache, bus, backups, mirror, {
  revisionsPerNote: config.revisionsPerNote,
  revisionEveryMs: config.revisionEveryMin * 60_000,
})

if (opened.created) {
  service.seedSamples()
  log.info('wrote sample projects into the new library')
}

bus.start()
backups.start()
mirror.touched()

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

const app = new Hono()

// The one inline script in index.html (theme before first paint) gets a CSP hash.
const indexHtml = existsSync(`${config.staticDir}/index.html`) ? readFileSync(`${config.staticDir}/index.html`, 'utf8') : null
const inlineHashes = [...(indexHtml?.matchAll(/<script>([\s\S]*?)<\/script>/g) ?? [])].map(
  (m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`,
)
const csp = [
  "default-src 'self'",
  `script-src 'self' ${inlineHashes.join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  // Agents may link images on the web by URL, so https images are allowed.
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')

app.use('*', async (c, next) => {
  const started = performance.now()
  const rid = c.req.header('x-request-id') ?? randomUUID()
  c.header('X-Request-Id', rid)
  await next()
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Frame-Options', 'DENY')
  c.header('Content-Security-Policy', csp)
  const ms = Math.round(performance.now() - started)
  const line = { rid, method: c.req.method, path: c.req.path, status: c.res.status, ms }
  if (c.req.method === 'GET' && c.res.status < 400) log.debug(line, 'request')
  else log.info(line, 'request')
})
app.use('*', countRequests())

app.route('/api', apiRoutes({ config, service, cache, bus, backups, mirror, recoveredFrom: opened.recoveredFrom }))
app.route('/metrics', metricsRoute(config.token))

// MCP over Streamable HTTP, stateless: a fresh server per request.
// Same size and rate limits as the app, so a runaway agent loop can't flood writes.
const mcpLimit = rateLimit({ perSec: config.writeRatePerSec, burst: config.writeRatePerSec * 2, key: () => 'mcp', only: (m) => m === 'POST' })
const mcpBody = bodyLimit({ maxSize: config.bodyLimitBytes, onError: (c) => c.json({ error: 'That is too big to save in one go' }, 413) })
app.all('/mcp', requireAuth(config.token), mcpBody, mcpLimit, async (c) => {
  const server = buildMcpServer(service, config)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  const res = await transport.handleRequest(c.req.raw)
  return res
})

// The built web app, with a fallback to index.html for client routes.
if (indexHtml) {
  const root = relative(process.cwd(), config.staticDir) || '.'
  app.use('/assets/*', async (c, next) => {
    await next()
    c.header('Cache-Control', 'public, max-age=31536000, immutable')
  })
  app.use('*', serveStatic({ root }))
  app.get('*', (c) => {
    c.header('Cache-Control', 'no-cache')
    return c.html(indexHtml)
  })
} else {
  app.get('/', (c) => c.text('Sonatelle API is running. Build the web app with `npm run build`, or use `npm run dev` for the dev server.'))
}

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  log.info(
    {
      url: `http://${info.address}:${info.port}`,
      data: config.dataDir,
      redis: config.redisUrl ? 'configured' : 'off',
      auth: config.token ? 'token' : 'open',
      mirror: config.mirrorEnabled ? (config.mirrorRemote ? 'git + push' : 'git') : 'off',
      recoveredFrom: opened.recoveredFrom,
    },
    'sonatelle is up',
  )
  if (!config.token && config.host !== '127.0.0.1' && config.host !== 'localhost')
    log.warn('listening beyond localhost with no SONATELLE_TOKEN set: anyone who can reach this port can edit your notes')
})

/* ------------------------------------------------------------------ */
/* Shutdown: finish backups before letting go                          */
/* ------------------------------------------------------------------ */

let stopping = false
async function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  log.info({ signal }, 'shutting down')
  const force = setTimeout(() => process.exit(1), 20_000)
  server.close()
  bus.stop()
  backups.stop()
  try {
    await bus.drain()
    await mirror.flush()
    await backups.syncReplica()
    if (backups.isDirty) await backups.snapshot('shutdown')
  } catch (e) {
    log.error({ err: e }, 'error while finishing backups')
  }
  await cache.close()
  opened.db.close()
  clearTimeout(force)
  process.exit(0)
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('unhandledRejection', (e) => log.error({ err: e }, 'unhandled rejection'))
