import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import playwright from 'playwright-core'
import { savedLogoChoices, savedLogoLocations, savedLogoWidths, type LogoChoices, type LogoWidths } from '../src/features/branding-studio/logoChoices.ts'
import {
  locationsForPlacement,
  placementOf,
  publishedLogoDraft,
  rememberLocations,
  type LogoPlacementChoice,
} from '../src/features/branding-studio/logoPlacement.ts'
import { surfaceLogoSlots, type LogoLocationChoices } from '../src/utils/logoLocations.ts'

// Logos tab, placement first: "Where should your logo appear?" (Header, Hero, Both, No Logo), then only the settings
// that apply. Synthetic TEST ONLY dealers from src/dealerPortalHarness.tsx; every Supabase request is answered
// locally and nothing reaches a real dealer.

// ---------- Pure rules (no browser) ----------

const both: LogoFiles = { primary: true, secondary: true }
type LogoFiles = { primary: boolean; secondary: boolean }

test('placement is a view over the two saved location choices', () => {
  assert.equal(placementOf({ header: 'primary', hero: 'none' }), 'header')
  assert.equal(placementOf({ header: 'none', hero: 'secondary' }), 'hero')
  assert.equal(placementOf({ header: 'both', hero: 'primary' }), 'both')
  assert.equal(placementOf({ header: 'none', hero: 'none' }), 'none')
})

test('switching placement keeps each location\'s logo: Both -> Header -> Both restores the Hero choice', () => {
  const start: LogoLocationChoices = { header: 'primary', hero: 'secondary' }
  let remembered = rememberLocations({}, start)
  const headerOnly = locationsForPlacement('header', start, remembered, both)
  assert.deepEqual(headerOnly, { header: 'primary', hero: 'none' })
  remembered = rememberLocations(remembered, headerOnly)
  assert.deepEqual(locationsForPlacement('both', headerOnly, remembered, both), start)
  // None and back: both locations come back as they were.
  const none = locationsForPlacement('none', start, rememberLocations({}, start), both)
  assert.deepEqual(none, { header: 'none', hero: 'none' })
  assert.deepEqual(locationsForPlacement('both', none, rememberLocations({}, start), both), start)
  // Hero only: the header's logo is remembered too.
  assert.deepEqual(locationsForPlacement('hero', start, rememberLocations({}, start), both), { header: 'none', hero: 'secondary' })
})

test('a location switched on with nothing remembered shows Logo 1 (Logo 2 when only Logo 2 exists); a removed file is not restored', () => {
  assert.deepEqual(locationsForPlacement('both', { header: 'none', hero: 'none' }, {}, both), { header: 'primary', hero: 'primary' })
  assert.deepEqual(locationsForPlacement('hero', { header: 'none', hero: 'none' }, {}, { primary: false, secondary: true }), { header: 'none', hero: 'secondary' })
  assert.deepEqual(locationsForPlacement('both', { header: 'primary', hero: 'none' }, { hero: 'both' }, { primary: true, secondary: false }), { header: 'primary', hero: 'primary' })
})

test('Save publishes only active locations: a hidden location keeps its saved colors and widths', () => {
  const saved: LogoChoices = { header1: 'white', hero1: 'original', header2: null, hero2: 'black' }
  const draft: LogoChoices = { header1: 'black', hero1: 'white', header2: 'original', hero2: 'original' }
  assert.deepEqual(publishedLogoDraft(saved, draft, { header: 'primary', hero: 'none' }), { header1: 'black', hero1: 'original', header2: 'original', hero2: 'black' })
  assert.deepEqual(publishedLogoDraft(saved, draft, { header: 'none', hero: 'both' }), { header1: 'white', hero1: 'white', header2: null, hero2: 'original' })
  assert.deepEqual(publishedLogoDraft(saved, draft, { header: 'none', hero: 'none' }), saved)
  const savedW: LogoWidths = { header1: 200, hero1: 300, header2: null, hero2: 150 }
  const draftW: LogoWidths = { header1: 180, hero1: 260, header2: 90, hero2: 120 }
  assert.deepEqual(publishedLogoDraft(savedW, draftW, { header: 'secondary', hero: 'none' }), { header1: 180, hero1: 300, header2: 90, hero2: 150 })
})

