import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright from 'playwright-core'
import { logoLocationSummary, logoLocationsChanged, savedLogoChoices, savedLogoLocations } from '../src/features/branding-studio/logoChoices.ts'
import { dealerHeroShowsLogo, doorBuilderLocationPreview, doorBuilderLogoPreview, type DoorBuilderPreviewSurface } from '../src/utils/dealerLogoVariants.ts'
import {
  legacyColumnsForLocations,
  legacyLogoLocations,
  logoLocations,
  normalizeLogoLocationChoice,
  surfaceLogoSlots,
  type LogoLocationChoice,
} from '../src/utils/logoLocations.ts'

// Header/Hero logo picker in the Website Branding Studio (Logos tab). Synthetic TEST ONLY dealers from
// src/dealerPortalHarness.tsx; every Supabase request is answered locally and nothing reaches a real dealer.

const CHOICES: LogoLocationChoice[] = ['primary', 'secondary', 'both', 'none']
const file = (name: string) => `https://cdn.example.test/${name}.png`

test('saved choices are only the four known values; anything else is not a choice', () => {
  for (const value of CHOICES) assert.equal(normalizeLogoLocationChoice(value), value)
  for (const value of [null, undefined, '', 'Primary', 'logo1', 1, {}]) assert.equal(normalizeLogoLocationChoice(value), null)
})

test('until a choice is saved, today\'s spot and Logo 2 display decide the look', () => {
  assert.deepEqual(legacyLogoLocations('hero', 'single'), { header: 'primary', hero: 'primary' })
  assert.deepEqual(legacyLogoLocations('hero', 'dual'), { header: 'both', hero: 'both' })
  assert.deepEqual(legacyLogoLocations('header', 'single'), { header: 'primary', hero: 'none' })
  assert.deepEqual(legacyLogoLocations('header', 'dual'), { header: 'both', hero: 'none' })
  assert.equal(logoLocations({ placement: 'hero', display: 'single' }).explicit, false)
  // One saved location is enough to switch to saved choices; the other keeps today's look.
  assert.deepEqual(logoLocations({ headerChoice: 'secondary', placement: 'hero', display: 'single' }), { header: 'secondary', hero: 'primary', explicit: true })
  // The homepage header never repeats a logo the hero already shows; other pages follow the Header choice.
  const psw = legacyLogoLocations('hero', 'single')
  assert.deepEqual(surfaceLogoSlots(psw, 'home-header'), [])
  assert.deepEqual(surfaceLogoSlots(psw, 'page-header'), ['primary'])
  const split = { header: 'secondary', hero: 'primary' } as const
  assert.deepEqual(surfaceLogoSlots(split, 'home-header'), ['secondary'])
  assert.deepEqual(surfaceLogoSlots(split, 'home-hero'), ['primary'])
  assert.deepEqual(surfaceLogoSlots(split, 'page-header'), ['secondary'])
  // Old columns written alongside a choice, for a site that has not been updated yet.
  assert.deepEqual(legacyColumnsForLocations(split), { logo_placement: 'hero', logo_display: 'dual' })
  assert.deepEqual(legacyColumnsForLocations({ header: 'primary', hero: 'none' }), { logo_placement: 'header', logo_display: 'single' })
  assert.deepEqual(legacyColumnsForLocations({ header: 'none', hero: 'none' }), { logo_placement: 'header', logo_display: 'single' })
})

