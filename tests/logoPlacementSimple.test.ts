import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import playwright from 'playwright-core'
import type { LogoChoices, LogoWidths } from '../src/features/branding-studio/logoChoices.ts'
import {
  LOGO_PLACEMENT_CHOICES,
  locationsForPlacement,
  logoDimensions,
  logoSelectionOptions,
  placementOf,
  publishedLogoDraft,
  simplePlacement,
  type LogoPlacementChoice,
} from '../src/features/branding-studio/logoPlacement.ts'
import { LOGO_LOCATION_CHOICES, surfaceLogoSlots, type LogoLocationChoices } from '../src/utils/logoLocations.ts'

// Website Branding Studio > Logos, simplified (HDV-34, t260u, t264u): exactly two placements, Header and Hero, one on
// at a time. Synthetic TEST ONLY dealers from src/dealerPortalHarness.tsx; every Supabase request is answered locally
// and nothing reaches a real dealer. ?persist=1 keeps a "saved" dealer across a reload, standing in for the database.

// ---------- Pure rules (no browser) ----------

const files = { primary: true, secondary: true }

test('exactly two placements exist: Header and Hero', () => {
  assert.deepEqual([...LOGO_PLACEMENT_CHOICES], ['header', 'hero'])
})

test('a placement turns exactly one location on, whatever logo is picked, and never writes Both or No Logo', () => {
  for (const placement of LOGO_PLACEMENT_CHOICES) {
    for (const logo of LOGO_LOCATION_CHOICES) {
      const locations = locationsForPlacement(placement, logo)
      const on = (['header', 'hero'] as const).filter((area) => locations[area] !== 'none')
      assert.deepEqual(on, [placement], `${placement}/${logo}`)
      assert.equal(placementOf(locations), placement)
    }
  }
  assert.deepEqual(locationsForPlacement('header', 'secondary'), { header: 'secondary', hero: 'none' })
  assert.deepEqual(locationsForPlacement('hero', 'both'), { header: 'none', hero: 'both' })
  // 'none' as a logo is not a logo: it becomes Logo 1 rather than hiding the placement.
  assert.deepEqual(locationsForPlacement('hero', 'none'), { header: 'none', hero: 'primary' })
})

test('read fallback: saved Both or No Logo shows as Header; older Hero and Header records keep their spot', () => {
  const read = (record: Record<string, unknown>) => simplePlacement(record, files)
  // Saved header-only and hero-only choices.
  assert.deepEqual(read({ logo_header_choice: 'primary', logo_hero_choice: 'none' }), { placement: 'header', locations: { header: 'primary', hero: 'none' }, fallback: null, explicit: true })
  assert.deepEqual(read({ logo_header_choice: 'none', logo_hero_choice: 'secondary' }), { placement: 'hero', locations: { header: 'none', hero: 'secondary' }, fallback: null, explicit: true })
  // Both: Header, keeping the header's logo. No Logo: Header with Logo 1.
  assert.deepEqual(read({ logo_header_choice: 'secondary', logo_hero_choice: 'primary' }), { placement: 'header', locations: { header: 'secondary', hero: 'none' }, fallback: 'both', explicit: true })
  assert.deepEqual(read({ logo_header_choice: 'none', logo_hero_choice: 'none' }), { placement: 'header', locations: { header: 'primary', hero: 'none' }, fallback: 'none', explicit: true })
  assert.equal(simplePlacement({ logo_header_choice: 'none', logo_hero_choice: 'none' }, { primary: false, secondary: true }).locations.header, 'secondary')
  // Never used the location picker: logo_placement decides, as it does today. Not a fallback.
  assert.deepEqual(read({ logo_placement: 'hero', logo_display: 'single' }), { placement: 'hero', locations: { header: 'none', hero: 'primary' }, fallback: null, explicit: false })
  assert.deepEqual(read({ logo_placement: 'header', logo_display: 'dual' }), { placement: 'header', locations: { header: 'both', hero: 'none' }, fallback: null, explicit: false })
  assert.equal(read({ logo_placement: 'anything-else' }).placement, 'hero', 'unknown old value reads like the website does: Hero')
})

