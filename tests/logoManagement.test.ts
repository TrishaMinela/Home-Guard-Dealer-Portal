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
  page.setDefaultTimeout(5000)
  page.on('dialog', (dialog) => void dialog.accept())
  // These tests cover the Logos tab before the logo width/choice columns exist (the Header or Hero card is saved through the older placement and variation functions).
  // Header/Hero placement with the saved layout columns is covered by tests/logoLocations.test.ts and logoPlacementSimple.test.ts.
  await page.goto(`http://127.0.0.1:${port}/?role=${role}&fixture=${fixture}&widths=off&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  if (width < 1024) await page.getByRole('button', { name: 'Edit Settings' }).click()
  await page.getByRole('heading', { name: 'Logo Placement' }).waitFor()
  // Let the transparency check finish so available variations are enabled.
  await page.waitForFunction(() => !document.body.textContent?.includes('Checking this file'))
  return { page, context, writes }
}

/** The color chips of one logo in the spot that is selected (a pair of logos shows one group per logo). */
function picker(page: playwright.Page, logo: 'Logo 1' | 'Logo 2') {
  const groups = page.locator('fieldset.studio-variants')
  return groups.filter({ has: page.locator('legend', { hasText: new RegExp(`^${logo} color`) }) }).or(groups.filter({ hasNot: page.locator('legend', { hasText: /^Logo [12] color/ }) })).first()
}

async function checked(page: playwright.Page, logo: 'Logo 1' | 'Logo 2') {
  return picker(page, logo).locator('input:checked').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))
}

async function pick(page: playwright.Page, logo: 'Logo 1' | 'Logo 2', variant: 'original' | 'white' | 'black') {
  await picker(page, logo).locator('label.studio-variant', { has: page.locator(`input[value="${variant}"]`) }).click()
}

async function spot(page: playwright.Page, value: 'header' | 'hero') {
  await page.locator(`label.studio-placement__card[data-placement="${value}"]`).click()
}

const placementChecked = (page: playwright.Page) => page.locator('input[name="studio-logo-placement"]:checked').inputValue()
const saveButton = (page: playwright.Page) => page.locator('.branding-studio__actions').getByRole('button', { name: 'Save Changes' })

async function previewLogo(page: playwright.Page) {
  return page.locator('.branding-studio__preview .db-appearance-preview').evaluate((root) => {
    const hero = root.querySelector('.dealer-hero-logo img') as HTMLImageElement | null
    const header = root.querySelector('header img') as HTMLImageElement | null
    return { hero: hero?.getAttribute('src') ?? null, header: header?.getAttribute('src') ?? null }
  })
}

const swatchFor = (page: playwright.Page, logo: 'Logo 1' | 'Logo 2', variant: string) => picker(page, logo).locator(`input[value="${variant}"] ~ .studio-variant__swatch img`).getAttribute('src')

test('the studio has only Logos and Colors, and opening it writes nothing', async () => {
  const { page, context, writes } = await open('dual')
  const pills = page.getByRole('group', { name: 'Branding categories' }).getByRole('button')
  assert.deepEqual(await pills.allTextContents(), ['Logos', 'Colors'])
  for (const heading of ['Logo Placement', 'Logo files']) {
    await page.getByRole('heading', { name: heading, exact: true }).waitFor()
  }
  assert.equal(await page.getByRole('heading', { name: 'Where your logos appear' }).count(), 0, 'the old summary row is gone')
  assert.equal(await page.locator('label.studio-placement__card').count(), 2)
  assert.equal(await page.getByText('Unsaved changes').count(), 0)
  assert.equal(writes.length, 0)
  await page.waitForTimeout(400)
  assert.equal(writes.length, 0)
  // Old Logo Display links land on Logos.
  await page.goto(`http://127.0.0.1:${port}/?role=admin&fixture=dual&widths=off&path=${encodeURIComponent('/company/branding?section=placement')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Logo Placement' }).waitFor()
  await context.close()
})

test('each spot keeps its own color choice; moving the logo between Header and Hero never changes either one', async () => {
  const { page, context, writes } = await open('dual')
  // Header: pick Black. Hero: pick White. Each spot remembers its own pick.
  await spot(page, 'header')
  await pick(page, 'Logo 1', 'black')
  await spot(page, 'hero')
  await pick(page, 'Logo 1', 'white')
  for (let round = 0; round < 2; round += 1) {
    await spot(page, 'header')
    assert.deepEqual(await checked(page, 'Logo 1'), ['black'])
    assert.equal((await previewLogo(page)).header, await swatchFor(page, 'Logo 1', 'black'))
    await spot(page, 'hero')
    assert.deepEqual(await checked(page, 'Logo 1'), ['white'])
    assert.equal((await previewLogo(page)).hero, await swatchFor(page, 'Logo 1', 'white'))
  }
  assert.equal(writes.length, 0)
  await context.close()
})

