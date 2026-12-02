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
  // These tests cover the Logos tab before the logo width/choice columns exist (homepage spot + Logo 2 display).
  // The Header/Hero logo picker that replaces them is covered by tests/logoLocations.test.ts.
  await page.goto(`http://127.0.0.1:${port}/?role=${role}&fixture=${fixture}&widths=off&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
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
  await page.goto(`http://127.0.0.1:${port}/?role=admin&fixture=dual&widths=off&path=${encodeURIComponent('/company/branding?section=placement')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Homepage logo spot' }).waitFor()
  await context.close()
})

test('Header and Hero keep independent choices; moving the logo never changes either one', async () => {
  const { page, context, writes } = await open('dual')
  // Fixture: Logo 1 header White, hero Black; Logo 2 header follows Logo 1, hero Original. Spot: Hero.
  assert.deepEqual(await checked(page, 'Logo 1', /In the header/), ['white'])
  assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), ['black'])
  const fileFor = (logo: 'Logo 1' | 'Logo 2', legend: RegExp, variant: string) => picker(page, logo, legend).locator(`input[value="${variant}"] ~ .studio-variant__swatch img`).getAttribute('src')
  assert.equal((await previewLogo(page)).hero, await fileFor('Logo 1', /In the hero/, 'black'))
  for (let round = 0; round < 2; round += 1) {
    await spot(page, 'header')
    assert.deepEqual(await checked(page, 'Logo 1', /In the header/), ['white'])
    assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), ['black'])
    assert.deepEqual(await checked(page, 'Logo 2', /In the hero/), ['original'])
    assert.equal((await previewLogo(page)).header, await fileFor('Logo 1', /In the header/, 'white'))
    await spot(page, 'hero')
    assert.deepEqual(await checked(page, 'Logo 1', /In the header/), ['white'])
    assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), ['black'])
    assert.equal((await previewLogo(page)).hero, await fileFor('Logo 1', /In the hero/, 'black'))
  }
  // Changing one location never changes the other location or the spot.
  await pick(page, 'Logo 1', /In the hero/, 'original')
  assert.deepEqual(await checked(page, 'Logo 1', /In the header/), ['white'])
  assert.equal(await page.locator('input[name="studio-homepage-spot"]:checked').getAttribute('value'), 'hero')
  await pick(page, 'Logo 1', /In the header/, 'black')
  assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), ['original'])
  assert.equal(writes.length, 0)
  await context.close()
})

test('every Header x Hero combination of Original, White and Black is selectable for both logos and drives the draft preview', async () => {
  const { page, context, writes } = await open('dual')
  const fileFor = (logo: 'Logo 1' | 'Logo 2', legend: RegExp, variant: string) => picker(page, logo, legend).locator(`input[value="${variant}"] ~ .studio-variant__swatch img`).getAttribute('src')
  for (const where of ['header', 'hero'] as const) {
    await spot(page, where)
    for (const header of ['original', 'white', 'black'] as const) {
      for (const hero of ['original', 'white', 'black'] as const) {
        await pick(page, 'Logo 1', /In the header/, header)
        await pick(page, 'Logo 1', /In the hero/, hero)
        assert.deepEqual(await checked(page, 'Logo 1', /In the header/), [header])
        assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), [hero])
        const shown = await previewLogo(page)
        const expected = where === 'hero' ? await fileFor('Logo 1', /In the hero/, hero) : await fileFor('Logo 1', /In the header/, header)
        assert.equal(where === 'hero' ? shown.hero : shown.header, expected, `${where}: header ${header}, hero ${hero}`)
      }
    }
    for (const legend of [/In the header/, /In the hero/]) {
      for (const variant of ['original', 'white'] as const) {
        await pick(page, 'Logo 2', legend, variant)
        assert.deepEqual(await checked(page, 'Logo 2', legend), [variant])
      }
      // Logo 2 has no black file, so Black stays disabled until it is generated.
      assert.equal(await picker(page, 'Logo 2', legend).locator('input[value="black"]').isDisabled(), true)
      await picker(page, 'Logo 2', legend).getByText('Choose Generate Black first.').waitFor()
    }
  }
  assert.equal(writes.length, 0, 'nothing publishes before Save Changes')
  await context.close()
})

