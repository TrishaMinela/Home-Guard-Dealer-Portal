import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright from 'playwright-core'

// Header / Hero jump links at the top of the Website Branding Studio Logos settings. Synthetic TEST ONLY dealers from
// src/dealerPortalHarness.tsx; every Supabase request is answered locally and nothing reaches a real dealer.

const port = 5266
const supabase = 'https://example.supabase.co'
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
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

type Write = { url: string; body: Record<string, unknown> | null }

async function open(query: string, { role = 'admin', width = 1440 }: { role?: 'admin' | 'member'; width?: number } = {}) {
  const context = await browser!.newContext({ viewport: { width, height: 900 } })
  await context.addInitScript(() => window.localStorage.setItem('hgi:branding-studio-guide:v1:harness-dealer_admin', 'collapsed'))
  const writes: Write[] = []
  await context.route(`${supabase}/**`, async (route) => {
    const request = route.request()
    if (request.method() !== 'GET' && request.method() !== 'HEAD') writes.push({ url: request.url(), body: request.postDataJSON() as Record<string, unknown> | null })
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const page = await context.newPage()
  page.on('dialog', (dialog) => void dialog.accept())
  await page.goto(`http://127.0.0.1:${port}/?role=${role}&${query}&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  if (width < 1024) await page.getByRole('button', { name: 'Edit Settings' }).click()
  await page.locator('#logo-original').waitFor()
  await page.waitForFunction(() => !document.body.textContent?.includes('Checking this file'))
  return { page, context, writes }
}

const nav = (page: playwright.Page) => page.getByRole('navigation', { name: 'Logo locations' })
const jump = (page: playwright.Page, name: 'Header' | 'Hero') => nav(page).getByRole('button', { name: new RegExp(`^${name}`) })
const summary = (page: playwright.Page) => page.getByTestId('studio-locnav-summary').evaluate((el) => (el.firstChild?.textContent ?? '').trim())
const location = (page: playwright.Page, area: 'header' | 'hero') => page.locator(`#studio-location-${area}`)
const choose = (page: playwright.Page, area: 'header' | 'hero', value: string) => location(page, area).locator('label.studio-segment-option', { has: page.locator(`input[value="${value}"]`) }).click()
const chosen = (page: playwright.Page, area: 'header' | 'hero') => location(page, area).locator(`input[name="studio-location-${area}"]:checked`).inputValue()
const save = (page: playwright.Page) => page.locator('.branding-studio__actions .button--primary')
const discard = (page: playwright.Page) => page.locator('.branding-studio__actions .button--outline', { hasText: 'Discard Changes' })
const rpcNames = (writes: Write[]) => writes.filter((write) => write.url.includes('/rpc/')).map((write) => write.url.split('/rpc/')[1])
const colorSet = (page: playwright.Page, area: 'header' | 'hero', logo: 'Logo 1' | 'Logo 2') => location(page, area).locator('fieldset.studio-variants', { has: page.locator('legend', { hasText: `${logo} color` }) })

async function preview(page: playwright.Page) {
  return page.locator('.branding-studio__preview .db-appearance-preview').evaluate((root) => {
    const name = (image: Element) => {
      const svg = decodeURIComponent(image.getAttribute('src') ?? '')
      const base = svg.includes('Partner Co') ? (svg.includes('fill="#ffffff"') ? 'logo2-white' : 'logo2') : svg.includes('Prairie Sample') ? 'logo1' : 'other'
      return `${base}${image.getAttribute('data-logo-width') ? `@${image.getAttribute('data-logo-width')}` : ''}`
    }
    return {
      header: [...root.querySelectorAll(':scope > header img')].filter((i) => (i as HTMLImageElement).offsetWidth > 0).map(name),
      hero: [...root.querySelectorAll('.dealer-hero-logo img')].map(name),
    }
  })
}
/** Distance between the top of a settings section and the bottom of the sticky heading, in px. Near 0 = just below it. */
const gapBelowHead = (page: playwright.Page, area: 'header' | 'hero') => page.evaluate((id) => {
  const head = document.querySelector('.branding-studio__editor-head')!.getBoundingClientRect()
  return Math.round(document.getElementById(id)!.getBoundingClientRect().top - head.bottom)
}, `studio-location-${area}`)

test('Header and Hero jump links sit at the top of the Logos settings and show what each location shows', async () => {
  const { page, context } = await open('fixture=split')
  await nav(page).waitFor()
  assert.equal(await jump(page, 'Header').isVisible(), true)
  assert.equal(await jump(page, 'Hero').isVisible(), true)
  assert.match(await jump(page, 'Header').innerText(), /Header\s+Logo 2/)
  assert.match(await jump(page, 'Hero').innerText(), /Hero\s+Logo 1/)
  assert.equal(await summary(page), 'Header: Logo 2 · Hero: Logo 1')
  assert.match(await page.getByTestId('studio-locnav-summary').innerText(), /show in the Header, the Hero, both or neither/)
  // It is inside the sticky heading, so it stays in view while the long panel scrolls.
  assert.equal(await page.locator('.branding-studio__editor-head .studio-locnav').count(), 1)
  const heroTop = await page.evaluate(() => document.getElementById('studio-location-hero')!.getBoundingClientRect().top)
  assert.ok(heroTop > 700, `Hero settings start far down the panel (${heroTop}px) without the jump link`)
  await context.close()
})

test('Hero jumps straight to the Hero settings, and back to the Header; nothing is changed or saved', async () => {
  const { page, context, writes } = await open('fixture=split')
  await jump(page, 'Hero').click()
  await page.waitForFunction(() => { const h = document.querySelector('.branding-studio__editor-head')!.getBoundingClientRect(); return Math.abs(document.getElementById('studio-location-hero')!.getBoundingClientRect().top - h.bottom) < 60 })
  assert.ok(Math.abs(await gapBelowHead(page, 'hero')) < 60, 'Hero settings sit right under the heading')
  assert.equal(await jump(page, 'Hero').getAttribute('aria-current'), 'location')
  assert.equal(await jump(page, 'Header').getAttribute('aria-current'), null)
  assert.match((await location(page, 'hero').getAttribute('class')) ?? '', /is-focus/)
  await jump(page, 'Header').click()
  await page.waitForFunction(() => { const h = document.querySelector('.branding-studio__editor-head')!.getBoundingClientRect(); return Math.abs(document.getElementById('studio-location-header')!.getBoundingClientRect().top - h.bottom) < 60 })
  assert.equal(await jump(page, 'Header').getAttribute('aria-current'), 'location')
  assert.equal(await save(page).isDisabled(), true, 'jumping is only navigation: no draft')
  assert.equal(writes.length, 0)
  await context.close()
})

test('each location has its own logo choice, color and width; changing one never changes the other', async () => {
  const { page, context } = await open('fixture=split')
  // Hero: Logo 1 (Original, 300 px). Header: Logo 2 (White, 150 px).
  assert.equal(await chosen(page, 'header'), 'secondary')
  assert.equal(await chosen(page, 'hero'), 'primary')
  assert.equal(await colorSet(page, 'header', 'Logo 2').locator('input:checked').inputValue(), 'white')
  assert.equal(await colorSet(page, 'hero', 'Logo 1').locator('input:checked').inputValue(), 'original')
  assert.equal(await location(page, 'header').locator('#studio-secondary-header-width-number').inputValue(), '150')
  assert.equal(await location(page, 'hero').locator('#studio-primary-hero-width-number').inputValue(), '300')
  // All four options exist in each location when both logo files exist.
  for (const area of ['header', 'hero'] as const) {
    for (const value of ['primary', 'secondary', 'both', 'none']) assert.equal(await location(page, area).locator(`input[value="${value}"]`).count(), 1, `${area} ${value}`)
  }
  await jump(page, 'Hero').click()
  await choose(page, 'hero', 'none')
  assert.equal(await chosen(page, 'header'), 'secondary')
  assert.equal(await location(page, 'header').locator('#studio-secondary-header-width-number').inputValue(), '150')
  assert.equal(await summary(page), 'Header: Logo 2 · Hero: None')
  await jump(page, 'Header').click()
  await choose(page, 'header', 'both')
  assert.equal(await chosen(page, 'hero'), 'none', 'Header never changes the Hero')
  assert.equal(await summary(page), 'Header: Both logos · Hero: None')
  await choose(page, 'header', 'none')
  assert.equal(await summary(page), 'Header: None · Hero: None')
  await context.close()
})

test('Both is offered only when both logo files exist; Logo 2 only when Logo 2 exists', async () => {
  const { page, context } = await open('fixture=psw-like')
  for (const area of ['header', 'hero'] as const) {
    assert.equal(await location(page, area).locator('input[value="both"]').count(), 0, `${area}: no Both with one logo`)
    assert.equal(await location(page, area).locator('input[value="secondary"]').isDisabled(), true)
  }
  await context.close()
})

test('the Draft preview follows the selected location, highlights it, and keeps its settings', async () => {
  const { page, context } = await open('fixture=split')
  const card = page.locator('.branding-studio__preview-card')
  assert.equal(await card.getAttribute('data-focus-area'), null)
  await jump(page, 'Hero').click()
  assert.equal(await card.getAttribute('data-focus-area'), 'hero')
  const heroOutline = await page.locator('.branding-studio__preview .db-appearance-preview .home-hero').evaluate((el) => getComputedStyle(el).outlineStyle)
  assert.equal(heroOutline, 'solid', 'the hero is outlined in the preview')
  assert.equal(await page.locator('.branding-studio__preview .db-appearance-preview > header').evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
  await jump(page, 'Header').click()
  assert.equal(await card.getAttribute('data-focus-area'), 'header')
  assert.equal(await page.locator('.branding-studio__preview .db-appearance-preview > header').evaluate((el) => getComputedStyle(el).outlineStyle), 'solid')
  // Editing inside a location moves the highlight there too, and the preview shows the draft immediately.
  await choose(page, 'hero', 'secondary')
  assert.equal(await card.getAttribute('data-focus-area'), 'hero')
  const afterPick = await preview(page)
  assert.equal(afterPick.hero.length, 1)
  assert.match(afterPick.hero[0], /^logo2/)
  // (A header never repeats the logo the hero already shows, so the header's own logo only returns once the Hero lets go of it.)
  await choose(page, 'hero', 'none')
  assert.deepEqual((await preview(page)).header.map((name) => name.split('@')[0]), ['logo2-white'], 'the header still shows Logo 2 White: the Hero never changed it')
  await context.close()
})

test('Save and Discard work as before: one all-or-nothing write, and Discard restores the saved choices', async () => {
  const { page, context, writes } = await open('fixture=split')
  await jump(page, 'Hero').click()
  await choose(page, 'hero', 'none')
  await jump(page, 'Header').click()
  await location(page, 'header').locator('#studio-secondary-header-width-number').fill('180')
  assert.equal(await save(page).isDisabled(), false)
  await discard(page).click()
  await page.getByText('Draft discarded.').waitFor()
  assert.equal(await chosen(page, 'hero'), 'primary')
  assert.equal(await location(page, 'header').locator('#studio-secondary-header-width-number').inputValue(), '150')
  assert.equal(await summary(page), 'Header: Logo 2 · Hero: Logo 1', 'the summary follows the restored saved state')
  assert.equal(writes.length, 0)

  await choose(page, 'hero', 'none')
  await location(page, 'header').locator('#studio-secondary-header-width-number').fill('180')
  await save(page).click()
  await page.getByText('Changes saved.').waitFor()
  assert.deepEqual(rpcNames(writes), ['update_my_dealer_logo_layout'])
  const changes = writes.find((write) => write.url.includes('update_my_dealer_logo_layout'))?.body?.p_changes as Record<string, unknown>
  assert.equal(changes.logo_hero_choice, 'none')
  assert.equal(changes.logo_secondary_header_width, 180)
  assert.equal(changes.logo_header_choice, 'secondary')
  assert.equal(await summary(page), 'Header: Logo 2 · Hero: None')
  await context.close()
})

test('Dealer Members can use the jump links but still cannot change or save anything', async () => {
  const { page, context, writes } = await open('fixture=split', { role: 'member' })
  await nav(page).waitFor()
  assert.equal(await jump(page, 'Hero').isDisabled(), false, 'the jump links are navigation, not a setting')
  await jump(page, 'Hero').click()
  assert.equal(await jump(page, 'Hero').getAttribute('aria-current'), 'location')
  for (const area of ['header', 'hero'] as const) {
    assert.equal(await location(page, area).locator('input[value="primary"]').isDisabled(), true, `${area} choice locked`)
    assert.equal(await location(page, area).locator('input[type="number"]').first().isDisabled(), true, `${area} width locked`)
  }
  assert.equal(await save(page).isDisabled(), true)
  assert.equal(writes.length, 0)
  await context.close()
})

test('the jump links are not shown before the logo layout columns exist', async () => {
  const { page, context } = await open('fixture=psw-like-two&widths=off')
  await page.getByRole('heading', { name: 'Homepage logo spot' }).waitFor()
  assert.equal(await nav(page).count(), 0)
  await context.close()
})

test('on phones and tablets both jump links are visible, reachable and fit without sideways scrolling', async () => {
  for (const width of [375, 390, 768, 1024]) {
    const { page, context } = await open('fixture=split', { width })
    for (const name of ['Header', 'Hero'] as const) {
      const box = await jump(page, name).boundingBox()
      assert.ok(box && box.width > 80 && box.height >= 40, `${width}px ${name} button is a comfortable target`)
      assert.ok(box!.x >= 0 && box!.x + box!.width <= width + 1, `${width}px ${name} inside the screen`)
    }
    await jump(page, 'Hero').click()
    await page.waitForTimeout(900)
    const geo = await page.evaluate(() => {
      const head = document.querySelector('.branding-studio__editor-head')!.getBoundingClientRect()
      const hero = document.getElementById('studio-location-hero')!.getBoundingClientRect()
      const closeButton = document.querySelector('.branding-studio__sheet-bar button')!
      const close = closeButton.getBoundingClientRect()
      const onTop = document.elementFromPoint(close.left + close.width / 2, close.top + close.height / 2)
      return { headBottom: head.bottom, heroTop: hero.top, viewport: window.innerHeight, closeReachable: close.width === 0 || Boolean(onTop?.closest('.branding-studio__sheet-bar')) }
    })
    assert.ok(geo.heroTop >= geo.headBottom - 2 && geo.heroTop < geo.viewport - 150, `${width}px Hero settings are in view under the heading (${JSON.stringify(geo)})`)
    assert.equal(geo.closeReachable, true, `${width}px (sheet layout only) the sheet's Close button is not covered by the heading`)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `${width}px overflow ${overflow}`)
    await context.close()
  }
})
