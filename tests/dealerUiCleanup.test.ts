import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import playwright from 'playwright-core'

// Dealer Portal visual cleanup, checked in the real PortalLayout with a synthetic dealer and synthetic leads.
// Every Supabase request is answered locally; nothing reaches a real project.
const port = 5283
const supabase = 'https://example.supabase.co'
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

async function startServer() {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabase, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let log = ''
  server.stdout?.on('data', (chunk) => { log += chunk })
  server.stderr?.on('data', (chunk) => { log += chunk })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`)
      if (response.ok) return
    } catch { /* server still starting */ }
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

const dealerId = '99999999-0000-4000-8000-000000000057'
const people = ['Avery Stone', 'Jordan Lee', 'Casey Morgan', 'Riley Park', 'Taylor Brooks']
const leads = people.map((name, index) => {
  const [first, last] = name.split(' ')
  const created = new Date(Date.UTC(2026, 10, 28 - index * 3, 15)).toISOString()
  return {
    id: `00000000-0000-4000-8000-00000000000${index + 1}`, submission_id: null, dealer_id: dealerId, first_name: first, last_name: last,
    email: `${first.toLowerCase()}.${last.toLowerCase()}@example.test`, phone: `555-010${index}`, address: null, city: 'Springfield', state: 'IN',
    zip: `4600${index}`, preferred_contact_method: 'email', project_timeline: null, comments: null, status: index % 2 ? 'contacted' : 'new',
    source: 'visualizer', visualizer_url: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null,
    door_configuration: null, created_at: created, updated_at: created,
  }
})

async function open(path: string, role: 'admin' | 'member', width: number) {
  const context = await browser!.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
  await context.route(`${supabase}/**`, async (route) => {
    const url = route.request().url()
    const firstLeadPage = /\/rest\/v1\/leads\?/.test(url) && !/[?&]or=/.test(url)
    await route.fulfill({ status: 200, contentType: 'application/json', body: firstLeadPage ? JSON.stringify(leads) : '[]' })
  })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/?role=${role}&path=${encodeURIComponent(path)}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  return { page, context }
}

// Visible decorative labels, wherever they sit in the page.
async function visibleEyebrows(page: playwright.Page) {
  return page.evaluate(() => [...document.querySelectorAll('.portal-main .eyebrow')]
    .filter((element) => element.getBoundingClientRect().height > 0)
    .map((element) => element.textContent?.trim()))
}

// Anything that sticks out past the right edge of the page, or past the card that holds it.
async function overflowReport(page: playwright.Page) {
  return page.evaluate(() => {
    const viewport = document.documentElement.clientWidth
    const main = document.querySelector('.portal-main')
    const page = Math.max(document.documentElement.scrollWidth, main?.scrollWidth ?? 0) - viewport
    const clipped = [...document.querySelectorAll('.portal-main .recent-lead > *, .portal-main .metric-card > *')].filter((element) => {
      const box = element.getBoundingClientRect()
      const holder = element.closest('.recent-lead, .metric-card')!.getBoundingClientRect()
      return box.width > 0 && (box.right > holder.right + 1 || box.left < holder.left - 1)
    }).map((element) => element.className || element.tagName)
    return { page, clipped }
  })
}

const widths = [1440, 1024, 768, 390, 375]
const pages: Array<[string, string | RegExp]> = [
  ['/', /^Welcome, /], ['/leads', 'Leads'], ['/marketing', 'Marketing Tools'], ['/company', 'Company Profile'], ['/company/branding', 'Website Branding Studio'], ['/settings', 'Settings'],
]

test('dealer pages show a heading without a repeated all-caps label, at every width, with no sideways scrolling', async () => {
  for (const width of widths) {
    for (const [path, heading] of pages) {
      const { page, context } = await open(path, 'admin', width)
      await page.getByRole('heading', { name: heading, level: 1 }).first().waitFor()
      assert.deepEqual(await visibleEyebrows(page), [], `${String(heading)} at ${width}px`)
      const report = await overflowReport(page)
      assert.ok(report.page <= 0, `${String(heading)} scrolls sideways by ${report.page}px at ${width}px`)
      assert.deepEqual(report.clipped, [], `${String(heading)} clips content at ${width}px`)
      await context.close()
    }
  }
})

test('dealer Members get the same clean pages', async () => {
  for (const width of [1440, 390]) {
    for (const [path, heading] of [['/', /^Welcome, /], ['/leads', 'Leads'], ['/marketing', 'Marketing Tools']] as Array<[string, string | RegExp]>) {
      const { page, context } = await open(path, 'member', width)
      await page.getByRole('heading', { name: heading, level: 1 }).first().waitFor()
      assert.deepEqual(await visibleEyebrows(page), [], `${String(heading)} (Member) at ${width}px`)
      await context.close()
    }
  }
})

test('dashboard metric cards are plain neutral cards with no accent line, and the numbers still show', async () => {
  for (const width of widths) {
    const { page, context } = await open('/', 'admin', width)
    await page.locator('.recent-lead').first().waitFor()
    const cards = await page.locator('.metric-card').evaluateAll((elements) => elements.map((element) => {
      const style = getComputedStyle(element)
      const before = getComputedStyle(element, '::before')
      return {
        accentLine: before.content !== 'none' && before.content !== 'normal',
        topBorder: style.borderTopColor, sideBorder: style.borderLeftColor, topWidth: style.borderTopWidth, radius: style.borderTopLeftRadius,
        background: style.backgroundColor, value: element.querySelector('strong')?.textContent,
      }
    }))
    assert.equal(cards.length, 4)
    for (const card of cards) {
      assert.equal(card.accentLine, false, `accent line at ${width}px`)
      assert.equal(card.topBorder, card.sideBorder, 'top border matches the other sides')
      assert.equal(card.topWidth, '1px')
      assert.equal(card.background, 'rgb(255, 255, 255)')
      assert.equal(card.radius, cards[0].radius)
      assert.match(card.value ?? '', /^\d+$/)
    }
    // Total Contacts and Total Submissions do not depend on today's date.
    assert.equal(cards[0].value, '5')
    assert.equal(cards[3].value, '5')
    await context.close()
  }
})

test('dashboard keeps the recent submissions and its heading without the "Activity" label', async () => {
  const { page, context } = await open('/', 'admin', 1440)
  await page.getByRole('heading', { name: 'Recent Submissions', level: 2 }).waitFor()
  assert.equal(await page.locator('.recent-lead').count(), 5)
  assert.equal(await page.getByText('Activity', { exact: true }).count(), 0)
  await context.close()
})

test('the Home Guard admin cards keep their own gold accent', () => {
  const css = readFileSync('src/App.css', 'utf8')
  assert.match(css, /\.metric-card--admin::before \{[^}]*background: var\(--color-gold\)/)
  assert.doesNotMatch(css, /\.metric-card::before/)
})

// The cleaned-up Dashboard still carries the welcome tutorial's ⓘ button beside the heading, for both roles.
for (const [role, steps] of [['admin', 5], ['member', 3]] as const) {
  test(`${role} Dashboard: no label, no accent border, and the ⓘ Tutorial button beside the heading opens the tutorial`, async () => {
    for (const width of [1440, 390]) {
      const { page, context } = await open('/dashboard', role, width)
      await page.getByRole('heading', { name: /^Welcome, /, level: 1 }).waitFor()
      assert.deepEqual(await visibleEyebrows(page), [], `no all-caps label at ${width}px`)
      const cards = await page.locator('.metric-card').evaluateAll((elements) => elements.map((element) => {
        const style = getComputedStyle(element)
        const before = getComputedStyle(element, '::before')
        return { accent: before.content !== 'none' && before.content !== 'normal', sides: [style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor], width: style.borderTopWidth }
      }))
      assert.equal(cards.length, 4)
      for (const card of cards) {
        assert.equal(card.accent, false)
        assert.equal(new Set(card.sides).size, 1, 'one neutral border color on every side')
        assert.notEqual(card.sides[0], 'rgb(13, 102, 108)', 'not the brand teal')
        assert.equal(card.width, '1px')
      }
      // The ⓘ button sits in the same header as the heading and is not hidden.
      const header = page.locator('.page-header', { has: page.getByRole('heading', { name: /^Welcome, /, level: 1 }) })
      const help = header.getByRole('button', { name: 'Open the Dealer Portal tutorial' })
      assert.equal(await help.count(), 1, `ⓘ button beside the heading at ${width}px`)
      assert.ok(await help.isVisible())
      assert.equal(await page.getByRole('dialog', { name: 'Welcome to Your Dealer Portal!' }).count(), 0, 'an existing account does not get the popup by itself')
      await help.click()
      const dialog = page.getByRole('dialog', { name: 'Welcome to Your Dealer Portal!' })
      await dialog.waitFor()
      await dialog.getByText(`Step 1 of ${steps}`).waitFor()
      assert.ok((await dialog.getByRole('button', { name: 'Next', exact: true }).count()) === 1)
      await context.close()
    }
  })
}
