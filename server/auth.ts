import { createHash, timingSafeEqual } from 'node:crypto'
import type { Context, MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'

/*
 * Optional access control. Off when SONATELLE_TOKEN is unset, which is fine
 * on localhost or a private Tailscale network. When set:
 *   - agents send `Authorization: Bearer <token>`;
 *   - the browser unlocks once with the token and gets an HttpOnly cookie.
 */

export const SESSION_COOKIE = 'sonatelle_session'

const sha = (s: string) => createHash('sha256').update(s).digest()

function same(a: string, b: string) {
  const x = sha(a)
  const y = sha(b)
  return timingSafeEqual(x, y)
}

export function sessionValue(token: string) {
  return createHash('sha256').update('sonatelle-session:' + token).digest('hex')
}

export function isAuthed(c: Context, token: string | null): boolean {
  if (!token) return true
  const header = c.req.header('authorization')
  if (header?.startsWith('Bearer ') && same(header.slice(7).trim(), token)) return true
  const cookie = getCookie(c, SESSION_COOKIE)
  return !!cookie && same(cookie, sessionValue(token))
}

export function requireAuth(token: string | null): MiddlewareHandler {
  return async (c, next) => {
    if (!isAuthed(c, token)) return c.json({ error: 'Locked. Unlock Sonatelle with its access token.' }, 401)
    await next()
  }
}

export function checkToken(given: string, token: string) {
  return same(given.trim(), token)
}