test('every existing dealer previews exactly as before while no choice is saved', () => {
  const surfaces: DoorBuilderPreviewSurface[] = ['home-header', 'home-hero', 'page-header', 'find-my-door']
  const variants = [null, 'original', 'white', 'black'] as const
  let checked = 0
  for (const placement of ['header', 'hero', null]) for (const display of ['single', 'dual', null]) {
    for (const headerVariant of variants) for (const pagesVariant of variants) for (const secondaryVariant of variants) {
      for (const secondary of [null, file('two')]) for (const secondaryWhite of [null, file('two-white')]) for (const secondaryColor of ['#111827', '#f8fafc']) {
        const dealer = {
          logo_url: file('one'), logo_light_url: file('one-white'), logo_black_url: null,
          logo_generated_light_url: null, logo_generated_light_usable: null, logo_generated_black_url: file('one-black'), logo_generated_black_usable: true,
          logo_placement: placement, logo_display: display,
          logo_header_variant: headerVariant, logo_pages_variant: pagesVariant,
          logo_secondary_url: secondary, logo_secondary_light_url: secondaryWhite,
          logo_secondary_header_variant: secondaryVariant, logo_secondary_pages_variant: secondaryVariant,
          secondary_color: secondaryColor,
          logo_header_choice: null, logo_hero_choice: null,
        }
        for (const surface of surfaces) {
          const before = doorBuilderLogoPreview(dealer, surface)
          const after = doorBuilderLocationPreview(dealer, surface)
          const expected = before?.primaryUrl ? [before.primaryUrl, ...(before.showPair && before.secondaryUrl ? [before.secondaryUrl] : [])] : []
          assert.deepEqual(after.urls, expected, JSON.stringify({ surface, placement, display, headerVariant, pagesVariant, secondaryVariant }))
          assert.equal(after.showsName, Boolean(before))
          checked++
        }
        assert.equal(dealerHeroShowsLogo(dealer), placement !== 'header')
      }
    }
  }
  assert.equal(checked, 9 * 64 * 8 * 4)
})

test('Header and Hero are independent; each logo keeps its own color; a missing file is never swapped', () => {
  const base = {
    logo_url: file('one'), logo_light_url: file('one-white'), logo_black_url: null,
    logo_placement: 'hero', logo_display: 'dual',
    logo_header_variant: 'original', logo_pages_variant: 'white',
    logo_secondary_url: file('two'), logo_secondary_light_url: file('two-white'),
    logo_secondary_header_variant: null, logo_secondary_pages_variant: 'white',
    secondary_color: '#111827',
  }
  const split = { ...base, logo_header_choice: 'secondary', logo_hero_choice: 'primary' }
  assert.deepEqual(doorBuilderLocationPreview(split, 'home-header'), { urls: [file('two-white')], slots: ['secondary'], showsName: false })
  assert.deepEqual(doorBuilderLocationPreview(split, 'home-hero'), { urls: [file('one')], slots: ['primary'], showsName: false })
  assert.deepEqual(doorBuilderLocationPreview(split, 'page-header').urls, [file('two-white')])
  assert.deepEqual(doorBuilderLocationPreview(split, 'find-my-door').urls, [file('two-white')])
  for (const header of CHOICES) {
    assert.deepEqual(doorBuilderLocationPreview({ ...split, logo_header_choice: header }, 'home-hero').urls, [file('one')], `hero unchanged by Header ${header}`)
  }
  for (const hero of CHOICES) {
    assert.deepEqual(doorBuilderLocationPreview({ ...split, logo_hero_choice: hero }, 'page-header').urls, [file('two-white')], `other pages unchanged by Hero ${hero}`)
  }
  // Logo 2 Black has no file: nothing shows rather than Original, White or Logo 1.
  assert.deepEqual(doorBuilderLocationPreview({ ...split, logo_secondary_pages_variant: 'black' }, 'page-header').urls, [])
  // None shows nothing anywhere; the hero class follows the Hero choice.
  const none = { ...base, logo_header_choice: 'none', logo_hero_choice: 'none' }
  for (const surface of ['home-header', 'home-hero', 'page-header', 'find-my-door'] as const) assert.deepEqual(doorBuilderLocationPreview(none, surface).urls, [])
  assert.equal(dealerHeroShowsLogo(none), false)
  assert.equal(dealerHeroShowsLogo(split), true)
  // Both logos with the homepage header de-duplicated against the hero.
  const both = { ...base, logo_header_choice: 'both', logo_hero_choice: 'secondary' }
  assert.deepEqual(doorBuilderLocationPreview(both, 'home-header').slots, ['primary'])
  assert.deepEqual(doorBuilderLocationPreview(both, 'page-header').slots, ['primary', 'secondary'])
})

