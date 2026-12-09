import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import test from 'node:test'
import playwright, { type BrowserContext, type Page } from 'playwright-core'

// Branding Studio preview footer, in a real browser: readable contact text on the footer color, Desktop and Mobile,
// Draft and Saved. Synthetic dealers only. Every Supabase request is answered from memory; any write is recorded and
// must stay empty. Port 64xx (scratch range). Screenshots go to PREVIEW_FOOTER_SHOTS when set.
const port = Number(process.env.PREVIEW_FOOTER_PORT ?? 6438)
const supabase = 'https://example.supabase.co'
const shots = process.env.PREVIEW_FOOTER_SHOTS ?? ''
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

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

/** A synthetic, empty Main HGI settings row (nothing saved): the root keeps its built-in white header and black footer. */
const MAIN_ROW = {
  id: '11111111-0000-4000-8000-000000000082', company_name: 'Home Guard Industries (TEST ONLY)', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  logo_url: null, logo_light_url: null, logo_source_url: null, logo_black_url: null, logo_generated_light_url: null, logo_generated_light_usable: null,
  logo_generated_black_url: null, logo_generated_black_usable: null, logo_header_variant: null, logo_pages_variant: null, logo_placement: null,
  logo_header_width: null, logo_hero_width: null, logo_header_choice: null, logo_hero_choice: null, primary_color: null, secondary_color: null, door_builder_appearance: null,
}

