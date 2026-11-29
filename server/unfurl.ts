import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/*
 * Link previews for bookmark blocks: title, description and image of a web
 * page. Only runs when someone asks for a bookmark, never while typing.
 * Guards: http(s) only, no private or local addresses (checked again on every
 * redirect), a short timeout and a size cap.
 */

export interface Preview {
  url: string
  title: string | null
  description: string | null
  image: string | null
}

const MAX_BYTES = 512 * 1024

export function isPrivate(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase()
    if (v.startsWith('::ffff:')) return isPrivate(v.slice(7))
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')
  }
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
}

async function checkHost(url: URL) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only web links can be previewed')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
  if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new Error('That address is not on the public web')
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim()

/** Reads Open Graph / Twitter / <title> metadata from HTML. */
export function parseMeta(html: string, base: string): Omit<Preview, 'url'> {
  const meta = (names: string[]) => {
    for (const n of names) {
      const re = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*>`, 'i')
      const tag = re.exec(html)?.[0]
      const content = tag && /content=["']([^"']*)["']/i.exec(tag)?.[1]
      if (content) return decode(content)
    }
    return null
  }
  const title = meta(['og:title', 'twitter:title']) ?? (/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ? decode(/<title[^>]*>([^<]*)<\/title>/i.exec(html)![1]) : null)
  let image = meta(['og:image', 'twitter:image'])
  try {
    if (image) image = new URL(image, base).toString()
    if (image && !/^https?:/.test(image)) image = null
  } catch {
    image = null
  }
  return { title: title?.slice(0, 300) || null, description: meta(['og:description', 'description', 'twitter:description'])?.slice(0, 500) ?? null, image }
}

export async function unfurl(raw: string): Promise<Preview> {
  let url = new URL(raw)
  for (let hop = 0; hop < 4; hop++) {
    await checkHost(url)
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000), headers: { 'user-agent': 'Sonatelle link preview', accept: 'text/html' } })
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = new URL(res.headers.get('location')!, url)
      continue
    }
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) return { url: url.toString(), title: null, description: null, image: null }
    // Read only the start of the page: the metadata lives in <head>.
    const reader = res.body!.getReader()
    let html = ''
    let size = 0
    const dec = new TextDecoder()
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      html += dec.decode(value, { stream: true })
      if (/<\/head>/i.test(html)) break
    }
    reader.cancel().catch(() => {})
    return { url: url.toString(), ...parseMeta(html, url.toString()) }
  }
  throw new Error('Too many redirects')
}
