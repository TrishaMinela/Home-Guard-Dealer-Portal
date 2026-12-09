import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import test from 'node:test'
import playwright, { type BrowserContext, type Page } from 'playwright-core'

// Branding Studio live previews: automatic text contrast, in a real browser. Synthetic colors and dealers only.
// Every Supabase request is answered here from memory and any write is recorded and must stay empty, so nothing leaves
// the machine and nothing is saved. Port 64xx (scratch range). Screenshots go to PREVIEW_CONTRAST_SHOTS when set.
const port = Number(process.env.PREVIEW_CONTRAST_PORT ?? 6437)
const supabase = 'https://example.supabase.co'
const shots = process.env.PREVIEW_CONTRAST_SHOTS ?? ''
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

const CREAM = '#f5f0dc'
const PALE_YELLOW = '#fff9c4'
const PASTEL = '#b5ead7'
const RED = '#d32f2f'
const NAVY = '#0a1f44'
const DARK_GREEN = '#0b3d20'
const BLACK = '#000000'
const WHITE = '#ffffff'
const PALE = [WHITE, CREAM, PALE_YELLOW, PASTEL]
const STRONG = [RED, NAVY, DARK_GREEN, BLACK]

test.before(async () => {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabase, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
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
  if (shots) mkdirSync(shots, { recursive: true })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

type Writes = string[]

async function guard(context: BrowserContext, writes: Writes, row: Record<string, unknown> | null = null) {
  await context.route(`${supabase}/**`, async (route) => {
    const request = route.request()
    const url = request.url()
    if (request.method() !== 'GET' && !/\/auth\/v1\//.test(url)) writes.push(`${request.method()} ${url}`)
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (row && /\/rest\/v1\/home_guard_settings/.test(url)) return json(row)
    return json([])
  })
  await context.route(`http://127.0.0.1:${port}/api/**`, async (route) => {
    writes.push(`${route.request().method()} ${route.request().url()}`)
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })
}

/** What the browser actually paints, plus an independent WCAG implementation (not the app's) to judge it. */
const paint = (page: Page, selector: string) => page.locator(`.db-appearance-preview ${selector}`).first().evaluate((element) => {
  const parse = (value: string) => {
    const [r, g, b, a] = (value.match(/[\d.]+/g) ?? []).map(Number)
    return { r, g, b, a: a ?? 1 }
  }
  const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  const lum = (c: { r: number; g: number; b: number }) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
  const ratio = (x: { r: number; g: number; b: number }, y: { r: number; g: number; b: number }) => {
    const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p)
    return (hi + 0.05) / (lo + 0.05)
  }
  const hex = (c: { r: number; g: number; b: number }) => `#${[c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
  const own = getComputedStyle(element)
  const text = parse(own.color)
  let node: Element | null = element
  let background = { r: 255, g: 255, b: 255 }
  for (; node; node = node.parentElement) {
    const candidate = parse(getComputedStyle(node).backgroundColor)
    if (candidate.a > 0.99) { background = candidate; break }
  }
  return { text: hex(text), background: hex(background), ratio: ratio(text, background), black: ratio({ r: 0, g: 0, b: 0 }, background), white: ratio({ r: 255, g: 255, b: 255 }, background) }
})

async function openHarness(page: Page, query: string) {
  await page.goto(`http://127.0.0.1:${port}/?${query}#appearance-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Door Builder Appearance' }).waitFor()
}

const surfaceTab = (page: Page, name: 'Homepage' | 'Door Builder' | 'Visualizer' | 'Find My Door') => page.locator('.db-preview-shell__toggle[aria-label="Preview page"]').getByRole('button', { name, exact: true }).click()
const widthTab = (page: Page, name: 'Desktop' | 'Mobile') => page.locator('.db-preview-shell__toggle[aria-label="Preview width"]').getByRole('button', { name, exact: true }).click()
// The settings page keeps its preview in a scrolling 40vh box, so the picture is taken in a very tall window.
const shot = async (page: Page, name: string) => {
  if (!shots) return
  await page.addStyleTag({ content: '.db-preview-shell { position: relative; z-index: 50; } .db-preview-frame { background: #fff; }' })
  await page.locator('.db-preview-frame').first().screenshot({ path: `${shots}/${name}.png` })
}

/** Every filled button keeps its color and gets black or white text that reads at least as well as the other choice. */
async function assertButton(page: Page, selector: string, fill: string, label: string) {
  const p = await paint(page, selector)
  assert.equal(p.background, fill, `${label}: the button background is the saved color`)
  assert.ok(p.text === BLACK || p.text === WHITE, `${label}: text is black or white, got ${p.text}`)
  assert.ok(p.ratio >= Math.max(p.black, p.white) - 0.001, `${label}: not the weaker of black and white`)
  assert.ok(p.ratio >= 4.5, `${label}: ${p.ratio.toFixed(2)}:1 reaches AA`)
}

for (const mobile of [false, true]) {
  const size = mobile ? 'mobile' : 'desktop'

  test(`Button colors (${size}): light colors give black text, dark colors white text, on every preview page`, async () => {
    const writes: Writes = []
    const context = await browser!.newContext({ viewport: { width: 1400, height: 1000 } })
    await guard(context, writes)
    const page = await context.newPage()
    for (const fill of [...PALE, RED, NAVY, DARK_GREEN, BLACK]) {
      await openHarness(page, `role=admin&primary=${encodeURIComponent(fill)}&secondary=%2305040b`)
      await widthTab(page, mobile ? 'Mobile' : 'Desktop')
      await surfaceTab(page, 'Door Builder')
      await assertButton(page, '.builder-actions .next', fill, `${fill} Next (${size})`)
      await assertButton(page, '.site-feedback-trigger', fill, `${fill} Feedback (${size})`)
      await assertButton(page, '.preview-view-toggle button.active', fill, `${fill} selected toggle (${size})`)
      await surfaceTab(page, 'Homepage')
      await assertButton(page, '.start-building', fill, `${fill} Start Building (${size})`)
      await surfaceTab(page, 'Find My Door')
      await assertButton(page, '.find-door-upload', fill, `${fill} Upload (${size})`)
    }
    assert.deepEqual(writes, [], 'nothing was written anywhere')
    await context.close()
  })

  test(`Button-colored text (${size}): kept when it reads, black when it does not, judged on the real card`, async () => {
    const writes: Writes = []
    const context = await browser!.newContext({ viewport: { width: 1400, height: 1000 } })
    await guard(context, writes)
    const page = await context.newPage()
    for (const fill of [...PALE, ...STRONG]) {
      await openHarness(page, `role=admin&primary=${encodeURIComponent(fill)}&secondary=%2305040b`)
      await widthTab(page, mobile ? 'Mobile' : 'Desktop')
      await surfaceTab(page, 'Visualizer')
      const eyebrow = await paint(page, '.db-visualizer__card p:first-child')
      assert.ok(eyebrow.ratio >= 4.5, `${fill} eyebrow on the Visualizer page: ${eyebrow.ratio.toFixed(2)}:1`)
      assert.equal(eyebrow.text, PALE.includes(fill) ? BLACK : fill, `${fill}: kept when it already reads, black when it does not`)
      if (!mobile) {
        await surfaceTab(page, 'Door Builder')
        const small = await paint(page, '.option-card:not(.selected) .option-copy small')
        assert.ok(small.ratio >= 4.5, `${fill} card eyebrow: ${small.ratio.toFixed(2)}:1`)
        assert.equal(small.text, PALE.includes(fill) ? BLACK : fill)
      }
    }
    assert.deepEqual(writes, [], 'nothing was written anywhere')
    await context.close()
  })
}

test('Accent and Button colors are judged independently, and Match Button Color follows the Button color', async () => {
  const writes: Writes = []
  const context = await browser!.newContext({ viewport: { width: 1400, height: 1000 } })
  await guard(context, writes)
  const page = await context.newPage()
  // Match Button Color (no accent saved) with a cream button: the selected card's accent text follows the Button color.
  await openHarness(page, `role=admin&primary=${encodeURIComponent(CREAM)}&secondary=%2305040b`)
  await surfaceTab(page, 'Door Builder')
  let selected = await paint(page, '.option-card.selected .option-copy small')
  assert.equal(selected.text, BLACK, 'cream accent (matching the button) is too faint on white: black')
  assert.ok(selected.ratio >= 4.5)
  // Navy button, cream accent: button text white, plain eyebrow stays navy, selected-card accent text is black.
  await openHarness(page, `role=admin&primary=${encodeURIComponent(NAVY)}&accent=${encodeURIComponent(CREAM)}&secondary=%2305040b`)
  await surfaceTab(page, 'Door Builder')
  assert.equal((await paint(page, '.builder-actions .next')).text, WHITE)
  assert.equal((await paint(page, '.option-card:not(.selected) .option-copy small')).text, NAVY)
  selected = await paint(page, '.option-card.selected .option-copy small')
  assert.equal(selected.text, BLACK)
  // Cream button, dark green accent: the other way around.
  await openHarness(page, `role=admin&primary=${encodeURIComponent(CREAM)}&accent=${encodeURIComponent(DARK_GREEN)}&secondary=%2305040b`)
  await surfaceTab(page, 'Door Builder')
  assert.equal((await paint(page, '.builder-actions .next')).text, BLACK)
  assert.equal((await paint(page, '.option-card:not(.selected) .option-copy small')).text, BLACK)
  assert.equal((await paint(page, '.option-card.selected .option-copy small')).text, DARK_GREEN)
  // The saved colors on the page are untouched by the preview.
  assert.equal(await page.getByTestId('saved-appearance').textContent(), JSON.stringify({ accentColor: DARK_GREEN }))
  assert.deepEqual(writes, [])
  await context.close()
})

test('the website button in the header reads on any header color, and a saved header button color is respected', async () => {
  const writes: Writes = []
  const context = await browser!.newContext({ viewport: { width: 1400, height: 1000 } })
  await guard(context, writes)
  const page = await context.newPage()
  for (const secondary of [CREAM, PALE_YELLOW, NAVY, BLACK, '#808080']) {
    await openHarness(page, `role=admin&primary=%23235176&secondary=${encodeURIComponent(secondary)}`)
    await surfaceTab(page, 'Door Builder')
    const link = await paint(page, 'header .dealer-website-link')
    assert.ok(link.ratio >= Math.max(link.black, link.white) - 0.001, `header ${secondary}: website button text ${link.text} on ${link.background}`)
    assert.ok(link.ratio >= 4.5, `header ${secondary}: ${link.ratio.toFixed(2)}:1`)
  }
  assert.deepEqual(writes, [])
  await context.close()
})

test('Main HGI Branding Studio preview updates live as the Button and Accent colors change (desktop and mobile)', async () => {
  const writes: Writes = []
  const row = {
    id: '11111111-0000-4000-8000-000000000081', company_name: 'Home Guard Industries (TEST ONLY)', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    logo_url: null, logo_light_url: null, logo_source_url: null, logo_black_url: null, logo_generated_light_url: null, logo_generated_light_usable: null,
    logo_generated_black_url: null, logo_generated_black_usable: null, logo_header_variant: null, logo_pages_variant: null, logo_placement: null,
    logo_header_width: null, logo_hero_width: null, logo_header_choice: null, logo_hero_choice: null, primary_color: null, secondary_color: null, door_builder_appearance: null,
  }
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await context.addInitScript(() => {
    const now = Math.floor(Date.now() / 1000)
    localStorage.setItem('sb-example-auth-token', JSON.stringify({ access_token: 'synthetic-access-token', refresh_token: 'synthetic-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: { id: '22222222-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'super.admin@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }))
  })
  await guard(context, writes, row)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/?role=super&tab=main-hgi-branding#admin-settings-harness`, { waitUntil: 'networkidle' })
  await page.locator('.main-hgi-studio .branding-studio').waitFor()
  await page.getByRole('button', { name: 'Colors', exact: true }).click()
  await page.locator('#studio-button-color').waitFor()
  const widths = ['Desktop', 'Mobile'] as const
  for (const width of widths) {
    await page.locator('.branding-studio__toggles').getByRole('button', { name: width, exact: true }).click()
    for (const fill of [CREAM, NAVY, PALE_YELLOW, DARK_GREEN, WHITE, RED]) {
      await page.fill('#studio-button-color', fill)
      await page.waitForTimeout(120)
      await assertButton(page, '.start-building', fill, `main ${width} Start Building on ${fill}`)
      // Match Button Color is on: the header pill uses the accent (the Button color) and reads on it.
      const pill = await paint(page, '.header-dealer-cta a')
      assert.ok(pill.text === BLACK || pill.text === WHITE, `main ${width} pill ${fill}`)
      assert.ok(pill.ratio >= 4.5, `main ${width} pill ${fill}: ${pill.ratio.toFixed(2)}:1`)
    }
    // Custom accent, independent of the Button color.
    await page.fill('#studio-button-color', NAVY)
    await page.fill('#studio-accent-color', CREAM)
    await page.waitForTimeout(120)
    assert.equal(await page.isChecked('#studio-accent-match'), false)
    await assertButton(page, '.start-building', NAVY, `main ${width} navy button`)
    const pill = await paint(page, '.header-dealer-cta a')
    assert.equal(pill.text, BLACK, `main ${width}: cream accent pill gets black text`)
    // Back to Match Button Color: the pill follows the Button color again.
    await page.check('#studio-accent-match')
    await page.waitForTimeout(120)
    assert.equal((await paint(page, '.header-dealer-cta a')).text, WHITE)
  }
  // Screenshots: light and dark Button colors, desktop and mobile.
  for (const width of widths) {
    await page.locator('.branding-studio__toggles').getByRole('button', { name: width, exact: true }).click()
    for (const [label, fill] of [['light-cream', CREAM], ['dark-navy', NAVY]] as const) {
      await page.fill('#studio-button-color', fill)
      await page.waitForTimeout(250)
      if (shots) await page.locator('.branding-studio__preview-card').screenshot({ path: `${shots}/main-hgi-studio-${width.toLowerCase()}-${label}.png` })
    }
  }
  assert.deepEqual(writes, [], 'the Studio saved nothing: no write was sent')
  await context.close()
})

test('Dealer Branding Studio preview updates live as the Button color changes (desktop and mobile)', async () => {
  const writes: Writes = []
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await guard(context, writes)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/?role=admin&studio=admin&logos=single#profile-nav-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: 'Customize Door Builder' }).click()
  await page.getByRole('heading', { name: 'Branding Studio', level: 1 }).waitFor()
  await page.getByRole('button', { name: 'Colors', exact: true }).click()
  await page.locator('#studio-button-color').waitFor()
  for (const width of ['Desktop', 'Mobile'] as const) {
    await page.locator('.branding-studio__toggles').getByRole('button', { name: width, exact: true }).click()
    for (const fill of [CREAM, PALE_YELLOW, PASTEL, NAVY, DARK_GREEN, BLACK, RED]) {
      await page.fill('#studio-button-color', fill)
      await page.waitForTimeout(120)
      await assertButton(page, '.start-building', fill, `dealer ${width} Start Building on ${fill}`)
    }
  }
  for (const width of ['Desktop', 'Mobile'] as const) {
    await page.locator('.branding-studio__toggles').getByRole('button', { name: width, exact: true }).click()
    for (const [label, fill] of [['light-cream', CREAM], ['dark-navy', NAVY]] as const) {
      await page.fill('#studio-button-color', fill)
      await page.waitForTimeout(250)
      if (shots) await page.locator('.branding-studio__preview-card').screenshot({ path: `${shots}/dealer-studio-${width.toLowerCase()}-${label}.png` })
    }
  }
  assert.deepEqual(writes, [])
  await context.close()
})

test('screenshots: Door Builder and Visualizer previews with light and dark Button colors', async () => {
  const writes: Writes = []
  const context = await browser!.newContext({ viewport: { width: 1400, height: 3800 } })
  await guard(context, writes)
  const page = await context.newPage()
  for (const [label, fill] of [['light-cream', CREAM], ['dark-navy', NAVY]] as const) {
    await openHarness(page, `role=admin&primary=${encodeURIComponent(fill)}&secondary=%2305040b`)
    for (const width of ['Desktop', 'Mobile'] as const) {
      await widthTab(page, width)
      for (const [surface, name] of [['Door Builder', 'builder'], ['Visualizer', 'visualizer']] as const) {
        await surfaceTab(page, surface)
        await page.waitForTimeout(250)
        await shot(page, `preview-${name}-${width.toLowerCase()}-${label}`)
      }
    }
  }
  assert.deepEqual(writes, [])
  await context.close()
})
