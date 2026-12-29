import { chromium } from 'playwright'

const url = process.env.STAGECAM_URL || 'http://127.0.0.1:5174/'

const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage()
page.on('console', (msg) => {
  const t = msg.type()
  if (t === 'error' || t === 'warning' || msg.text().includes('[ort]')) {
    console.log(`[console.${t}]`, msg.text())
  }
})
page.on('pageerror', (err) => console.log('[pageerror]', err.message))

await page.goto(url, { waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'Run accuracy probe on sample' }).click()

// Probe can take several minutes
const deadline = Date.now() + 12 * 60 * 1000
let result = null
while (Date.now() < deadline) {
  const text = await page.locator('body').innerText()
  if (text.includes('locked=')) {
    const line = text.split('\n').find((l) => l.includes('locked='))
    result = line
    break
  }
  if (text.includes('failed') || text.includes('ERR:')) {
    result = text.slice(-500)
    break
  }
  const status = text.match(/Tracking[^\n]+|Accuracy[^\n]+|Detect[^\n]+/)
  if (status) console.log(status[0])
  await page.waitForTimeout(5000)
}

console.log('RESULT:', result)
await browser.close()
if (!result || !result.includes('locked=')) process.exit(2)
