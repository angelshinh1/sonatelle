/** Thin fetch wrapper for the Sonatelle server. */

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Thrown when the server can't be reached at all. */
export class OfflineError extends Error {}

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 12)
}

export const uid = makeId

/** One id per browser tab, so the server can tell whose change an event was. */
export const clientId = (() => {
  try {
    const k = 'sonatelle:client'
    const v = sessionStorage.getItem(k) ?? makeId().replace(/-/g, '').slice(0, 20)
    sessionStorage.setItem(k, v)
    return v
  } catch {
    return makeId().replace(/-/g, '').slice(0, 20)
  }
})()

export async function api<T = unknown>(method: string, path: string, body?: unknown, opts: { timeoutMs?: number } = {}): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15_000)
  let res: Response
  try {
    res = await fetch('./api' + path, {
      method,
      headers: { 'x-client-id': clientId, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      signal: ctrl.signal,
    })
  } catch {
    throw new OfflineError('Server unreachable')
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 204) return undefined as T
  const text = await res.text()
  const data = text ? JSON.parse(text) : undefined
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string })?.error ?? res.statusText)
  return data as T
}