test('the Studio reads saved choices, counts only real changes, and summarizes each location', () => {
  const dealer = { logo_url: file('one'), logo_secondary_url: file('two'), logo_placement: 'hero', logo_display: 'single', logo_header_choice: null, logo_hero_choice: null }
  const saved = savedLogoLocations(dealer)
  assert.deepEqual(saved, { header: 'primary', hero: 'primary' })
  assert.equal(logoLocationsChanged(saved, null), false)
  assert.equal(logoLocationsChanged(saved, { header: 'primary', hero: 'primary' }), false, 'picking today\'s look again changes nothing')
  assert.equal(logoLocationsChanged(saved, { header: 'secondary', hero: 'primary' }), true)
  const split = { ...dealer, logo_header_choice: 'secondary', logo_hero_choice: 'primary', logo_secondary_pages_variant: 'white', logo_secondary_light_url: file('two-white') }
  const rows = logoLocationSummary(split, savedLogoChoices(split), 'hero')
  assert.deepEqual(rows.map((row) => [row.id, row.logos.map((logo) => `${logo.label}:${logo.variant}`)]), [
    ['home-header', ['Logo 2:white']],
    ['home-hero', ['Logo 1:original']],
    ['pages', ['Logo 2:white']],
  ])
  // Before a choice is saved the summary is exactly as before.
  assert.deepEqual(logoLocationSummary(dealer, savedLogoChoices(dealer), 'hero').map((row) => row.id), ['homepage', 'pages'])
})

const port = 5265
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

const location = (page: playwright.Page, area: 'header' | 'hero') => page.locator(`#studio-location-${area}`)
async function choose(page: playwright.Page, area: 'header' | 'hero', value: LogoLocationChoice) {
  await location(page, area).locator('label.studio-segment-option', { has: page.locator(`input[value="${value}"]`) }).click()
}
async function choosePlacement(page: playwright.Page, value: 'header' | 'hero' | 'both' | 'none') {
  await page.locator(`label.studio-placement__card[data-placement="${value}"]`).click()
}
async function chosen(page: playwright.Page, area: 'header' | 'hero') {
  return location(page, area).locator(`input[name="studio-location-${area}"]:checked`).inputValue()
}
async function color(page: playwright.Page, area: 'header' | 'hero', logo: 'Logo 1' | 'Logo 2') {
  const picked = location(page, area).locator('fieldset.studio-variants', { has: page.locator('legend', { hasText: `${logo} color` }) }).locator('input:checked')
  return (await picked.count()) ? picked.inputValue() : null
}
async function pickColor(page: playwright.Page, area: 'header' | 'hero', logo: 'Logo 1' | 'Logo 2', variant: 'original' | 'white' | 'black') {
  await location(page, area).locator('fieldset.studio-variants', { has: page.locator('legend', { hasText: `${logo} color` }) })
    .locator('label.studio-variant', { has: page.locator(`input[value="${variant}"]`) }).click()
}

/** Which synthetic file each preview location shows: logo1 / logo2 / logo2-white, with its saved width. */
async function preview(page: playwright.Page) {
  return page.locator('.branding-studio__preview .db-appearance-preview').evaluate((root) => {
    const describe = (image: Element) => {
      const svg = decodeURIComponent(image.getAttribute('src') ?? '')
      const name = svg.includes('Partner Co') ? (svg.includes('fill="#ffffff"') ? 'logo2-white' : 'logo2') : svg.includes('Prairie Sample') ? 'logo1' : 'other'
      const width = (image as HTMLImageElement).offsetWidth
      return `${name}${image.getAttribute('data-logo-width') ? `@${image.getAttribute('data-logo-width')}` : ''}${width > 0 ? '' : ' (hidden)'}`
    }
    return {
      header: [...root.querySelectorAll(':scope > header img')].map(describe),
      hero: [...root.querySelectorAll('.dealer-hero-logo img')].map(describe),
      logoInHero: root.classList.contains('dealer-logo-in-hero'),
    }
  })
}

const save = (page: playwright.Page) => page.locator('.branding-studio__actions .button--primary')
const discard = (page: playwright.Page) => page.locator('.branding-studio__actions .button--outline', { hasText: 'Discard Changes' })
const rpcNames = (writes: Write[]) => writes.filter((write) => write.url.includes('/rpc/')).map((write) => write.url.split('/rpc/')[1])

