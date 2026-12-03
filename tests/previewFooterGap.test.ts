import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Page } from 'playwright-core'

// Regression: in the Branding Studio's website preview the footer must sit right after the page content (no big blank band),
// in Desktop and Mobile and in Draft and Saved, however many times the modes are switched.

const port = 5311
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

test.before(async () => {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  const deadline = Date.now() + 30000
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break } catch { /* starting */ }
    if (Date.now() > deadline) throw new Error('Portal dev server did not start')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

async function open(width: number, height: number) {
  const context = await browser!.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
  await context.route('https://example.supabase.co/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/?section=branding#dealer-detail-preview`, { waitUntil: 'networkidle' })
  await page.locator('.branding-studio__preview .db-appearance-preview footer').waitFor()
  // A pending (unsaved) placement change turns on the Saved view, so both Draft and Saved can be measured.
  await page.locator('label.studio-placement__card:has(input:not(:checked))').first().evaluate((label) => (label as HTMLElement).click())
  await toggle(page, 'Saved').waitFor()
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('.branding-studio__preview-card .is-saved')?.disabled)
  await page.waitForTimeout(400)
  return { page, context }
}

const toggle = (page: Page, name: string) => page.locator('.branding-studio__preview-card').getByRole('button', { name, exact: true })

/** Gaps in screen pixels, measured on what the preview actually draws. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const shell = document.querySelector<HTMLElement>('.branding-studio__preview .db-preview-shell')!
    const root = document.querySelector<HTMLElement>('.branding-studio__preview .db-appearance-preview')!
    const main = root.querySelector<HTMLElement>(':scope > main')!
    const footer = root.querySelector<HTMLElement>(':scope > footer')!
    const scale = root.getBoundingClientRect().height / root.offsetHeight
    const reserved = parseFloat(getComputedStyle(shell, '::after').height) || 0
    const visible = shell.clientHeight - reserved
    const gap = footer.getBoundingClientRect().top - main.getBoundingClientRect().bottom
    const stretched = root.getBoundingClientRect().height
    root.style.minHeight = ''
    const natural = root.getBoundingClientRect().height
    root.style.minHeight = `${Math.ceil(stretched / scale)}px`
    return { gap: Math.round(gap * 10) / 10, stretched: Math.round(stretched), natural: Math.round(natural), visible: Math.round(visible), scale: Math.round(scale * 1000) / 1000 }
  })
}

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`preview footer sits right after the content at ${width}x${height}, in Desktop/Mobile and Draft/Saved, after repeated switching`, async () => {
    const { page, context } = await open(width, height)
    const steps: Array<[string, string]> = [['Desktop', 'Draft'], ['Mobile', 'Draft'], ['Desktop', 'Saved'], ['Mobile', 'Saved'], ['Desktop', 'Draft'], ['Mobile', 'Saved'], ['Desktop', 'Saved'], ['Mobile', 'Draft'], ['Desktop', 'Draft']]
    for (const [mode, source] of steps) {
      await toggle(page, mode).click()
      await toggle(page, source).click()
      await page.waitForTimeout(350)
      const m = await measure(page)
      const label = `${width}px ${mode}/${source} ${JSON.stringify(m)}`
      assert.ok(m.gap >= -1 && m.gap <= 1, `footer directly follows the last section: ${label}`)
      // The page is never taller than its content or the visible preview, whichever is larger (no leftover stretch from a previous mode).
      assert.ok(m.stretched <= Math.max(m.natural, m.visible) + 3, `no extra blank height: ${label}`)
      // Taller content still scrolls inside the preview, and the footer is reachable at the end.
      const end = await page.locator('.branding-studio__preview .db-preview-shell').evaluate((shell) => {
        shell.scrollTop = shell.scrollHeight
        const footer = shell.querySelector('footer')!.getBoundingClientRect()
        const box = shell.getBoundingClientRect()
        return { scrolls: shell.scrollHeight > shell.clientHeight + 1, footerBottomInView: footer.bottom <= box.bottom + 1 && footer.top >= box.top - 1 }
      })
      assert.ok(end.footerBottomInView, `footer reachable at the end of the preview scroll: ${label}`)
      await page.locator('.branding-studio__preview .db-preview-shell').evaluate((shell) => { shell.scrollTop = 0 })
    }
    await context.close()
  })
}