test('logo selection offers only logos that exist (a saved pick whose file is gone stays visible)', () => {
  assert.deepEqual(logoSelectionOptions({ primary: true, secondary: false }, 'primary'), ['primary'])
  assert.deepEqual(logoSelectionOptions(files, 'primary'), ['primary', 'secondary', 'both'])
  assert.deepEqual(logoSelectionOptions({ primary: true, secondary: false }, 'both'), ['primary', 'both'])
})

test('Save publishes only the active location: the other keeps its saved colors and widths', () => {
  const saved: LogoChoices = { header1: 'white', hero1: 'original', header2: null, hero2: 'black' }
  const draft: LogoChoices = { header1: 'black', hero1: 'white', header2: 'original', hero2: 'original' }
  assert.deepEqual(publishedLogoDraft(saved, draft, { header: 'primary', hero: 'none' }), { header1: 'black', hero1: 'original', header2: 'original', hero2: 'black' })
  assert.deepEqual(publishedLogoDraft(saved, draft, { header: 'none', hero: 'both' }), { header1: 'white', hero1: 'white', header2: null, hero2: 'original' })
})

test('dimensions follow the logo shape, use the saved or automatic width, and shrink on a phone', () => {
  const widths: LogoWidths = { header1: null, hero1: 300, header2: null, hero2: null }
  const natural = { primary: { width: 320, height: 120 }, secondary: null }
  // Hero, saved width 300: height keeps the 320:120 shape.
  assert.deepEqual(logoDimensions('hero', 'primary', widths, natural, files), [{ slot: 'primary', label: 'Logo 1', width: 300, height: 113 }])
  // Header, automatic: limited by the 72 px header height, 320x120 -> 192 x 72.
  assert.deepEqual(logoDimensions('header', 'primary', widths, natural, files), [{ slot: 'primary', label: 'Logo 1', width: 192, height: 72 }])
  // Logo 2 size not known yet: left out rather than guessed.
  assert.equal(logoDimensions('header', 'both', widths, natural, files).length, 1)
  assert.ok(logoDimensions('hero', 'primary', widths, natural, files, 390)[0]!.width < 300)
})

test('Door Builder reads the same location rules (byte-identical logoLocations.ts) and shows each placement as saved', () => {
  // sha256 of Door-Builder-HGI-Assets visualizer @2e94b7e src/utils/logoLocations.ts (checked Dec 2, 2026).
  const doorBuilder = 'cbfc4c6ea4bf972e69aab8039b0ffe6dd673e8a1af2ffb1c148ab6ba33aae93f'
  assert.equal(createHash('sha256').update(readFileSync(new URL('../src/utils/logoLocations.ts', import.meta.url))).digest('hex'), doorBuilder)
  const surfaces = (l: LogoLocationChoices) => ({ homeHeader: surfaceLogoSlots(l, 'home-header'), homeHero: surfaceLogoSlots(l, 'home-hero'), pages: surfaceLogoSlots(l, 'page-header') })
  assert.deepEqual(surfaces(locationsForPlacement('header', 'primary')), { homeHeader: ['primary'], homeHero: [], pages: ['primary'] })
  assert.deepEqual(surfaces(locationsForPlacement('hero', 'primary')), { homeHeader: [], homeHero: ['primary'], pages: [] })
})

test('the Studio source has no Both / No Logo option and no "Where your logos appear" row', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const studio = [read('../src/components/StudioLogoManager.tsx'), read('../src/components/LogoPlacementPicker.tsx'), read('../src/pages/BrandingStudioPage.tsx')].join('\n')
  assert.doesNotMatch(studio, /Where your logos appear|LogoLocationStrip|'No Logo'|>Both</)
  assert.doesNotMatch(read('../src/features/branding-studio/logoPlacement.ts'), /LOGO_PLACEMENT_LABEL: Record<[^>]*>\s*=\s*\{[^}]*(both|none)/)
})

// ---------- In the Studio (browser) ----------

const port = 5268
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