test('a PSW-like dealer looks the same, then puts Logo 2 in the Header and keeps Logo 1 in the Hero', async () => {
  const { page, context, writes } = await open('fixture=psw-like-two')
  assert.deepEqual(await preview(page), { header: [], hero: ['logo1'], logoInHero: true }, 'unchanged before any choice')
  assert.equal(await chosen(page, 'header'), 'primary')
  assert.equal(await chosen(page, 'hero'), 'primary')
  assert.equal(await save(page).isDisabled(), true)
  assert.equal(await page.getByRole('heading', { name: 'Homepage logo spot' }).count(), 0, 'old spot control replaced')

  await choose(page, 'header', 'secondary')
  assert.equal(await chosen(page, 'hero'), 'primary', 'Header never changes the Hero')
  // Nothing is chosen for Logo 2 yet, so the header shows the same file the site uses today for an unset
  // choice on a dark header (its White file), labeled "Showing now"; no choice is written for the dealer.
  assert.deepEqual(await preview(page), { header: ['logo2-white'], hero: ['logo1'], logoInHero: true })
  assert.equal(await color(page, 'header', 'Logo 2'), null, 'no variation picked automatically')
  await location(page, 'header').getByText('Showing now').waitFor()
  await pickColor(page, 'header', 'Logo 2', 'original')
  assert.deepEqual(await preview(page), { header: ['logo2'], hero: ['logo1'], logoInHero: true })
  await pickColor(page, 'header', 'Logo 2', 'white')
  await location(page, 'header').locator('#studio-secondary-header-width-number').fill('150')
  await location(page, 'hero').locator('#studio-primary-hero-width-number').fill('300')
  assert.deepEqual(await preview(page), { header: ['logo2-white@150'], hero: ['logo1@300'], logoInHero: true })
  assert.match(await page.locator('.studio-where').textContent() ?? '', /Homepage header.*Logo 2 · White · 150 px.*Homepage hero.*Logo 1/)

  await save(page).click()
  await page.getByText('Changes saved.').waitFor()
  // Choices, Logo 2 display, colors and widths are ONE write: all of it is saved or none of it.
  assert.deepEqual(rpcNames(writes), ['update_my_dealer_logo_layout'])
  assert.equal(writes[0].body?.p_dealer_id, '99999999-0000-4000-8000-000000000057')
  const changes = writes[0].body?.p_changes as Record<string, unknown>
  assert.equal(changes.logo_header_choice, 'secondary')
  assert.equal(changes.logo_hero_choice, 'primary')
  assert.equal(changes.logo_display, 'dual')
  assert.equal('logo_placement' in changes, false, 'the hero stays the old spot, so placement is not written')
  assert.equal(changes.logo_secondary_pages_variant, 'white')
  assert.equal(changes.logo_header_variant, null, 'Logo 1 hero color stays unset')
  assert.equal(changes.logo_secondary_header_width, 150)
  assert.equal(changes.logo_hero_width, 300)
  // After saving, the exact choices stay.
  assert.equal(await chosen(page, 'header'), 'secondary')
  assert.equal(await chosen(page, 'hero'), 'primary')
  assert.equal(await color(page, 'header', 'Logo 2'), 'white')
  assert.deepEqual(await preview(page), { header: ['logo2-white@150'], hero: ['logo1@300'], logoInHero: true })
  assert.equal(await save(page).isDisabled(), true)
  await context.close()
})

