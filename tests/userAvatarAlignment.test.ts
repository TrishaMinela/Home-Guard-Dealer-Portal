import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import playwright, { type Browser } from 'playwright-core'

const port = 5324
const origin = `http://127.0.0.1:${port}`
const css = readFileSync('src/App.css', 'utf8')
const detail = readFileSync('src/styles/dealerDetail.css', 'utf8')

let server: ChildProcess | undefined
let browser: Browser | undefined

async function startServer() {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let log = ''
  server.stdout?.on('data', (chunk) => { log += String(chunk) })
  server.stderr?.on('data', (chunk) => { log += String(chunk) })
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
  if (server?.pid) try { process.kill(-server.pid) } catch { /* already gone */ }
})

test('the first-column rule no longer forces the avatar row or its circle to display:block', () => {
  assert.doesNotMatch(css, /\.dealer-user-access td:first-child span \{ display: block; \}/)
  assert.match(css, /\.dealer-user-access td:first-child \.dd-user > span:not\(\.dd-user__icon\) \{ display: block; \}/)
  assert.match(detail, /\.dd-user \{ display: flex; align-items: center;/)
  assert.match(detail, /\.dd-user__icon \{[\s\S]*display: flex; align-items: center; justify-content: center; flex-shrink: 0;/)
})

test('Team Management and Internal Users lists do not use the Dealer Users avatar markup', () => {
  const team = readFileSync('src/pages/DealerTeamPage.tsx', 'utf8')
  const internal = readFileSync('src/pages/InternalUsersPage.tsx', 'utf8')
  assert.doesNotMatch(team, /dd-user__icon/)
  assert.doesNotMatch(internal, /dd-user__icon/)
  assert.equal((readFileSync('src/components/DealerUserAccess.tsx', 'utf8').match(/dd-user__icon/g) ?? []).length, 1)
})

for (const width of [1440, 390] as const) {
  test(`the user icon is centered in its circle and the circle sits beside the text at ${width}px`, async () => {
    const page = await browser!.newPage({ viewport: { width, height: width === 1440 ? 900 : 844 } })
    await page.goto(`${origin}/#dealer-access-harness`, { waitUntil: 'networkidle' })
    await page.locator('.dd-user').first().waitFor()
    const rows = await page.evaluate(() => {
      return [...document.querySelectorAll('.dd-user')].map((row) => {
        const icon = row.querySelector('.dd-user__icon') as HTMLElement
        const svg = icon.querySelector('svg') as SVGElement
        const text = icon.nextElementSibling as HTMLElement
        const email = text.querySelector('strong') as HTMLElement
        const ir = icon.getBoundingClientRect()
        const sr = svg.getBoundingClientRect()
        const tr = text.getBoundingClientRect()
        const er = email.getBoundingClientRect()
        const mid = (a: DOMRect, b: DOMRect) => Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2)
        return {
          iconDisplay: getComputedStyle(icon).display,
          rowDisplay: getComputedStyle(row).display,
          square: Math.abs(ir.width - ir.height) < 0.5 && ir.width >= 27 && ir.width <= 29,
          leftPad: +(sr.left - ir.left).toFixed(2),
          rightPad: +(ir.right - sr.right).toFixed(2),
          topPad: +(sr.top - ir.top).toFixed(2),
          bottomPad: +(ir.bottom - sr.bottom).toFixed(2),
          textBeside: tr.left >= ir.right - 0.5,
          emailOverlapsIcon: !(er.right <= ir.left + 0.5 || er.left >= ir.right - 0.5 || er.bottom <= ir.top + 0.5 || er.top >= ir.bottom - 0.5),
          verticallyCentered: mid(ir, tr) <= 2 || mid(ir, er) <= 2,
        }
      })
    })
    assert.ok(rows.length >= 2, `expected user rows, got ${rows.length}`)
    for (const [i, row] of rows.entries()) {
      assert.equal(row.rowDisplay, 'flex', `row ${i} display`)
      assert.equal(row.iconDisplay, 'flex', `icon ${i} display`)
      assert.ok(row.square, `icon ${i} is a fixed square`)
      assert.ok(Math.abs(row.leftPad - row.rightPad) <= 1, `icon ${i} horizontally centered (${row.leftPad} vs ${row.rightPad})`)
      assert.ok(Math.abs(row.topPad - row.bottomPad) <= 1, `icon ${i} vertically centered (${row.topPad} vs ${row.bottomPad})`)
      assert.ok(row.leftPad >= 6, `icon ${i} is inset in the circle`)
      assert.ok(row.textBeside, `text ${i} sits beside the circle`)
      assert.equal(row.emailOverlapsIcon, false, `email ${i} must not overlap the circle`)
      assert.ok(row.verticallyCentered, `text ${i} is vertically centered with the circle`)
    }
    await page.close()
  })
}