test('every Original, White and Black choice is selectable in Header and in Hero and drives the draft preview', async () => {
  const { page, context, writes } = await open('dual')
  for (const where of ['header', 'hero'] as const) {
    await spot(page, where)
    assert.equal(await placementChecked(page), where)
    for (const variant of ['original', 'white', 'black'] as const) {
      await pick(page, 'Logo 1', variant)
      assert.deepEqual(await checked(page, 'Logo 1'), [variant])
      const shown = await previewLogo(page)
      const expected = await swatchFor(page, 'Logo 1', variant)
      assert.equal(where === 'hero' ? shown.hero : shown.header, expected, `${where}: ${variant}`)
    }
    for (const variant of ['original', 'white'] as const) {
      await pick(page, 'Logo 2', variant)
      assert.deepEqual(await checked(page, 'Logo 2'), [variant])
    }
    // Logo 2 has no black file, so Black asks for an upload and is not a selectable radio.
    assert.equal(await picker(page, 'Logo 2').locator('input[value="black"]').count(), 0)
    assert.equal(await picker(page, 'Logo 2').getByText('Upload this logo first.').count(), 1)
    assert.equal(await page.getByRole('button', { name: 'Generate' }).count(), 0)
  }
  assert.equal(writes.length, 0, 'nothing publishes before Save Changes')
  await context.close()
})

test('a low-contrast choice is kept, only warned about, and can be saved', async () => {
  const { page, context, writes } = await open('dual')
  await spot(page, 'hero')
  await pick(page, 'Logo 1', 'white')
  await picker(page, 'Logo 1').getByText(/may be hard to see.*only a tip/).waitFor()
  assert.deepEqual(await checked(page, 'Logo 1'), ['white'])
  assert.equal(await saveButton(page).isDisabled(), false)
  await saveButton(page).click()
  await page.getByText('Changes saved.').waitFor()
  assert.equal(writes.some((write) => write.body?.p_logo_header_variant === 'white'), true)
  assert.deepEqual(await checked(page, 'Logo 1'), ['white'])
  await context.close()
})

test('Save Changes writes only the changed columns; Discard restores the saved choices', async () => {
  const { page, context, writes } = await open('dual')
  assert.equal(await placementChecked(page), 'hero')
  const savedHero = await checked(page, 'Logo 1')
  await pick(page, 'Logo 1', savedHero[0] === 'original' ? 'black' : 'original')
  await page.getByText('Unsaved changes').first().waitFor()
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Discard Changes' }).click()
  assert.deepEqual(await checked(page, 'Logo 1'), savedHero)
  assert.equal(writes.length, 0)

  await pick(page, 'Logo 1', savedHero[0] === 'original' ? 'black' : 'original')
  await saveButton(page).click()
  await page.getByText('Changes saved.').waitFor()
  assert.deepEqual(writes.map((write) => write.url.split('/rpc/')[1]), ['update_my_dealer_all_logo_variants'], JSON.stringify(writes))
  assert.equal(writes[0].body?.p_dealer_id, '99999999-0000-4000-8000-000000000057')
  assert.equal(writes[0].body?.p_logo_header_variant, savedHero[0] === 'original' ? 'black' : 'original', 'the Hero color is the existing logo_header_variant column')
  // Moving the logo afterwards writes only placement.
  await spot(page, 'header')
  await saveButton(page).click()
  await page.getByText('Changes saved.').waitFor()
  assert.equal(writes.length, 2)
  assert.match(writes[1].url, /rpc\/update_my_dealer_logo_placement/)
  assert.deepEqual(writes[1].body, { p_dealer_id: '99999999-0000-4000-8000-000000000057', p_logo_placement: 'header' })
  await context.close()
})

test('a dealer with no saved choice is never given one automatically; the automatic pick is labeled', async () => {
  const { page, context, writes } = await open('legacy')
  assert.equal(await placementChecked(page), 'header')
  // Saved before explicit choices existed: the live site's fallback shows White in the dark header.
  assert.deepEqual(await checked(page, 'Logo 1'), [])
  await picker(page, 'Logo 1').getByText(/Automatic: the website shows/).waitFor()
  await spot(page, 'hero')
  // Nothing is chosen on the dealer's behalf: the spot stays unset and says so.
  assert.deepEqual(await checked(page, 'Logo 1'), [])
  await picker(page, 'Logo 1').getByText(/Automatic: the website shows/).waitFor()
  // One click locks a choice in; it then stays when moving between spots.
  await pick(page, 'Logo 1', 'white')
  await spot(page, 'header')
  await spot(page, 'hero')
  assert.deepEqual(await checked(page, 'Logo 1'), ['white'])
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Discard Changes' }).click()
  assert.deepEqual(await checked(page, 'Logo 1'), [])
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
  page.setDefaultTimeout(5000)
  await page.goto(`http://127.0.0.1:${port}/?role=member&fixture=dual&widths=off&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'This page is for Dealer Admins' }).waitFor()
  assert.equal(await page.locator('.branding-studio, label.studio-placement__card, input[type="number"], input[type="file"]').count(), 0)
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