async function guard(context: BrowserContext, writes: string[]) {
  await context.route(`${supabase}/**`, async (route) => {
    const request = route.request()
    const url = request.url()
    if (request.method() !== 'GET' && !/\/auth\/v1\//.test(url)) writes.push(`${request.method()} ${url}`)
    const body = /\/rest\/v1\/home_guard_settings/.test(url) ? MAIN_ROW : []
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await context.route(`http://127.0.0.1:${port}/api/**`, async (route) => {
    writes.push(`${route.request().method()} ${route.request().url()}`)
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })
}

type FooterPaint = { background: string; items: Array<{ label: string; text: string; ratio: number }>; contacts: string[]; logo: string | null }

/** What the browser paints in the preview footer, judged with an independent WCAG implementation (not the app's). */
const footer = (page: Page): Promise<FooterPaint> => page.locator('.db-appearance-preview .shared-site-footer').first().evaluate((element) => {
  const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
  const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  const lum = ([r, g, b]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const ratio = (x: number[], y: number[]) => { const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05) }
  const hex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
  const background = parse(getComputedStyle(element).backgroundColor)
  const nodes = [...element.querySelectorAll('.site-footer-contact a, .site-footer-contact svg, .hgi-attribution span, .site-footer-feedback small')]
  return {
    background: hex(background),
    items: nodes.map((node) => ({ label: `${node.tagName.toLowerCase()} ${(node.textContent ?? '').trim().slice(0, 30)}`, text: hex(parse(getComputedStyle(node).color)), ratio: ratio(parse(getComputedStyle(node).color), background) })),
    contacts: [...element.querySelectorAll('.site-footer-contact a span')].map((node) => (node.textContent ?? '').trim()),
    logo: element.querySelector('.hgi-attribution img')?.getAttribute('src') ?? null,
  }
})

function assertReadable(paint: FooterPaint, expectedText: string, label: string) {
  assert.ok(paint.items.length >= 5, `${label}: footer text found`)
  for (const item of paint.items) {
    assert.equal(item.text, expectedText, `${label}: ${item.label}`)
    assert.ok(item.ratio >= 4.5, `${label}: ${item.label} ${item.ratio.toFixed(2)}:1 on ${paint.background}`)
  }
  assert.equal(paint.logo, expectedText === '#ffffff' ? '/appearance-preview/hgi-logo-white.png' : '/appearance-preview/hgi-logo-black.webp', `${label}: HGI logo file`)
}

/** Main HGI on its black footer, as the live root paints it: white contact text, yellow icons, light gray "Built with" line. */
function assertMainHgiFooter(paint: FooterPaint, label: string) {
  assert.ok(paint.items.length >= 5, `${label}: footer text found`)
  for (const item of paint.items) {
    const expected = item.label.startsWith('svg') ? '#f8d30e' : item.label.startsWith('small') ? '#d4dcde' : '#ffffff'
    assert.equal(item.text, expected, `${label}: ${item.label}`)
    assert.ok(item.ratio >= 4.5, `${label}: ${item.label} ${item.ratio.toFixed(2)}:1 on ${paint.background}`)
  }
  assert.equal(paint.logo, '/appearance-preview/hgi-logo-white.png', `${label}: HGI logo file`)
}

/** The Feedback button and heart, which the live root fills and colors with Home Guard yellow. */
const footerAccents = (page: Page) => page.locator('.db-appearance-preview .shared-site-footer').first().evaluate((element) => {
  const feedback = getComputedStyle(element.querySelector('.site-feedback-trigger')!)
  return { feedbackBackground: feedback.backgroundColor, feedbackText: feedback.color, heart: getComputedStyle(element.querySelector('.site-footer-feedback small span')!).color }
})
const LIVE_ROOT_ACCENTS = { feedbackBackground: 'rgb(248, 211, 14)', feedbackText: 'rgb(0, 0, 0)', heart: 'rgb(248, 211, 14)' }

const width = (page: Page, name: 'Desktop' | 'Mobile') => page.locator('.branding-studio__toggles').getByRole('button', { name, exact: true }).click()
const source = (page: Page, name: 'Draft' | 'Saved') => page.locator('.branding-studio__source').getByRole('button', { name, exact: true }).click()
const shot = async (page: Page, name: string) => { if (shots) await page.locator('.db-appearance-preview .shared-site-footer').first().screenshot({ path: `${shots}/${name}.png` }) }

test('Main HGI Branding Studio: the footer matches the live root (white text, yellow icons, Feedback and heart) and follows a draft footer color', async () => {
  const writes: string[] = []
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await context.addInitScript(() => {
    const now = Math.floor(Date.now() / 1000)
    localStorage.setItem('sb-example-auth-token', JSON.stringify({ access_token: 'synthetic-access-token', refresh_token: 'synthetic-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: { id: '22222222-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'super.admin@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }))
  })
  await guard(context, writes)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/?role=super&tab=main-hgi-branding#admin-settings-harness`, { waitUntil: 'networkidle' })
  await page.locator('.main-hgi-studio .branding-studio').waitFor()
  await page.getByRole('button', { name: 'Colors', exact: true }).click()
  await page.locator('#studio-footer-color').waitFor()
  for (const name of ['Desktop', 'Mobile'] as const) {
    await width(page, name)
    const saved = await footer(page)
    assert.equal(saved.background, '#05040b', `main ${name}: built-in black footer`)
    assert.deepEqual(saved.contacts, ['1-800-525-1885', 'getintouch@homeguardindustries.com', '13101 Main Street, Grabill, IN 46741', 'homeguardindustries.com'], `main ${name}: the root footer's four contact details`)
    assertMainHgiFooter(saved, `main ${name} saved colors`)
    assert.deepEqual(await footerAccents(page), LIVE_ROOT_ACCENTS, `main ${name}: yellow Feedback button and heart`)
    await shot(page, `main-hgi-${name.toLowerCase()}-saved-colors`)
  }
  // Draft footer colors: light gets black text, dark gets white. Saved goes back to the saved (built-in) footer.
  await page.fill('#studio-footer-color', '#f5f0dc')
  await page.waitForTimeout(150)
  for (const name of ['Desktop', 'Mobile'] as const) {
    await width(page, name)
    await source(page, 'Draft')
    const draft = await footer(page)
    assert.equal(draft.background, '#f5f0dc')
    assertReadable(draft, '#000000', `main ${name} draft cream footer`)
    await shot(page, `main-hgi-${name.toLowerCase()}-draft-cream-footer`)
    await source(page, 'Saved')
    const saved = await footer(page)
    assert.equal(saved.background, '#05040b', `main ${name}: Saved shows the saved footer`)
    assertMainHgiFooter(saved, `main ${name} saved`)
  }
  await source(page, 'Draft')
  assert.deepEqual(writes, [], 'nothing was saved')
  await context.close()
})

test('dealer Branding Studio: the footer shows the HGI phone and website, readable on light and dark footer colors', async () => {
  const writes: string[] = []
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await guard(context, writes)
  const page = await context.newPage()
  // Synthetic dealer: secondary #8ebb53 (light), so the saved footer is light green with black text.
  await page.goto(`http://127.0.0.1:${port}/?role=admin&studio=admin&logos=single#profile-nav-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: 'Customize Door Builder' }).click()
  await page.getByRole('heading', { name: 'Branding Studio', level: 1 }).waitFor()
  await page.getByRole('button', { name: 'Colors', exact: true }).click()
  await page.locator('#studio-footer-color').waitFor()
  for (const name of ['Desktop', 'Mobile'] as const) {
    await width(page, name)
    const saved = await footer(page)
    assert.equal(saved.background, '#8ebb53')
    assert.deepEqual(saved.contacts, ['1-800-525-1885', 'homeguardindustries.com'], `dealer ${name}: the same two contact details as a live dealer link`)
    assertReadable(saved, '#000000', `dealer ${name} saved`)
  }
  for (const [fill, text, label] of [['#0b3d20', '#ffffff', 'dark-green'], ['#fff9c4', '#000000', 'pale-yellow']] as const) {
    await page.fill('#studio-footer-color', fill)
    await page.waitForTimeout(150)
    for (const name of ['Desktop', 'Mobile'] as const) {
      await width(page, name)
      await source(page, 'Draft')
      const draft = await footer(page)
      assert.equal(draft.background, fill)
      assertReadable(draft, text, `dealer ${name} draft ${label}`)
      await shot(page, `dealer-${name.toLowerCase()}-draft-${label}-footer`)
      await source(page, 'Saved')
      assert.equal((await footer(page)).background, '#8ebb53', `dealer ${name}: Saved shows the saved footer`)
      await source(page, 'Draft')
    }
  }
  assert.deepEqual(writes, [], 'nothing was saved')
  await context.close()
})