async function open(query: string, { width = 1440, sheet = true, context: existing }: { width?: number; sheet?: boolean; context?: playwright.BrowserContext } = {}) {
  const context = existing ?? await browser!.newContext({ viewport: { width, height: width < 768 ? 844 : 900 } })
  const writes: Write[] = []
  if (!existing) {
    await context.addInitScript(() => window.localStorage.setItem('hgi:branding-studio-guide:v1:harness-dealer_admin', 'collapsed'))
    await context.route(`${supabase}/**`, async (route) => {
      const request = route.request()
      if (request.method() !== 'GET' && request.method() !== 'HEAD') writes.push({ url: request.url(), body: request.postDataJSON() as Record<string, unknown> | null })
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    })
  }
  const page = await context.newPage()
  page.on('dialog', (dialog) => void dialog.accept())
  await page.goto(`http://127.0.0.1:${port}/?role=admin&${query}&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  if (width < 1024 && sheet) await page.getByRole('button', { name: 'Edit Settings' }).click()
  if (sheet || width >= 1024) {
    await page.locator('#logo-original').waitFor()
    await page.waitForFunction(() => !document.body.textContent?.includes('Checking this file'))
  }
  return { page, context, writes }
}

const card = (page: playwright.Page, value: LogoPlacementChoice) => page.locator(`label.studio-placement__card[data-placement="${value}"]`)
const placed = (page: playwright.Page) => page.locator('input[name="studio-logo-placement"]:checked').inputValue()
const save = (page: playwright.Page) => page.locator('.branding-studio__actions .button--primary')
const discard = (page: playwright.Page) => page.locator('.branding-studio__actions .button--outline', { hasText: 'Discard Changes' })
const layout = (writes: Write[]) => writes.find((write) => write.url.includes('update_my_dealer_logo_layout'))?.body?.p_changes as Record<string, unknown> | undefined
const rpcNames = (writes: Write[]) => writes.filter((write) => write.url.includes('/rpc/')).map((write) => write.url.split('/rpc/')[1])

/** Which logos the preview draws in the header and the hero (by the synthetic logo's text). */
async function preview(page: playwright.Page) {
  return page.locator('.branding-studio__preview .db-appearance-preview').evaluate((root) => {
    const name = (image: Element) => {
      const svg = decodeURIComponent(image.getAttribute('src') ?? '')
      return svg.includes('Partner Co') ? 'logo2' : svg.includes('Prairie Sample') || svg.includes('Sample Doors') ? 'logo1' : 'other'
    }
    return {
      header: [...root.querySelectorAll(':scope > header img')].filter((i) => (i as HTMLImageElement).offsetWidth > 0).map(name),
      hero: [...root.querySelectorAll('.dealer-hero-logo img')].map(name),
    }
  })
}

test('Logo Placement has exactly two choices, Header and Hero', async () => {
  const { page, context } = await open('fixture=psw-like-two')
  await page.getByRole('heading', { name: 'Logo Placement' }).waitFor()
  const cards = page.locator('label.studio-placement__card')
  assert.equal(await cards.count(), 2)
  assert.deepEqual(await cards.evaluateAll((list) => list.map((el) => el.getAttribute('data-placement'))), ['header', 'hero'])
  assert.match((await card(page, 'header').innerText()).trim(), /^Header/)
  assert.match((await card(page, 'hero').innerText()).trim(), /^Hero/)
  assert.equal(await page.locator('input[name="studio-logo-placement"]').count(), 2)
  const body = await page.locator('.branding-studio').innerText()
  assert.doesNotMatch(body, /No Logo|Both\b|Where your logos appear|Homepage Header|Other Pages/)
  // Marked as selected, in color and in words for screen readers.
  assert.equal(await page.locator('.studio-placement__card.is-selected').count(), 1)
  assert.equal(await card(page, await placed(page) as LogoPlacementChoice).locator('[aria-label="selected"]').count(), 1)
  await context.close()
})

test('Header and Hero are mutually exclusive, and the preview moves the logo immediately', async () => {
  const { page, context, writes } = await open('fixture=psw-like-two')
  // Saved: the older Hero spot.
  assert.equal(await placed(page), 'hero')
  assert.deepEqual(await preview(page), { header: [], hero: ['logo1'] })
  await card(page, 'header').click()
  assert.equal(await placed(page), 'header')
  assert.equal(await page.locator('input[name="studio-logo-placement"]:checked').count(), 1)
  let shown = await preview(page)
  assert.deepEqual(shown.hero, [], 'Header selected: no logo in the hero')
  assert.ok(shown.header.length >= 1, 'Header selected: logo in the header')
  await card(page, 'hero').click()
  assert.equal(await placed(page), 'hero')
  shown = await preview(page)
  assert.deepEqual(shown.header, [], 'Hero selected: no logo in the header')
  assert.ok(shown.hero.length >= 1, 'Hero selected: logo in the hero')
  // Back where it started: nothing to save (a legacy Hero record is not rewritten for a no-op).
  assert.equal(await save(page).isDisabled(), true)
  assert.deepEqual(writes, [])
  await context.close()
})

test('Save writes only Header or Hero with the existing columns and call; nothing else', async () => {
  const { page, context, writes } = await open('fixture=psw-like-two')
  await card(page, 'header').click()
  await save(page).click()
  await page.getByText('Changes saved. Logo placement: Header.').waitFor()
  assert.deepEqual(rpcNames(writes), ['update_my_dealer_logo_layout'])
  assert.deepEqual(layout(writes), { logo_header_choice: 'primary', logo_hero_choice: 'none', logo_placement: 'header' })
  assert.equal(writes.length, 1, 'one write, no table update, no migration, no other call')
  await card(page, 'hero').click()
  await save(page).click()
  await page.waitForFunction(() => document.body.textContent?.includes('Changes saved. Logo placement: Hero.'))
  assert.deepEqual(writes.map((write) => (write.body?.p_changes as Record<string, unknown>)?.logo_hero_choice), ['none', 'primary'])
  for (const write of writes) for (const value of [((write.body?.p_changes ?? {}) as Record<string, unknown>).logo_header_choice, ((write.body?.p_changes ?? {}) as Record<string, unknown>).logo_hero_choice]) assert.ok(value !== 'both', 'Both is never written')
  await context.close()
})

test('saved settings persist after a refresh, and Discard restores the saved placement', async () => {
  const { page, context } = await open('fixture=psw-like-two&persist=1')
  assert.equal(await placed(page), 'hero')
  await card(page, 'header').click()
  await save(page).click()
  await page.getByText('Changes saved. Logo placement: Header.').waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('#logo-original').waitFor()
  assert.equal(await placed(page), 'header', 'Header is still selected after a refresh')
  assert.equal((await preview(page)).hero.length, 0)
  // Discard goes back to the saved Header, not to the original Hero.
  await card(page, 'hero').click()
  assert.deepEqual((await preview(page)).header, [])
  await discard(page).click()
  await page.getByText('Draft discarded. Logo placement is back to Header.').waitFor()
  assert.equal(await placed(page), 'header')
  assert.equal(await save(page).isDisabled(), true)
  assert.ok((await preview(page)).header.length >= 1)
  await context.close()
})

test('a dealer saved as Both opens as Header, nothing is written on open, and saving applies Header', async () => {
  const { page, context, writes } = await open('fixture=split')
  assert.equal(await placed(page), 'header')
  assert.equal(await page.locator('#studio-logo-fallback').count(), 1)
  assert.match(await page.locator('#studio-logo-fallback').innerText(), /currently shows the logo in both the header and the hero/)
  assert.equal(await save(page).isDisabled(), true, 'viewing is not a change')
  assert.deepEqual(writes, [])
  // The draft preview is the two-option view; Saved shows what the live website does today (both spots).
  const draft = await preview(page)
  assert.deepEqual(draft.hero, [])
  assert.deepEqual(draft.header, ['logo2'])
  const savedToggle = page.locator('.branding-studio__source button.is-saved')
  assert.equal(await savedToggle.isDisabled(), false)
  await savedToggle.click()
  const live = await preview(page)
  assert.ok(live.hero.length >= 1 && live.header.length >= 1, `Saved preview shows the live Both: ${JSON.stringify(live)}`)
  await page.locator('.branding-studio__source button', { hasText: 'Draft' }).click()
  await card(page, 'header').click()
  assert.equal(await save(page).isDisabled(), false)
  await save(page).click()
  await page.getByText('Changes saved. Logo placement: Header.').waitFor()
  assert.deepEqual(layout(writes), { logo_header_choice: 'secondary', logo_hero_choice: 'none', logo_placement: 'header' })
  await context.close()
})

test('a dealer saved as No Logo opens as Header with a note; Hero can be chosen instead; nothing written until Save', async () => {
  const { page, context, writes } = await open('fixture=none')
  assert.equal(await placed(page), 'header')
  assert.match(await page.locator('#studio-logo-fallback').innerText(), /currently shows no logo/)
  assert.deepEqual(writes, [])
  await card(page, 'hero').click()
  assert.equal(await placed(page), 'hero')
  assert.ok((await preview(page)).hero.length >= 1)
  assert.deepEqual(writes, [])
  await save(page).click()
  await page.getByText('Changes saved. Logo placement: Hero.').waitFor()
  assert.equal((layout(writes) as Record<string, unknown>).logo_header_choice, 'none')
  assert.equal((layout(writes) as Record<string, unknown>).logo_hero_choice, 'primary')
  await context.close()
})

test('logo selection, Original / White / Black and size work in the chosen spot; dimensions show in the preview', async () => {
  const { page, context, writes } = await open('fixture=dual')
  const tiles = page.locator('.studio-tiles input[name="studio-logo-choice"]')
  assert.deepEqual(await tiles.evaluateAll((list) => list.map((el) => (el as HTMLInputElement).value)), ['primary', 'secondary', 'both'])
  await page.locator('.studio-tile', { hasText: 'Logo 2' }).first().click()
  assert.deepEqual((await preview(page)).hero, ['logo2'])
  await page.locator('.studio-tile', { hasText: 'Logo 1' }).first().click()
  assert.deepEqual((await preview(page)).hero, ['logo1'])
  // Colors: the variations that exist are choosable; a missing one offers Generate instead of a dead option.
  const colors = page.locator('fieldset.studio-variants').first()
  assert.deepEqual(await colors.locator('.studio-variant__label').allInnerTexts().then((list) => list.map((text) => text.replace(' ✓', ''))), ['Original', 'White', 'Black'])
  await colors.locator('.studio-variant', { hasText: 'White' }).click()
  assert.equal(await colors.locator('input:checked').inputValue(), 'white')
  // Size: the number box sets the width and the preview caption shows the result.
  const caption = page.getByTestId('logo-dimensions')
  const before = await caption.innerText()
  await page.locator('input.studio-width__number').first().fill('200')
  await page.locator('input.studio-width__number').first().press('Enter')
  const after = await caption.innerText()
  assert.notEqual(after, before)
  assert.match(after, /200 × \d+ px on desktop/)
  await page.getByRole('button', { name: 'Mobile' }).click()
  assert.match(await caption.innerText(), /on a phone/)
  await save(page).click()
  await page.getByText(/Changes saved\./).waitFor()
  const changes = layout(writes) as Record<string, unknown>
  assert.equal(changes.logo_hero_width, 200)
  assert.equal(changes.logo_header_variant, 'white', 'the hero color (logo_header_variant) is the one that changed')
  assert.equal(changes.logo_pages_variant, 'white', 'the header color is sent back unchanged, not edited')
  await context.close()
})

test('preview toolbar: Website Preview, Desktop / Mobile, Draft / Saved; the "Where your logos appear" row is gone', async () => {
  const { page, context } = await open('fixture=psw-like-two')
  const bar = page.locator('.branding-studio__preview-bar')
  assert.match(await bar.innerText(), /Website Preview/)
  assert.deepEqual(await bar.locator('button').allInnerTexts(), ['Homepage', 'Inner pages', 'Footer', 'Desktop', 'Mobile', 'Draft', 'Saved'])
  assert.equal(await page.locator('.studio-where, [aria-label="Where your logos appear"]').count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Mobile' }).getAttribute('aria-pressed'), 'false')
  await page.getByRole('button', { name: 'Mobile' }).click()
  assert.equal(await page.getByRole('button', { name: 'Mobile' }).getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.db-preview-frame.is-mobile').count(), 1)
  await page.getByRole('button', { name: 'Desktop' }).click()
  assert.equal(await page.locator('.db-preview-frame.is-mobile').count(), 0)
  // Saved is only available when there is something to compare.
  assert.equal(await page.locator('.branding-studio__source button.is-saved').isDisabled(), true)
  await card(page, 'header').click()
  assert.equal(await page.locator('.branding-studio__source button.is-saved').isDisabled(), false)
  await page.locator('.branding-studio__source button.is-saved').click()
  assert.deepEqual(await preview(page), { header: [], hero: ['logo1'] }, 'Saved shows the saved Hero')
  await page.locator('.branding-studio__source button', { hasText: 'Draft' }).click()
  assert.equal((await preview(page)).hero.length, 0)
  // Colors tab is still there and still works.
  await page.getByRole('button', { name: 'Colors' }).click()
  await page.locator('#studio-header-color').waitFor()
  await context.close()
})

test('preview and open-site links point to the right dealer and never save (t264u)', async () => {
  for (const [fixture, slug, company] of [['psw-like-two', 'sample-doors-test', 'Prairie Sample Windows'], ['other-dealer', 'other-dealer-test', 'Other Dealer']] as const) {
    const { page, context, writes } = await open(`fixture=${fixture}`)
    const live = page.locator('a.branding-studio__live')
    assert.equal(await live.count(), 1)
    const href = await live.getAttribute('href')
    assert.match(href ?? '', new RegExp(`^https://[^/]+/${slug}$`), `${fixture} opens its own website`)
    for (const other of ['sample-doors-test', 'other-dealer-test'].filter((item) => item !== slug)) assert.ok(!href!.includes(other))
    assert.equal(await live.getAttribute('target'), '_blank')
    assert.match((await live.getAttribute('rel')) ?? '', /noreferrer/)
    assert.equal(await live.evaluate((el) => el.hasAttribute('onclick') || el.tagName !== 'A'), false)
    // With unsaved changes: the link is an ordinary link (no save, no draft sent), and the draft is still unsaved after.
    await card(page, (await placed(page)) === 'header' ? 'hero' : 'header').click()
    assert.equal(await page.locator('.branding-studio__status').innerText(), 'Unsaved changes')
    const popups: string[] = []
    context.on('page', (opened) => popups.push(opened.url()))
    await context.route(/^https:\/\/(www\.)?hgidoorbuilder\.com\/.*/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>live</title>' }))
    const [popup] = await Promise.all([context.waitForEvent('page'), live.click()])
    await popup.waitForLoadState('domcontentloaded')
    assert.equal(new URL(popup.url()).pathname, `/${slug}`, 'the new tab is this dealer\'s website')
    assert.equal(new URL(popup.url()).search, '', 'no draft or query is passed to the live site')
    await popup.close()
    assert.deepEqual(writes, [], 'opening the website saved nothing')
    assert.equal(await page.locator('.branding-studio__status').innerText(), 'Unsaved changes', 'the draft stays a draft')
    // Links inside the preview: the dealer's own website, tel/anchor links; clicking them saves nothing and stays here.
    const links = await page.locator('.branding-studio__preview a').evaluateAll((list) => list.map((el) => (el as HTMLAnchorElement).getAttribute('href') ?? ''))
    for (const link of links) assert.match(link, /^(https:\/\/|tel:|#)/, `preview link ${link} is a plain link`)
    const own = page.locator('.branding-studio__preview a.dealer-website-link')
    if (await own.count()) {
      assert.equal(await own.getAttribute('href'), 'https://sampledoors.example/')
      await own.click()
      assert.match(page.url(), /127\.0\.0\.1/, 'preview links do not navigate this tab away')
    }
    assert.deepEqual(writes, [])
    assert.ok(company)
    await context.close()
  }
})

test('Dealer Members get Access Denied instead of the Studio; Dealer Admins keep full placement editing', async () => {
  // After PR #54: Members never reach the Website Branding Studio. The route shows Access Denied and nothing is written.
  const member = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const memberWrites: string[] = []
  await member.route(`${supabase}/**`, async (route) => {
    if (route.request().method() !== 'GET' && route.request().method() !== 'HEAD') memberWrites.push(route.request().url())
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const memberPage = await member.newPage()
  await memberPage.goto(`http://127.0.0.1:${port}/?role=member&fixture=split&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await memberPage.getByRole('heading', { name: 'This page is for Dealer Admins' }).waitFor()
  assert.equal(await memberPage.locator('.branding-studio, #studio-logo-placement, .studio-placement__card, input[type="file"]').count(), 0)
  assert.deepEqual(memberWrites, [])
  await member.close()

  const { page, context } = await open('fixture=split')
  for (const value of ['header', 'hero'] as const) assert.equal(await card(page, value).locator('input').isDisabled(), false, `${value} enabled`)
  assert.equal(await page.locator('#logo-original input').first().isDisabled(), false)
  assert.equal(await page.locator('input.studio-width__number').first().isDisabled(), false)
  await context.close()
})

test('responsive: 1440, 1024, 768, 390 and 375 have no sideways scroll, nothing overlaps, and the placement cards sit at the top', async () => {
  for (const width of [1440, 1024, 768, 390, 375]) {
    const { page, context } = await open('fixture=dual', { width, sheet: false })
    if (width < 1024) {
      const edit = page.getByRole('button', { name: 'Edit Settings' })
      const box = await edit.boundingBox()
      assert.ok(box && box.y + box.height <= 844 && box.height >= 32, `${width}px Edit Settings in the first screen ${JSON.stringify(box)}`)
      await edit.click()
      await page.locator('#logo-original').waitFor()
    } else {
      // Desktop: the preview stays wider than the settings panel.
      const preview = await page.locator('.branding-studio__preview').boundingBox()
      const editor = await page.locator('.branding-studio__editor').boundingBox()
      assert.ok(preview && editor && preview.width > editor.width * (width >= 1280 ? 1.45 : 1.1), `${width}px preview ${preview?.width} vs settings ${editor?.width}`)
    }
    const head = await page.getByRole('heading', { name: 'Logo Placement' }).boundingBox()
    assert.ok(head && head.y < 400, `${width}px placement near the top (${head?.y})`)
    const fits = await page.locator('.studio-placement__card, .studio-tile, .studio-variant').evaluateAll((cards) => cards.every((el) => {
      const box = el.getBoundingClientRect()
      const panel = el.closest('.branding-studio__editor')!.getBoundingClientRect()
      return box.width >= 56 && box.left >= panel.left - 1 && box.right <= panel.right + 1
    }))
    assert.equal(fits, true, `${width}px controls inside the panel`)
    const targets = await page.locator('.studio-placement__card, .studio-tile, .studio-color, .studio-slot__replace').evaluateAll((list) => list.every((el) => el.getBoundingClientRect().height >= 32))
    assert.equal(targets, true, `${width}px touch targets are at least 32px tall`)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `${width}px overflow ${overflow}`)
    const inner = await page.locator('.branding-studio__editor').evaluate((el) => el.scrollWidth - el.clientWidth)
    assert.ok(inner <= 1, `${width}px settings overflow ${inner}`)
    if (width < 1024) {
      await page.locator('.studio-more summary').scrollIntoViewIfNeeded()
      const reachable = await page.evaluate(() => {
        const close = document.querySelector('.branding-studio__sheet-bar button')!.getBoundingClientRect()
        return Boolean(document.elementFromPoint(close.left + close.width / 2, close.top + close.height / 2)?.closest('.branding-studio__sheet-bar'))
      })
      assert.equal(reachable, true, `${width}px Close reachable`)
    }
    await context.close()
  }
})

test('logo settings are Homepage and Inner pages only; a saved footer logo is not shown or saved', async () => {
  const { page, context, writes } = await open('fixture=tag-like')
  const tabs = page.locator('.studio-place-tabs button')
  assert.deepEqual(await tabs.allInnerTexts(), ['Homepage', 'Inner pages'])
  assert.equal(await page.locator('#studio-footer-title, #studio-primary-footer-width-range, #studio-primary-footer-width-number').count(), 0)
  await tabs.nth(1).click()
  await page.locator('.db-appearance-preview[data-preview-page="builder"] > header img').first().waitFor()
  const desktop = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('.db-appearance-preview[data-preview-page="builder"] > header')!
    const logo = header.querySelector('img')!
    const actions = header.querySelector<HTMLElement>('.dealer-header-actions')!
    const step = document.querySelector<HTMLElement>('.db-appearance-preview .stepper button')!
    const toggle = document.querySelector<HTMLElement>('.db-appearance-preview .preview-toolbar .preview-view-toggle')!
    const box = (el: HTMLElement) => el.getBoundingClientRect()
    const logoBox = box(logo)
    const actionsBox = box(actions)
    const headerBox = box(header)
    return {
      logoLeft: logoBox.left,
      stepLeft: box(step).left,
      actionsRight: actionsBox.right,
      toggleRight: box(toggle).right,
      logoMid: (logoBox.top + logoBox.bottom) / 2,
      actionsMid: (actionsBox.top + actionsBox.bottom) / 2,
      headerMid: (headerBox.top + headerBox.bottom) / 2,
    }
  })
  assert.ok(Math.abs(desktop.logoLeft - desktop.stepLeft) <= 2, `logo left ${desktop.logoLeft} vs Door step ${desktop.stepLeft}`)
  assert.ok(Math.abs(desktop.actionsRight - desktop.toggleRight) <= 2, `header buttons ${desktop.actionsRight} vs view controls ${desktop.toggleRight}`)
  assert.ok(Math.abs(desktop.logoMid - desktop.headerMid) <= 4 && Math.abs(desktop.actionsMid - desktop.headerMid) <= 4, `vertical center ${JSON.stringify(desktop)}`)
  await page.locator('.branding-studio__toggles').getByRole('button', { name: 'Footer', exact: true }).click()
  await page.locator('.db-appearance-preview[data-preview-page="footer"] .shared-site-footer').waitFor()
  const footer = await page.locator('.db-appearance-preview[data-preview-page="footer"] .shared-site-footer').evaluate((element) => ({
    dealerLogo: element.querySelectorAll('.dealer-footer-logo').length,
    mark: element.querySelector('.hgi-attribution img')?.getAttribute('src') ?? '',
    attribution: (element.querySelector('.hgi-attribution span')?.textContent ?? '').trim(),
    contacts: [...element.querySelectorAll('.site-footer-contact span')].map((node) => (node.textContent ?? '').trim()),
    buttons: [...element.querySelectorAll('.site-footer-actions button')].map((node) => (node.textContent ?? '').trim()),
  }))
  assert.equal(footer.dealerLogo, 0)
  assert.equal(footer.mark, '/appearance-preview/hgi-logo-white.png')
  assert.match(footer.attribution, /provided by/)
  assert.deepEqual(footer.contacts, ['(260) 555-0148', 'tagexteriors.example'])
  assert.deepEqual(footer.buttons, ['Feedback', 'Dealer Mode'])
  assert.equal(await page.locator('.studio-place-tabs button', { hasText: 'Footer' }).count(), 0)
  assert.equal(await page.locator('.studio-place-tabs button[aria-pressed="true"]').innerText(), 'Inner pages')
  await page.locator('#studio-primary-inner-width-number').fill('200')
  await page.locator('#studio-primary-inner-width-number').press('Enter')
  await save(page).click()
  await page.getByText(/Changes saved\./).waitFor()
  const payload = JSON.stringify(writes)
  assert.equal(payload.includes('logo_footer'), false, payload)
  assert.match(payload, /logo_inner_width/)
  await context.close()

  const phone = await open('fixture=tag-like', { width: 390, sheet: false })
  await phone.page.locator('.branding-studio__toggles').getByRole('button', { name: 'Inner pages', exact: true }).click()
  await phone.page.locator('.db-appearance-preview[data-preview-page="builder"] > header img').first().waitFor()
  const mobile = await phone.page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('.db-appearance-preview[data-preview-page="builder"] > header')!
    const logo = header.querySelector('img')!
    const actions = header.querySelector<HTMLElement>('.dealer-header-actions')!
    const step = document.querySelector<HTMLElement>('.db-appearance-preview .stepper button')!
    const box = (el: HTMLElement) => el.getBoundingClientRect()
    const logoBox = box(logo)
    const actionsBox = box(actions)
    const headerBox = box(header)
    return {
      logoLeft: logoBox.left,
      stepLeft: box(step).left,
      actionsRight: actionsBox.right,
      headerRight: headerBox.right,
      logoMid: (logoBox.top + logoBox.bottom) / 2,
      actionsMid: (actionsBox.top + actionsBox.bottom) / 2,
      headerMid: (headerBox.top + headerBox.bottom) / 2,
      dealerLogo: document.querySelectorAll('.dealer-footer-logo').length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  assert.ok(Math.abs(mobile.logoLeft - mobile.stepLeft) <= 2, `phone logo ${mobile.logoLeft} vs Door step ${mobile.stepLeft}`)
  assert.ok(mobile.actionsRight <= mobile.headerRight + 1 && mobile.headerRight - mobile.actionsRight <= 16, `phone buttons stay inside the header ${JSON.stringify(mobile)}`)
  assert.ok(Math.abs(mobile.logoMid - mobile.headerMid) <= 6 && Math.abs(mobile.actionsMid - mobile.headerMid) <= 6, `phone vertical center ${JSON.stringify(mobile)}`)
  assert.equal(mobile.dealerLogo, 0)
  assert.ok(mobile.overflow <= 1, `phone overflow ${mobile.overflow}`)
  await phone.context.close()
})