test('after save and refresh: variations and widths of a hidden location persist; WHICH logo it showed does not', () => {
  // Saved split dealer: Header Logo 2 White 150 px, Hero Logo 1 Original 300 px.
  const before = {
    logo_header_choice: 'secondary', logo_hero_choice: 'primary', logo_placement: 'hero', logo_display: 'dual',
    logo_header_variant: 'original', logo_pages_variant: null, logo_secondary_header_variant: null, logo_secondary_pages_variant: 'white',
    logo_header_width: null, logo_hero_width: 300, logo_secondary_header_width: 150, logo_secondary_hero_width: null,
  }
  // Header only, saved: update_my_dealer_logo_layout writes only the keys it is sent.
  const changes = { logo_header_choice: 'secondary', logo_hero_choice: 'none', logo_placement: 'header' }
  const after = { ...before, ...changes }
  assert.deepEqual(savedLogoLocations(after), { header: 'secondary', hero: 'none' })
  assert.equal(savedLogoChoices(after).hero1, 'original', 'hero Logo 1 variation kept')
  assert.equal(savedLogoWidths(after).hero1, 300, 'hero Logo 1 width kept')
  // Reloaded, then Both: the Hero comes back as Logo 1 (the default), with its saved Original and 300 px.
  const restored = locationsForPlacement('both', savedLogoLocations(after), {}, both)
  assert.deepEqual(restored, { header: 'secondary', hero: 'primary' })
  // Had the Hero shown Logo 2 before, a reload would bring back Logo 1: the choice column only says "none".
  const heroWasLogo2 = { ...before, logo_hero_choice: 'none' }
  assert.equal(locationsForPlacement('both', savedLogoLocations(heroWasLogo2), {}, both).hero, 'primary')
})

test('Door Builder reads the same location rules (byte-identical logoLocations.ts) and shows each placement as saved', () => {
  // sha256 of Door-Builder-HGI-Assets visualizer @2e94b7e src/utils/logoLocations.ts (checked Dec 2, 2026).
  const doorBuilder = 'cbfc4c6ea4bf972e69aab8039b0ffe6dd673e8a1af2ffb1c148ab6ba33aae93f'
  assert.equal(createHash('sha256').update(readFileSync(new URL('../src/utils/logoLocations.ts', import.meta.url))).digest('hex'), doorBuilder)
  const surfaces = (l: LogoLocationChoices) => ({ homeHeader: surfaceLogoSlots(l, 'home-header'), homeHero: surfaceLogoSlots(l, 'home-hero'), pages: surfaceLogoSlots(l, 'page-header') })
  const cases: Array<[LogoPlacementChoice, LogoLocationChoices, ReturnType<typeof surfaces>]> = [
    ['header', { header: 'primary', hero: 'none' }, { homeHeader: ['primary'], homeHero: [], pages: ['primary'] }],
    ['hero', { header: 'none', hero: 'primary' }, { homeHeader: [], homeHero: ['primary'], pages: [] }],
    ['both', { header: 'secondary', hero: 'primary' }, { homeHeader: ['secondary'], homeHero: ['primary'], pages: ['secondary'] }],
    ['both', { header: 'primary', hero: 'primary' }, { homeHeader: [], homeHero: ['primary'], pages: ['primary'] }],
    ['none', { header: 'none', hero: 'none' }, { homeHeader: [], homeHero: [], pages: [] }],
  ]
  for (const [placement, locations, expected] of cases) {
    assert.equal(placementOf(locations), placement)
    assert.deepEqual(surfaces(locations), expected, placement)
  }
})

// ---------- In the Studio (browser) ----------

const port = 5267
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

async function open(query: string, { role = 'admin', width = 1440, sheet = true }: { role?: 'admin' | 'member'; width?: number; sheet?: boolean } = {}) {
  const context = await browser!.newContext({ viewport: { width, height: width < 768 ? 844 : 900 } })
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
  if (width < 1024 && sheet) await page.getByRole('button', { name: 'Edit Settings' }).click()
  if (sheet || width >= 1024) {
    await page.locator('#logo-original').waitFor()
    await page.waitForFunction(() => !document.body.textContent?.includes('Checking this file'))
  }
  return { page, context, writes }
}

