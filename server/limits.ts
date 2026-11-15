import type { MiddlewareHandler } from 'hono'

/** Token-bucket rate limit, keyed per client. Keeps a runaway agent loop from flooding writes. */
export function rateLimit(opts: { perSec: number; burst: number; key: (c: Parameters<MiddlewareHandler>[0]) => string; only?: (method: string) => boolean }): MiddlewareHandler {
  const buckets = new Map<string, { tokens: number; at: number }>()
  setInterval(() => {
    const cutoff = Date.now() - 60_000
    for (const [k, b] of buckets) if (b.at < cutoff) buckets.delete(k)
  }, 60_000).unref()

  return async (c, next) => {
    if (opts.only && !opts.only(c.req.method)) return next()
    const k = opts.key(c)
    const now = Date.now()
    const b = buckets.get(k) ?? { tokens: opts.burst, at: now }
    b.tokens = Math.min(opts.burst, b.tokens + ((now - b.at) / 1000) * opts.perSec)
    b.at = now
    if (b.tokens < 1) {
      buckets.set(k, b)
      c.header('Retry-After', '1')
      return c.json({ error: 'Too many changes at once. Slow down a little.' }, 429)
    }
    b.tokens -= 1
    buckets.set(k, b)
    return next()
  }
}