test('a saved split loads exactly; switching logos keeps each logo\'s own color and width; Discard restores it', async () => {
  const { page, context, writes } = await open('fixture=split')
  assert.equal(await chosen(page, 'header'), 'secondary')
  assert.equal(await chosen(page, 'hero'), 'primary')
  assert.equal(await color(page, 'header', 'Logo 2'), 'white')
  assert.equal(await color(page, 'hero', 'Logo 1'), 'original')
  assert.deepEqual(await preview(page), { header: ['logo2-white@150'], hero: ['logo1@300'], logoInHero: true })

  await choose(page, 'header', 'primary')
  assert.equal(await color(page, 'header', 'Logo 1'), null, 'Logo 1 in the header is not given a color automatically')
  assert.deepEqual((await preview(page)).hero, ['logo1@300'], 'the Hero is unchanged')
  await choose(page, 'header', 'secondary')
  assert.equal(await color(page, 'header', 'Logo 2'), 'white')
  assert.equal(await location(page, 'header').locator('#studio-secondary-header-width-number').inputValue(), '150')
  assert.equal(await save(page).isDisabled(), true, 'back to the saved choice: nothing to save')

  await choosePlacement(page, 'header')
  assert.deepEqual(await preview(page), { header: ['logo2-white@150'], hero: [], logoInHero: false })
  assert.equal(await chosen(page, 'header'), 'secondary', 'Hero never changes the Header')
  await discard(page).click()
  await page.getByText('Draft discarded.').waitFor()
  assert.equal(await chosen(page, 'hero'), 'primary')
  assert.deepEqual(await preview(page), { header: ['logo2-white@150'], hero: ['logo1@300'], logoInHero: true })
  assert.deepEqual(writes, [])
  await context.close()
})

test('None leaves the location empty, and only logos that exist can be picked', async () => {
  const none = await open('fixture=none')
  assert.deepEqual(await preview(none.page), { header: [], hero: [], logoInHero: false })
  assert.equal(await none.page.locator('input[name="studio-logo-placement"]:checked').inputValue(), 'none')
  assert.equal(await none.page.locator('#studio-location-header, #studio-location-hero').count(), 0)
  assert.equal(await none.page.locator('#studio-location-header fieldset.studio-variants').count(), 0)
  await none.context.close()

  const single = await open('fixture=psw-like')
  for (const area of ['header', 'hero'] as const) {
    // Only logos that exist are offered: with Logo 1 alone there is nothing to pick between.
    assert.equal(await location(single.page, area).locator('input[value="secondary"]').count(), 0, `${area}: no Logo 2 file`)
    assert.equal(await location(single.page, area).locator('input[value="both"]').count(), 0, `${area}: Both needs two logos`)
    assert.match(await location(single.page, area).locator('.studio-location__single').innerText(), /Shows Logo 1/)
  }
  assert.equal(await single.page.locator('input[name="studio-logo-placement"][value="none"]').isDisabled(), false)
  await single.context.close()
})

test('before the new columns exist the Studio keeps the old spot and Logo 2 controls and writes no choice', async () => {
  const { page, context, writes } = await open('fixture=psw-like-two&widths=off')
  await page.getByRole('heading', { name: 'Homepage logo spot' }).waitFor()
  assert.equal(await page.locator('#studio-location-header, #studio-location-hero').count(), 0)
  await page.locator('label.studio-segment-option', { has: page.locator('input[name="studio-homepage-spot"][value="header"]') }).click()
  await save(page).click()
  await page.getByText('Changes saved.').waitFor()
  assert.deepEqual(rpcNames(writes), ['update_my_dealer_logo_placement'])
  await context.close()
})

test('members are shown Access Denied instead of the Header and Hero choices', async () => {
  // Dealer Members no longer reach the Website Branding Studio: the route shows Access Denied and the studio never mounts.
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const writes: string[] = []
  await context.route(`${supabase}/**`, async (route) => {
    if (route.request().method() !== 'GET' && route.request().method() !== 'HEAD') writes.push(route.request().url())
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/?role=member&fixture=split&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'This page is for Dealer Admins' }).waitFor()
  assert.equal(await page.locator('.branding-studio, #studio-location-header, #studio-location-hero, input[type="number"], input[type="file"]').count(), 0)
  assert.equal(writes.length, 0)
  await context.close()
})

test('the Header and Hero pickers fit phones and tablets without sideways scrolling', async () => {
  for (const width of [375, 390, 768, 1024]) {
    const { page, context } = await open('fixture=split', { width })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `${width}px overflow ${overflow}`)
    const fits = await page.locator('.studio-location').evaluateAll((sections) => sections.every((section) => {
      const box = section.getBoundingClientRect()
      const panel = section.closest('.branding-studio__editor')!.getBoundingClientRect()
      return box.width > 0 && box.left >= panel.left - 1 && box.right <= panel.right + 1
    }))
    assert.equal(fits, true, `${width}px pickers inside the panel`)
    await context.close()
  }
})