const card = (page: playwright.Page, value: LogoPlacementChoice) => page.locator(`label.studio-placement__card[data-placement="${value}"]`)
const placed = (page: playwright.Page) => page.locator('input[name="studio-logo-placement"]:checked').inputValue()
const section = (page: playwright.Page, area: 'header' | 'hero') => page.locator(`#studio-location-${area}`)
const sections = (page: playwright.Page) => page.locator('.studio-location').evaluateAll((list) => list.map((el) => el.getAttribute('data-area')))
const pickLogo = (page: playwright.Page, area: 'header' | 'hero', value: 'primary' | 'secondary' | 'both') => section(page, area).locator('label.studio-segment-option', { has: page.locator(`input[value="${value}"]`) }).click()
const chosen = (page: playwright.Page, area: 'header' | 'hero') => section(page, area).locator(`input[name="studio-location-${area}"]:checked`).inputValue()
const colorSet = (page: playwright.Page, area: 'header' | 'hero', logo: 'Logo 1' | 'Logo 2') => section(page, area).locator('fieldset.studio-variants', { has: page.locator('legend', { hasText: `${logo} color` }) })
const color = async (page: playwright.Page, area: 'header' | 'hero', logo: 'Logo 1' | 'Logo 2') => {
  const picked = colorSet(page, area, logo).locator('input:checked')
  return (await picked.count()) ? picked.inputValue() : null
}
const save = (page: playwright.Page) => page.locator('.branding-studio__actions .button--primary')
const discard = (page: playwright.Page) => page.locator('.branding-studio__actions .button--outline', { hasText: 'Discard Changes' })
const layout = (writes: Write[]) => writes.find((write) => write.url.includes('update_my_dealer_logo_layout'))?.body?.p_changes as Record<string, unknown> | undefined
const rpcNames = (writes: Write[]) => writes.filter((write) => write.url.includes('/rpc/')).map((write) => write.url.split('/rpc/')[1])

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
const outlined = (page: playwright.Page) => page.evaluate(() => {
  const style = (selector: string) => getComputedStyle(document.querySelector(selector)!).outlineStyle
  return { header: style('.branding-studio__preview .db-appearance-preview > header'), hero: style('.branding-studio__preview .db-appearance-preview .home-hero') }
})

test('"Where should your logo appear?" is the first decision, with four cards and an obvious selected state', async () => {
  const { page, context } = await open('fixture=split')
  const heading = page.getByRole('heading', { name: 'Where should your logo appear?' })
  await heading.waitFor()
  for (const [value, title, text] of [
    ['header', 'Header', 'In the navigation bar at the top of the website.'],
    ['hero', 'Hero', 'Above the main headline on the homepage.'],
    ['both', 'Both', 'In the header and homepage hero.'],
    ['none', 'No Logo', 'Hide the logo from both locations.'],
  ] as const) {
    assert.match(await card(page, value).innerText(), new RegExp(`${title}[\\s\\S]*${text.replace('.', '\\.')}`))
    assert.equal(await card(page, value).locator('svg.studio-placement__art').count(), 1, `${value} has an illustration`)
  }
  // Saved split (Header Logo 2, Hero Logo 1) reads as Both.
  assert.equal(await placed(page), 'both')
  assert.match(await card(page, 'both').getAttribute('class') ?? '', /is-selected/)
  assert.match(await card(page, 'both').innerText(), /Selected/)
  assert.equal(await page.locator('.studio-placement__check').count(), 1)
  // The cards come before any variation, width or file control, and before the jump links of PR #49 (gone).
  const order = await page.evaluate(() => {
    const top = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top
    return { cards: top('#studio-logo-placement'), header: top('#studio-location-header'), firstVariant: top('fieldset.studio-variants'), files: top('#logo-original') }
  })
  assert.ok(order.cards < order.header && order.cards < order.firstVariant && order.cards < order.files, JSON.stringify(order))
  assert.equal(await page.getByRole('navigation', { name: 'Logo locations' }).count(), 0)
  // Both: two clearly labeled sections.
  assert.deepEqual(await sections(page), ['header', 'hero'])
  assert.equal(await page.getByRole('heading', { name: 'Header logo settings' }).count(), 1)
  assert.equal(await page.getByRole('heading', { name: 'Hero logo settings' }).count(), 1)
  await context.close()
})

