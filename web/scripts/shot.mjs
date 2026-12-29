// Local screenshot helper: serves web/dist through Playwright routing so no port is needed.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

const dist = path.resolve('dist')
const out = process.env.OUT || '/tmp/stagecam-hero.png'
const width = Number(process.env.W || 1200)
const height = Number(process.env.H || 900)
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({
  viewport: { width, height },
  deviceScaleFactor: 2,
})
await page.route('**/*', async (route) => {
  const url = new URL(route.request().url())
  if (!url.hostname.endsWith('stagecam.local')) return route.abort()
  let p = url.pathname
  if (p.endsWith('/')) p += 'index.html'
  const file = path.join(dist, decodeURIComponent(p))
  if (!existsSync(file)) return route.fulfill({ status: 404, body: 'missing' })
  const body = await readFile(file)
  const ext = path.extname(file)
  await route.fulfill({
    status: 200,
    contentType: mime[ext] || 'application/octet-stream',
    body,
  })
})
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console.error]', m.text())
})
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.goto('http://stagecam.local/', { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.hero')
await page.waitForTimeout(Number(process.env.WAIT || 1200))
if (process.env.CLIP === 'art') {
  await page.locator('.hero-art').screenshot({ path: out })
} else if (process.env.CLIP === 'hero') {
  await page.locator('.hero').screenshot({ path: out })
} else {
  await page.screenshot({ path: out, fullPage: false })
}
console.log('saved', out)
await browser.close()