test('a low-contrast choice is kept, only warned about, and can be saved', async () => {
  const { page, context, writes } = await open('dual')
  await pick(page, 'Logo 1', /In the hero/, 'white')
  await picker(page, 'Logo 1', /In the hero/).getByText(/may be hard to see.*only a tip/).waitFor()
  assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), ['white'])
  const save = page.locator('.branding-studio__actions').getByRole('button', { name: 'Save Changes' })
  assert.equal(await save.isDisabled(), false)
  await save.click()
  await page.getByText('✓ All changes saved').waitFor()
  assert.equal(writes.length, 1)
  assert.equal(writes[0].body?.p_logo_header_variant, 'white')
  assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), ['white'])
  await context.close()
})

test('Save Changes writes only the changed columns; Discard restores the saved choices', async () => {
  const { page, context, writes } = await open('dual')
  await pick(page, 'Logo 1', /In the hero/, 'original')
  await pick(page, 'Logo 2', /In the header/, 'white')
  await page.getByText('Unsaved changes').first().waitFor()
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Discard Changes' }).click()
  assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), ['black'])
  assert.deepEqual(await checked(page, 'Logo 2', /In the header/), [])
  assert.equal(writes.length, 0)

  await pick(page, 'Logo 1', /In the hero/, 'original')
  await pick(page, 'Logo 2', /In the header/, 'white')
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Save Changes' }).click()
  await page.getByText('✓ All changes saved').waitFor()
  assert.equal(writes.length, 1, JSON.stringify(writes))
  assert.match(writes[0].url, /rpc\/update_my_dealer_all_logo_variants/)
  // Hero -> logo_header_variant, header -> logo_pages_variant (existing columns).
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

test('a dealer with no saved choice is never given one automatically; the automatic pick is labeled', async () => {
  const { page, context, writes } = await open('legacy')
  // Saved before explicit choices existed: the live site's fallback shows White in the dark header.
  assert.deepEqual(await checked(page, 'Logo 1', /In the header/), [])
  assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), [])
  await picker(page, 'Logo 1', /In the header/).getByText('Showing now').waitFor()
  await spot(page, 'hero')
  // Nothing is chosen on the dealer's behalf: both locations stay unset and say so.
  assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), [])
  assert.deepEqual(await checked(page, 'Logo 1', /In the header/), [])
  await picker(page, 'Logo 1', /In the hero/).getByText(/Not chosen yet, so the website picks automatically/).waitFor()
  await page.locator('.studio-where').getByText(/Logo 1 · Original \(automatic\)/).waitFor()
  // One click locks a choice in; it then stays in both spots.
  await pick(page, 'Logo 1', /In the hero/, 'white')
  await spot(page, 'header')
  await spot(page, 'hero')
  assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), ['white'])
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Discard Changes' }).click()
  assert.deepEqual(await checked(page, 'Logo 1', /In the hero/), [])
  assert.equal(writes.length, 0)
  await context.close()
})

test('Dealer Members are shown Access Denied instead of the logo controls', async () => {
  // Dealer Members no longer reach the Website Branding Studio: the route shows Access Denied and the studio never mounts.
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const writes: string[] = []
  await context.route(`${supabase}/**`, async (route) => {
    if (route.request().method() !== 'GET' && route.request().method() !== 'HEAD') writes.push(route.request().url())
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/?role=member&fixture=dual&widths=off&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'This page is for Dealer Admins' }).waitFor()
  assert.equal(await page.locator('.branding-studio, #studio-location-header, #studio-location-hero, input[type="number"], input[type="file"]').count(), 0)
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