test('Header only: only Header settings show; Save publishes Hero = None and nothing else for the Hero', async () => {
  const { page, context, writes } = await open('fixture=split')
  // An unsaved Hero width edit before switching the Hero off must not be published.
  await section(page, 'hero').locator('#studio-primary-hero-width-number').fill('220')
  await card(page, 'header').click()
  assert.equal(await placed(page), 'header')
  assert.deepEqual(await sections(page), ['header'])
  assert.equal(await chosen(page, 'header'), 'secondary')
  assert.equal(await color(page, 'header', 'Logo 2'), 'white')
  assert.equal(await section(page, 'header').locator('#studio-secondary-header-width-number').inputValue(), '150')
  assert.deepEqual(await preview(page), { header: ['logo2-white@150'], hero: [] })
  assert.deepEqual(await outlined(page), { header: 'dashed', hero: 'none' })
  await save(page).click()
  await page.getByText('Changes saved. Logo placement: Header.').waitFor()
  assert.deepEqual(rpcNames(writes), ['update_my_dealer_logo_layout'])
  const changes = layout(writes)!
  assert.equal(changes.logo_header_choice, 'secondary')
  assert.equal(changes.logo_hero_choice, 'none')
  for (const key of ['logo_hero_width', 'logo_secondary_hero_width', 'logo_header_variant', 'logo_secondary_header_variant']) assert.equal(key in changes, false, `${key} not published`)
  await context.close()
})

test('Hero only: only Hero settings show, with the note that other pages then show no logo', async () => {
  const { page, context, writes } = await open('fixture=split')
  await card(page, 'hero').click()
  assert.deepEqual(await sections(page), ['hero'])
  assert.equal(await chosen(page, 'hero'), 'primary')
  assert.equal(await color(page, 'hero', 'Logo 1'), 'original')
  await section(page, 'hero').getByText(/Other pages have no hero, so they show no logo/).waitFor()
  assert.deepEqual(await preview(page), { header: [], hero: ['logo1@300'] })
  assert.deepEqual(await outlined(page), { header: 'none', hero: 'dashed' })
  await save(page).click()
  await page.getByText('Changes saved. Logo placement: Hero.').waitFor()
  const changes = layout(writes)!
  assert.equal(changes.logo_header_choice, 'none')
  assert.equal(changes.logo_hero_choice, 'primary')
  for (const key of ['logo_header_width', 'logo_secondary_header_width', 'logo_pages_variant', 'logo_secondary_pages_variant']) assert.equal(key in changes, false, `${key} not published`)
  await context.close()
})

test('Both -> Header -> Both restores the earlier Hero logo, color and width; Hero -> Both restores the Header', async () => {
  const { page, context } = await open('fixture=split')
  await pickLogo(page, 'hero', 'secondary')
  await colorSet(page, 'hero', 'Logo 2').locator('label.studio-variant', { has: page.locator('input[value="original"]') }).click()
  await section(page, 'hero').locator('#studio-secondary-hero-width-number').fill('140')
  await card(page, 'header').click()
  assert.deepEqual(await sections(page), ['header'])
  await card(page, 'both').click()
  assert.equal(await chosen(page, 'hero'), 'secondary')
  assert.equal(await color(page, 'hero', 'Logo 2'), 'original')
  assert.equal(await section(page, 'hero').locator('#studio-secondary-hero-width-number').inputValue(), '140')
  await card(page, 'hero').click()
  await card(page, 'both').click()
  assert.equal(await chosen(page, 'header'), 'secondary')
  assert.equal(await color(page, 'header', 'Logo 2'), 'white')
  assert.equal(await section(page, 'header').locator('#studio-secondary-header-width-number').inputValue(), '150')
  await context.close()
})

test('No Logo hides the settings, says logos are hidden not deleted, keeps the files, and saves only the two choices', async () => {
  const { page, context, writes } = await open('fixture=split')
  await card(page, 'none').click()
  assert.equal(await page.locator('.studio-location').count(), 0)
  const note = page.locator('#studio-logo-hidden')
  assert.match(await note.innerText(), /hidden, not deleted/)
  assert.match(await note.innerText(), /logo files stay saved/)
  // Files are still there and still managed in the same place.
  await page.locator('#logo-original').getByText('Replace Logo').waitFor()
  await page.locator('#logo-secondary').getByText('Replace Logo').waitFor()
  assert.deepEqual(await preview(page), { header: [], hero: [] })
  assert.deepEqual(await outlined(page), { header: 'none', hero: 'none' })
  await save(page).click()
  await page.getByText('Changes saved. Logo placement: No Logo.').waitFor()
  assert.deepEqual(rpcNames(writes), ['update_my_dealer_logo_layout'], 'no file is removed')
  const changes = layout(writes)!
  assert.equal(changes.logo_header_choice, 'none')
  assert.equal(changes.logo_hero_choice, 'none')
  assert.equal(Object.keys(changes).some((key) => key.endsWith('_variant') || key.endsWith('_width')), false, JSON.stringify(changes))
  // Back on: each location shows its earlier logo again.
  await card(page, 'both').click()
  assert.equal(await chosen(page, 'header'), 'secondary')
  assert.equal(await chosen(page, 'hero'), 'primary')
  await context.close()
})

