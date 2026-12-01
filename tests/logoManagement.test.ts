import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright from 'playwright-core'

// Unified Logos tab in the dealer Website Branding Studio, rendered in the real PortalLayout with synthetic
// TEST ONLY dealers (src/dealerPortalHarness.tsx fixtures). Every Supabase request is answered locally.
const port = 5263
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

type Write = { url: string; method: string; body: Record<string, unknown> | null }

async function open(fixture: string, role: 'admin' | 'member' = 'admin', width = 1440) {
  const context = await browser!.newContext({ viewport: { width, height: 900 } })
  await context.addInitScript(() => window.localStorage.setItem('hgi:branding-studio-guide:v1:harness-dealer_admin', 'collapsed'))
  const writes: Write[] = []
  await context.route(`${supabase}/**`, async (route) => {
    const request = route.request()
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      writes.push({ url: request.url(), method: request.method(), body: request.postDataJSON() as Record<string, unknown> | null })
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const page = await context.newPage()
  page.on('dialog', (dialog) => void dialog.accept())
  await page.goto(`http://127.0.0.1:${port}/?role=${role}&fixture=${fixture}&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  if (width < 1024) await page.getByRole('button', { name: 'Edit Settings' }).click()
  await page.getByRole('heading', { name: 'Homepage logo spot' }).waitFor()
  // Let the transparency check finish so available variations are enabled.
  await page.waitForFunction(() => !document.body.textContent?.includes('Checking this file'))
  return { page, context, writes }
}

function picker(page: playwright.Page, logo: 'Logo 1' | 'Logo 2', legend: RegExp) {
  return page.locator('article.studio-logo--slot', { has: page.getByRole('heading', { name: new RegExp(`^${logo}`) }) })
    .locator('fieldset.studio-variants', { has: page.locator('legend', { hasText: legend }) })
}

async function checked(page: playwright.Page, logo: 'Logo 1' | 'Logo 2', legend: RegExp) {
  return picker(page, logo, legend).locator('input:checked').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))
}

async function pick(page: playwright.Page, logo: 'Logo 1' | 'Logo 2', legend: RegExp, variant: 'original' | 'white' | 'black') {
  await picker(page, logo, legend).locator('label.studio-variant', { has: page.locator(`input[value="${variant}"]`) }).click()
}

async function spot(page: playwright.Page, value: 'header' | 'hero') {
  await page.locator('label.studio-segment-option', { has: page.locator(`input[name="studio-homepage-spot"][value="${value}"]`) }).click()
}

async function previewLogo(page: playwright.Page) {
  return page.locator('.branding-studio__preview .db-appearance-preview').evaluate((root) => {
    const hero = root.querySelector('.dealer-hero-logo img') as HTMLImageElement | null
    const header = root.querySelector('header img') as HTMLImageElement | null
    return { hero: hero?.getAttribute('src') ?? null, header: header?.getAttribute('src') ?? null }
  })
}

test('the studio has only Logos and Colors, and opening it writes nothing', async () => {
  const { page, context, writes } = await open('dual')
  const pills = page.getByRole('group', { name: 'Branding categories' }).getByRole('button')
  assert.deepEqual(await pills.allTextContents(), ['Logos', 'Colors'])
  for (const heading of ['How logo choices work', 'Where your logos appear', 'Homepage logo spot']) {
    await page.getByRole('heading', { name: heading }).waitFor()
  }
  assert.equal(await page.getByRole('heading', { name: /^Logo 1/ }).count(), 1)
  assert.equal(await page.getByRole('heading', { name: /^Logo 2/ }).count(), 1)
  assert.equal(await page.getByText('Unsaved changes').count(), 0)
  assert.equal(writes.length, 0)
  await page.waitForTimeout(400)
  assert.equal(writes.length, 0)
  // Old Logo Display links land on Logos.
  await page.goto(`http://127.0.0.1:${port}/?role=admin&fixture=dual&path=${encodeURIComponent('/company/branding?section=placement')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Homepage logo spot' }).waitFor()
  await context.close()
})

test('moving the homepage logo never changes its saved variation, and changing the variation never moves it', async () => {
  const { page, context } = await open('dual')
  assert.deepEqual(await checked(page, 'Logo 1', /Homepage hero/), ['black'])
  await spot(page, 'header')
  assert.deepEqual(await checked(page, 'Logo 1', /Homepage header/), ['black'])
  assert.deepEqual(await checked(page, 'Logo 2', /Homepage header/), ['original'])
  await spot(page, 'hero')
  assert.deepEqual(await checked(page, 'Logo 1', /Homepage hero/), ['black'])
  await pick(page, 'Logo 1', /Homepage hero/, 'white')
  assert.equal(await page.locator('input[name="studio-homepage-spot"]:checked').getAttribute('value'), 'hero')
  assert.deepEqual(await checked(page, 'Logo 1', /Other pages/), ['white'])
  await context.close()
})

test('every Original, White and Black combination is selectable for Logo 1 and Logo 2 and drives the draft preview', async () => {
  const { page, context, writes } = await open('dual')
  for (const where of ['header', 'hero'] as const) {
    await spot(page, where)
    const legend = where === 'header' ? /Homepage header/ : /Homepage hero/
    for (const variant of ['original', 'white', 'black'] as const) {
      await pick(page, 'Logo 1', legend, variant)
      assert.deepEqual(await checked(page, 'Logo 1', legend), [variant])
      const shown = await previewLogo(page)
      const src = where === 'hero' ? shown.hero : shown.header
      assert.ok(src, `${where} ${variant} preview`)
      const expected = await picker(page, 'Logo 1', legend).locator(`input[value="${variant}"] ~ .studio-variant__swatch img`).getAttribute('src')
      assert.equal(src, expected, `${where} ${variant} preview shows the chosen file`)
    }
    for (const variant of ['original', 'white'] as const) {
      await pick(page, 'Logo 2', legend, variant)
      assert.deepEqual(await checked(page, 'Logo 2', legend), [variant])
    }
    // Logo 2 has no black file, so Black stays disabled until it is generated.
    assert.equal(await picker(page, 'Logo 2', legend).locator('input[value="black"]').isDisabled(), true)
    await picker(page, 'Logo 2', legend).getByText('Choose Generate Black first.').waitFor()
  }
  assert.equal(writes.length, 0, 'nothing publishes before Save Changes')
  await context.close()
})

test('Save Changes writes only the changed columns; Discard restores the saved choices', async () => {
  const { page, context, writes } = await open('dual')
  await pick(page, 'Logo 1', /Homepage hero/, 'original')
  await pick(page, 'Logo 2', /Other pages/, 'white')
  await page.getByText('Unsaved changes').first().waitFor()
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Discard Changes' }).click()
  assert.deepEqual(await checked(page, 'Logo 1', /Homepage hero/), ['black'])
  assert.deepEqual(await checked(page, 'Logo 2', /Other pages/), [])
  assert.equal(writes.length, 0)

  await pick(page, 'Logo 1', /Homepage hero/, 'original')
  await pick(page, 'Logo 2', /Other pages/, 'white')
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Save Changes' }).click()
  await page.getByText('✓ All changes saved').waitFor()
  assert.equal(writes.length, 1, JSON.stringify(writes))
  assert.match(writes[0].url, /rpc\/update_my_dealer_all_logo_variants/)
  assert.deepEqual(writes[0].body, {
    p_dealer_id: '99999999-0000-4000-8000-000000000057',
    p_logo_header_variant: 'original',
    p_logo_pages_variant: 'white',
    p_logo_secondary_header_variant: 'original',
    p_logo_secondary_pages_variant: 'white',
  })
  // Moving the logo afterwards writes only placement.
  await spot(page, 'header')
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Save Changes' }).click()
  await page.getByText('✓ All changes saved').waitFor()
  assert.equal(writes.length, 2)
  assert.match(writes[1].url, /rpc\/update_my_dealer_logo_placement/)
  assert.deepEqual(writes[1].body, { p_dealer_id: '99999999-0000-4000-8000-000000000057', p_logo_placement: 'header' })
  await context.close()
})

test('a dealer with no saved choice keeps the logo it shows today when it moves between Header and Hero', async () => {
  const { page, context, writes } = await open('legacy')
  // Saved before explicit choices existed: the dark header shows the white file automatically.
  assert.deepEqual(await checked(page, 'Logo 1', /Homepage header/), [])
  await picker(page, 'Logo 1', /Homepage header/).getByText('Showing now').waitFor()
  const before = (await previewLogo(page)).header
  await spot(page, 'hero')
  // The automatic file is pinned as a draft choice, so it does not swap.
  assert.deepEqual(await checked(page, 'Logo 1', /Homepage hero/), ['white'])
  assert.equal((await previewLogo(page)).hero, before)
  await picker(page, 'Logo 1', /Homepage hero/).getByText(/may be hard to see/).waitFor()
  // Other pages keep their automatic choice untouched.
  assert.deepEqual(await checked(page, 'Logo 1', /Other pages/), [])
  // Back to Header with nothing saved: no choice is written by just opening or by Discard.
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Discard Changes' }).click()
  assert.deepEqual(await checked(page, 'Logo 1', /Homepage header/), [])
  assert.equal(writes.length, 0)
  await context.close()
})

test('Dealer Members can review logos but cannot change them', async () => {
  const { page, context, writes } = await open('dual', 'member')
  await page.getByText('Only Dealer Admins can change this.').waitFor()
  assert.equal(await page.locator('input[name="studio-homepage-spot"][value="header"]').isDisabled(), true)
  assert.equal(await picker(page, 'Logo 1', /Homepage hero/).locator('input[value="white"]').isDisabled(), true)
  assert.equal(await page.getByRole('button', { name: 'Save Changes' }).first().isDisabled(), true)
  assert.equal(writes.length, 0)
  await context.close()
})

test('the Logos tab has no horizontal scroll from phone to desktop', async () => {
  for (const width of [1440, 1024, 768, 390, 375]) {
    for (const fixture of ['legacy', 'dual', 'empty']) {
      const { page, context } = await open(fixture, 'admin', width)
      const overflow = await page.evaluate(() => {
        const editor = document.querySelector('.branding-studio__editor') as HTMLElement
        return Math.max(document.documentElement.scrollWidth - window.innerWidth, editor.scrollWidth - editor.clientWidth)
      })
      assert.ok(overflow <= 0, `${fixture} @${width}: ${overflow}`)
      await context.close()
    }
  }
})
