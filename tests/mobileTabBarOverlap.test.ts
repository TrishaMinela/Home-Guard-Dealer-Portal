import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright from 'playwright-core'

// Synthetic preview harness only (#dealer-detail-preview); no Supabase, no real dealers.
const port = 7012
const origin = `http://127.0.0.1:${port}`
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

async function startServer() {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let log = ''
  server.stdout?.on('data', (chunk) => { log += chunk })
  server.stderr?.on('data', (chunk) => { log += chunk })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${origin}/`)).ok) return
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(log || 'Portal dev server did not start')
}

test.before(async () => {
  await startServer()
  browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

// Mirror AdminLayout: the admin top bar is a sibling of .portal-main, and .portal-main is the scroll container.
async function addAdminTopBar(page: playwright.Page) {
  await page.evaluate(() => {
    const shell = document.querySelector('.portal-shell')!
    shell.classList.add('portal-shell--admin')
    const bar = document.createElement('header')
    bar.className = 'admin-topbar'
    bar.innerHTML = '<div class="admin-brand admin-brand--bar"><div class="brand-mark brand-mark--admin">HG</div></div><button class="admin-menu" type="button"><span></span><span></span><span></span></button>'
    shell.prepend(bar)
  })
}

for (const width of [390, 768, 1440]) {
  // Company is too short to scroll the tabs off their natural spot at 1440, so desktop checks the longer tabs.
  for (const section of width >= 1000 ? ['marketing', 'access'] : ['company', 'marketing', 'access']) {
    test(`stuck dealer tabs sit flush under the top bar at ${width}px on ${section}`, async () => {
      const page = await browser!.newPage({ viewport: { width, height: width < 700 ? 844 : width < 1000 ? 1024 : 700 } })
      await page.goto(`${origin}/?section=${section}#dealer-detail-preview`, { waitUntil: 'networkidle' })
      await page.locator('.dd-section-bar').waitFor()
      await addAdminTopBar(page)
      const naturalOffset = await page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>('.portal-main')!
        return document.querySelector('.dd-section-bar')!.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      })
      await page.evaluate(() => { const scroller = document.querySelector<HTMLElement>('.portal-main')!; scroller.scrollTop = scroller.scrollHeight })
      await page.waitForTimeout(100)
      const box = await page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>('.portal-main')!
        const bar = document.querySelector<HTMLElement>('.dd-section-bar')!.getBoundingClientRect()
        const port = scroller.getBoundingClientRect()
        // Whatever is painted just above the tabs must be the top bar or the tabs, never scrolled page content.
        const probe = document.elementFromPoint(port.width / 2, Math.max(port.top, bar.top) - 1)
        return {
          scrolled: scroller.scrollTop,
          barTop: bar.top,
          portTop: port.top,
          aboveIsChrome: !probe || !!probe.closest('.admin-topbar, .dd-section-bar'),
        }
      })
      await page.close()
      assert.ok(box.scrolled > naturalOffset + 20, `scrolled past the tabs (${box.scrolled} > ${naturalOffset})`)
      assert.equal(Math.round(box.barTop), Math.round(box.portTop))
      assert.ok(box.aboveIsChrome, 'no page content shows above the stuck tabs')
    })
  }
}