test('only logo files and variations that exist are offered; Logo 1 and Logo 2 each keep their own color', async () => {
  const single = await open('fixture=psw-like')
  // One file, no White or Black yet: no Logo 2/Both choice, and only Original is offered.
  assert.equal(await single.page.locator('.studio-location input[value="secondary"], .studio-location input[value="both"]').count(), 0)
  assert.deepEqual(await colorSet(single.page, 'hero', 'Logo 1').locator('input[type="radio"]').evaluateAll((list) => list.map((i) => (i as HTMLInputElement).value)), ['original'])
  await colorSet(single.page, 'hero', 'Logo 1').getByText('White and Black appear here after you generate them under Logo files.').waitFor()
  await single.context.close()

  const { page, context } = await open('fixture=dual')
  // Logo 1 has all three files; Logo 2 has Original and White only.
  await pickLogo(page, 'header', 'both')
  assert.deepEqual(await colorSet(page, 'header', 'Logo 1').locator('input[type="radio"]').evaluateAll((list) => list.map((i) => (i as HTMLInputElement).value)), ['original', 'white', 'black'])
  assert.deepEqual(await colorSet(page, 'header', 'Logo 2').locator('input[type="radio"]').evaluateAll((list) => list.map((i) => (i as HTMLInputElement).value)), ['original', 'white'])
  await colorSet(page, 'header', 'Logo 2').locator('label.studio-variant', { has: page.locator('input[value="original"]') }).click()
  assert.equal(await color(page, 'header', 'Logo 1'), 'white', 'Logo 2 never changes Logo 1')
  await context.close()
})

test('a hard-to-see variation shows a tip but is kept and can be saved; nothing switches automatically', async () => {
  const { page, context, writes } = await open('fixture=split')
  await pickLogo(page, 'hero', 'secondary')
  await colorSet(page, 'hero', 'Logo 2').locator('label.studio-variant', { has: page.locator('input[value="white"]') }).click()
  await colorSet(page, 'hero', 'Logo 2').getByText(/may be hard to see.*only a tip/).waitFor()
  assert.equal(await color(page, 'hero', 'Logo 2'), 'white')
  assert.equal(await save(page).isDisabled(), false)
  await save(page).click()
  await page.getByText(/Changes saved/).first().waitFor()
  assert.equal(layout(writes)!.logo_secondary_header_variant, 'white')
  await context.close()
})

test('Discard restores the saved placement and choices and says so; nothing is written', async () => {
  const { page, context, writes } = await open('fixture=split')
  await card(page, 'none').click()
  assert.equal(await page.locator('.branding-studio__status').innerText(), 'Unsaved changes')
  assert.match(await page.locator('.studio-placement__head').innerText(), /Unsaved/)
  await discard(page).click()
  await page.getByText('Draft discarded. Logo placement is back to Both.').waitFor()
  assert.equal(await placed(page), 'both')
  assert.equal(await chosen(page, 'header'), 'secondary')
  assert.equal(await chosen(page, 'hero'), 'primary')
  assert.equal(await save(page).isDisabled(), true)
  assert.deepEqual(writes, [])
  await context.close()
})

test('existing dealers with older settings open unchanged: legacy Hero spot reads as Both, legacy Header spot as Header', async () => {
  const hero = await open('fixture=psw-like')
  assert.equal(await placed(hero.page), 'both')
  assert.deepEqual(await preview(hero.page), { header: [], hero: ['logo1'] }, 'the homepage looks exactly as before')
  await hero.page.getByText(/a logo the hero already shows is not repeated in the header/).waitFor()
  assert.equal(await save(hero.page).isDisabled(), true)
  assert.deepEqual(hero.writes, [])
  await hero.context.close()

  const header = await open('fixture=legacy')
  assert.equal(await placed(header.page), 'header')
  assert.deepEqual(await sections(header.page), ['header'])
  assert.equal(await save(header.page).isDisabled(), true)
  assert.deepEqual(header.writes, [])
  await header.context.close()

  const empty = await open('fixture=empty')
  // No logo file yet: the cards that need one are disabled with a reason.
  assert.equal(await card(empty.page, 'hero').locator('input').isDisabled(), true)
  assert.match(await card(empty.page, 'hero').innerText(), /Upload a logo first/)
  assert.equal(await card(empty.page, 'none').locator('input').isDisabled(), false)
  await empty.context.close()
})

