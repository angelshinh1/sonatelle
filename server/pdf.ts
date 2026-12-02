import { existsSync } from 'node:fs'
import { z } from 'zod'
import type { Note } from '../shared/types.ts'
import { sessionValue, SESSION_COOKIE } from './auth.ts'
import type { Config } from './config.ts'
import { log } from './log.ts'
import { AppError } from './service.ts'

/*
 * Export as PDF: headless Chromium opens print.html (one note, read only, in
 * the app's own editor and styles) and prints it. The PDF downloads directly,
 * text stays selectable, and no browser header or footer is ever added.
 */

export const PdfOptions = z.object({
  paper: z.enum(['A4', 'Letter']).default('A4'),
  orientation: z.enum(['portrait', 'landscape']).default('portrait'),
  margins: z.enum(['narrow', 'normal', 'wide']).default('normal'),
  size: z.enum(['small', 'medium', 'large']).default('medium'),
  title: z.boolean().default(true),
  numbers: z.boolean().default(true),
  details: z.boolean().default(false),
  expand: z.boolean().default(true),
  font: z.enum(['serif', 'sans', 'book', 'mono']).default('serif'),
  preset: z.string().max(20).regex(/^[a-z]+$/).default('paper'),
})
export type PdfOptions = z.infer<typeof PdfOptions>

const MARGINS = { narrow: '12mm', normal: '20mm', wide: '28mm' }

function chromiumPath(config: Config) {
  const path = config.chromiumPath
  if (!path || !existsSync(path)) throw new AppError(503, 'PDF export needs Chromium on the server. Set CHROMIUM_PATH, or use the Docker image.')
  return path
}

// One export at a time: each is a whole browser, and this is a small server.
let queue: Promise<unknown> = Promise.resolve()

export function renderPdf(config: Config, note: Note, opts: PdfOptions): Promise<Uint8Array> {
  const run = queue.then(() => render(config, note, opts))
  queue = run.catch(() => {})
  return run
}

async function render(config: Config, note: Note, opts: PdfOptions): Promise<Uint8Array> {
  const { chromium } = await import('playwright-core')
  const origin = config.pdfBaseUrl ?? `http://127.0.0.1:${config.port}`
  const browser = await chromium.launch({ executablePath: chromiumPath(config), args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const context = await browser.newContext({ colorScheme: 'light' })
    // Images uploaded to notes sit behind the access token. A cookie is only ever sent to this server.
    if (config.token) await context.addCookies([{ name: SESSION_COOKIE, value: sessionValue(config.token), url: origin }])
    const page = await context.newPage()
    await page.addInitScript((data) => Object.assign(globalThis, { __print: data }), { note, opts })
    page.on('pageerror', (e) => log.warn({ err: e.message }, 'pdf page error'))
    await page.goto(`${origin}/print.html`, { waitUntil: 'load', timeout: 20_000 })
    await page.waitForFunction(() => (globalThis as { __ready?: boolean }).__ready === true, null, { timeout: 20_000 })
    const footer = '<div style="width:100%;text-align:center;font:9px sans-serif;color:#777"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'
    return await page.pdf({
      format: opts.paper,
      landscape: opts.orientation === 'landscape',
      margin: { top: MARGINS[opts.margins], bottom: MARGINS[opts.margins], left: MARGINS[opts.margins], right: MARGINS[opts.margins] },
      printBackground: true,
      displayHeaderFooter: opts.numbers,
      headerTemplate: '<span></span>',
      footerTemplate: opts.numbers ? footer : '<span></span>',
    })
  } finally {
    await browser.close()
  }
}