test('Dealer Members get Access Denied instead of the Studio; Dealer Admins keep full placement editing', async () => {
  // After PR #54: Members never reach the Website Branding Studio. The route shows Access Denied, the studio never
  // mounts, and nothing is written.
  const member = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const memberWrites: string[] = []
  await member.route(`${supabase}/**`, async (route) => {
    if (route.request().method() !== 'GET' && route.request().method() !== 'HEAD') memberWrites.push(route.request().url())
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const memberPage = await member.newPage()
  await memberPage.goto(`http://127.0.0.1:${port}/?role=member&fixture=split&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await memberPage.getByRole('heading', { name: 'This page is for Dealer Admins' }).waitFor()
  assert.equal(await memberPage.locator('.branding-studio, #studio-logo-placement, .studio-placement__card, #studio-location-header, #studio-location-hero, input[type="file"]').count(), 0)
  assert.deepEqual(memberWrites, [])
  await member.close()

  // Dealer Admins: every card, logo, color and width control is enabled, and a placement change saves.
  const { page, context, writes } = await open('fixture=split')
  for (const value of ['header', 'hero', 'both', 'none'] as const) assert.equal(await card(page, value).locator('input').isDisabled(), false, `${value} enabled`)
  assert.equal(await section(page, 'header').locator('input[value="primary"]').isDisabled(), false)
  assert.equal(await section(page, 'hero').locator('input[type="number"]').first().isDisabled(), false)
  assert.equal(await page.locator('#logo-original input[type="file"]').first().isDisabled(), false)
  await card(page, 'header').click()
  await save(page).click()
  await page.getByText('Changes saved. Logo placement: Header.').waitFor()
  assert.deepEqual(rpcNames(writes), ['update_my_dealer_logo_layout'])
  await context.close()
})

test('responsive: 1440, 1024, 768, 390 and 375 have no sideways scroll; on phones Edit Settings opens straight to the cards', async () => {
  for (const width of [1440, 1024, 768, 390, 375]) {
    const { page, context } = await open('fixture=split', { width, sheet: false })
    if (width < 1024) {
      // The settings are a sheet: its button is visible without scrolling past the preview.
      const edit = page.getByRole('button', { name: 'Edit Settings' })
      const box = await edit.boundingBox()
      assert.ok(box && box.y + box.height <= 844 && box.height >= 32, `${width}px Edit Settings in the first screen ${JSON.stringify(box)}`)
      await edit.click()
      await page.locator('#logo-original').waitFor()
    }
    const head = await page.getByRole('heading', { name: 'Where should your logo appear?' }).boundingBox()
    assert.ok(head && head.y < 400, `${width}px placement question near the top (${head?.y})`)
    const fits = await page.locator('.studio-placement__card').evaluateAll((cards) => cards.every((el) => {
      const box = el.getBoundingClientRect()
      const panel = el.closest('.branding-studio__editor')!.getBoundingClientRect()
      return box.width >= 120 && box.left >= panel.left - 1 && box.right <= panel.right + 1
    }))
    assert.equal(fits, true, `${width}px cards inside the panel and comfortably wide`)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `${width}px overflow ${overflow}`)
    if (width < 1024) {
      // The sheet's Close button stays reachable above the sticky heading after scrolling (fix kept from PR #49).
      await page.locator('#studio-location-hero').scrollIntoViewIfNeeded()
      const reachable = await page.evaluate(() => {
        const close = document.querySelector('.branding-studio__sheet-bar button')!.getBoundingClientRect()
        return Boolean(document.elementFromPoint(close.left + close.width / 2, close.top + close.height / 2)?.closest('.branding-studio__sheet-bar'))
      })
      assert.equal(reachable, true, `${width}px Close reachable`)
    }
    await context.close()
  }
})
