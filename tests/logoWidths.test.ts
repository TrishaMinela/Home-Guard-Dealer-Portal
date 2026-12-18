import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright from 'playwright-core'
import {
  logoWidthSaveFields,
  logoWidthsChanged,
  savedLogoWidths,
  slotWidthsChanged,
  widthColumns,
} from '../src/features/branding-studio/logoChoices.ts'
import { savedLogoWidthFields } from '../src/utils/dealerSavedLogos.ts'
import { automaticLogoWidth, logoWidthAttributes, logoWidthRange, normalizeLogoWidth } from '../src/utils/logoWidth.ts'

// Logo width controls in the Website Branding Studio (Logos tab), with synthetic TEST ONLY dealers from
// src/dealerPortalHarness.tsx. Every Supabase request is answered locally; nothing reaches a real dealer.

test('widths map one-to-one onto the four width columns, header and hero apart', () => {
  const saved = savedLogoWidths({ logo_header_width: 200, logo_hero_width: 300, logo_secondary_header_width: null, logo_secondary_hero_width: 150 })
  assert.deepEqual(saved, { header1: 200, hero1: 300, header2: null, hero2: 150 })
  assert.deepEqual(widthColumns(saved), { logo_header_width: 200, logo_hero_width: 300, logo_secondary_header_width: null, logo_secondary_hero_width: 150 })
  assert.deepEqual(savedLogoWidths({}), { header1: null, hero1: null, header2: null, hero2: null })
  assert.deepEqual(savedLogoWidths({ logo_header_width: 9000, logo_hero_width: 3 }), { header1: null, hero1: null, header2: null, hero2: null })
})

test('only real width changes count, and Logo 2 widths only while two logos show', () => {
  const saved = { header1: null, hero1: 300, header2: null, hero2: null }
  assert.equal(logoWidthsChanged(saved, null, false), false)
  assert.equal(logoWidthsChanged(saved, { ...saved }, false), false)
  assert.equal(logoWidthsChanged(saved, { ...saved, hero1: 280 }, false), true)
  assert.equal(logoWidthsChanged(saved, { ...saved, header2: 120 }, false), false)
  assert.equal(logoWidthsChanged(saved, { ...saved, header2: 120 }, true), true)
  assert.equal(slotWidthsChanged('primary', saved, { ...saved, header1: 90 }), true)
  assert.equal(slotWidthsChanged('secondary', saved, { ...saved, header1: 90 }), false)
  // A single-logo save keeps Logo 2's saved widths exactly.
  assert.deepEqual(logoWidthSaveFields({ ...saved, hero2: 200 }, { ...saved, hero1: 250, hero2: 99 }, false), {
    logo_header_width: null, logo_hero_width: 250, logo_secondary_header_width: null, logo_secondary_hero_width: 200,
  })
})

test('widths load from their own query and stay off until the columns exist', () => {
  assert.deepEqual(savedLogoWidthFields({ data: null, error: { message: 'column dealers.logo_header_width does not exist' } }), {
    logo_header_width: null, logo_hero_width: null, logo_secondary_header_width: null, logo_secondary_hero_width: null, logo_header_choice: null, logo_hero_choice: null, logo_widths_supported: false,
  })
  assert.deepEqual(savedLogoWidthFields({ data: { logo_header_width: 180, logo_hero_width: '320', logo_secondary_header_width: null, logo_secondary_hero_width: 2000 }, error: null }), {
    logo_header_width: 180, logo_hero_width: 320, logo_secondary_header_width: null, logo_secondary_hero_width: null, logo_header_choice: null, logo_hero_choice: null, logo_widths_supported: true,
  })
  assert.deepEqual(savedLogoWidthFields({ data: { logo_header_choice: 'secondary', logo_hero_choice: 'bogus' }, error: null }), {
    logo_header_width: null, logo_hero_width: null, logo_secondary_header_width: null, logo_secondary_hero_width: null, logo_header_choice: 'secondary', logo_hero_choice: null, logo_widths_supported: true,
  })
})

test('unset widths add nothing to the logo, so the current size stays exactly as it is', () => {
  assert.deepEqual(logoWidthAttributes('hero', null), {})
  assert.deepEqual(logoWidthAttributes('header', undefined), {})
  assert.deepEqual(logoWidthAttributes('header', 180), { 'data-logo-area': 'header', 'data-logo-width': '180', style: { '--logo-w': '180px' } })
  assert.equal(normalizeLogoWidth(16), 16)
  assert.equal(normalizeLogoWidth(720), 720)
  assert.equal(normalizeLogoWidth(721), null)
  // Slider reaches the database maximum, and stops at the file's own pixel width.
  assert.deepEqual(logoWidthRange('hero', false, { width: 1500, height: 470 }), { min: 60, max: 720 })
  assert.deepEqual(logoWidthRange('header', false, { width: 800, height: 800 }), { min: 40, max: 720 })
  assert.deepEqual(logoWidthRange('footer', false, { width: 200, height: 80 }), { min: 40, max: 200 })
  assert.equal(automaticLogoWidth('hero', false, { width: 1500, height: 470 }), 527)
  assert.equal(automaticLogoWidth('header', false, { width: 120, height: 40 }), 120)
})

const port = 5264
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

async function open(query: string, { role = 'admin', width = 1440, failLayout = false }: { role?: 'admin' | 'member'; width?: number; failLayout?: boolean } = {}) {
  const context = await browser!.newContext({ viewport: { width, height: 900 } })
  await context.addInitScript(() => window.localStorage.setItem('hgi:branding-studio-guide:v1:harness-dealer_admin', 'collapsed'))
  const writes: Write[] = []
  await context.route(`${supabase}/**`, async (route) => {
    const request = route.request()
    if (request.method() !== 'GET' && request.method() !== 'HEAD') writes.push({ url: request.url(), body: request.postDataJSON() as Record<string, unknown> | null })
    if (failLayout && request.url().includes('/rpc/update_my_dealer_logo_layout')) {
      await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: '22023', message: 'Logo width must be a whole number between 16 and 720 pixels.', details: null, hint: null }) })
      return
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('dialog', (dialog) => void dialog.accept())
  await page.goto(`http://127.0.0.1:${port}/?role=${role}&${query}&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  if (width < 1024) await page.getByRole('button', { name: 'Edit Settings' }).click()
  await page.locator('#logo-original').waitFor()
  await page.waitForFunction(() => !document.body.textContent?.includes('Checking this file'))
  return { page, context, writes }
}

async function heroLogo(page: playwright.Page) {
  return page.locator('.branding-studio__preview .dealer-hero-logo img').evaluate((element) => {
    const image = element as HTMLImageElement
    return { width: image.offsetWidth, height: image.offsetHeight, attr: image.getAttribute('data-logo-width'), ratio: image.naturalWidth / image.naturalHeight }
  })
}

async function choosePlacement(page: playwright.Page, value: 'header' | 'hero' | 'both' | 'none') {
  await page.locator(`label.studio-placement__card[data-placement="${value}"]`).click()
}

const heroNumber = '#studio-primary-hero-width-number'
const headerNumber = '#studio-primary-header-width-number'
const save = (page: playwright.Page) => page.locator('.branding-studio__actions .button--primary')
const discard = (page: playwright.Page) => page.locator('.branding-studio__actions .button--outline', { hasText: 'Discard Changes' })

test('a PSW-like large hero logo can be made smaller without a new file, and the draft preview follows at once', async () => {
  const { page, context, writes } = await open('fixture=psw-like')
  const before = await heroLogo(page)
  assert.equal(before.attr, null)
  assert.equal(before.width, 527)
  assert.match(await page.locator('#studio-primary-hero-width-range').locator('xpath=../..').locator('.studio-width__value').textContent() ?? '', /Automatic \(527 px\)/)
  assert.equal(await page.locator(heroNumber).inputValue(), '')
  assert.equal(await save(page).isDisabled(), true)

  await page.locator(heroNumber).fill('300')
  const after = await heroLogo(page)
  assert.equal(after.attr, '300')
  assert.equal(after.width, 300)
  assert.ok(Math.abs(after.width / after.height - after.ratio) < 0.04, 'shape is kept')
  assert.equal(await page.locator(headerNumber).count(), 0, 'only the selected spot shows a width control')
  assert.match(await page.getByTestId('logo-dimensions').textContent() ?? '', /300/)
  assert.equal(await save(page).isDisabled(), false)

  // The slider shows and sets the same value.
  assert.equal(await page.locator('#studio-primary-hero-width-range').inputValue(), '300')
  await page.locator('#studio-primary-hero-width-range').fill('240')
  assert.equal(await page.locator(heroNumber).inputValue(), '240')
  assert.equal((await heroLogo(page)).width, 240)

  // Out-of-range typing settles on 720, the database maximum, and the preview shows that width.
  await page.locator(heroNumber).fill('9999')
  await page.locator(heroNumber).blur()
  assert.equal(await page.locator(heroNumber).inputValue(), '720')
  assert.equal((await heroLogo(page)).width, 720)
  assert.ok(Math.abs((await heroLogo(page)).width / (await heroLogo(page)).height - (await heroLogo(page)).ratio) < 0.04, 'shape is kept at 720')

  await page.locator(heroNumber).fill('300')
  await save(page).click()
  await page.getByText('Changes saved.').waitFor()
  const rpcs = writes.filter((write) => write.url.includes('/rpc/'))
  assert.deepEqual(rpcs.map((write) => write.url.split('/rpc/')[1]), ['update_my_dealer_logo_layout'])
  assert.deepEqual(rpcs[0].body, { p_dealer_id: '99999999-0000-4000-8000-000000000057', p_changes: { logo_header_width: null, logo_hero_width: 300, logo_secondary_header_width: null, logo_secondary_hero_width: null } })
  assert.equal((await heroLogo(page)).width, 300)
  assert.equal(await save(page).isDisabled(), true)
  await context.close()
})

test('header and hero widths are independent, and switching the spot keeps both', async () => {
  const { page, context, writes } = await open('fixture=psw-like-saved')
  assert.equal(await page.locator(heroNumber).inputValue(), '300')
  assert.equal(await page.locator(headerNumber).count(), 0, 'only the selected spot shows a width control')
  await choosePlacement(page, 'header')
  assert.equal(await page.locator(heroNumber).count(), 0)
  assert.equal(await page.locator(headerNumber).inputValue(), '200')
  await page.locator(headerNumber).fill('150')
  const header = await page.locator('.branding-studio__preview .db-appearance-preview > header img').evaluate((element) => (element as HTMLImageElement).offsetWidth)
  assert.equal(header, 150)
  await choosePlacement(page, 'hero')
  assert.equal(await page.locator(heroNumber).inputValue(), '300', 'the hero width is kept while the header is selected')
  assert.equal((await heroLogo(page)).width, 300)
  await choosePlacement(page, 'header')
  assert.equal(await page.locator(headerNumber).inputValue(), '150', 'the header width draft is kept too')
  assert.equal(writes.length, 0)
  await save(page).click()
  await page.getByText('Changes saved.').waitFor()
  const rpcs = writes.filter((write) => write.url.includes('/rpc/'))
  assert.deepEqual(rpcs.map((write) => write.url.split('/rpc/')[1]), ['update_my_dealer_logo_layout'])
  const changes = rpcs[0].body?.p_changes as Record<string, unknown>
  assert.equal(changes.logo_header_width, 150)
  assert.equal(changes.logo_hero_width, 300, 'the unselected spot keeps its saved width')
  await context.close()
})

test('Discard restores the saved widths, and Use automatic size goes back to the current size', async () => {
  const { page, context, writes } = await open('fixture=psw-like-saved')
  await page.locator(heroNumber).fill('200')
  assert.equal((await heroLogo(page)).width, 200)
  await discard(page).click()
  assert.equal(await page.locator(heroNumber).inputValue(), '300')
  assert.equal((await heroLogo(page)).width, 300)
  assert.equal(await save(page).isDisabled(), true)
  await page.getByRole('button', { name: 'Use automatic size' }).click()
  assert.equal(await page.locator(heroNumber).inputValue(), '')
  assert.equal((await heroLogo(page)).attr, null)
  assert.equal((await heroLogo(page)).width, 527)
  await save(page).click()
  await page.getByText('Changes saved.').waitFor()
  const rpc = writes.find((write) => write.url.includes('update_my_dealer_logo_layout'))
  const changes = rpc?.body?.p_changes as Record<string, unknown> | undefined
  assert.equal(changes?.logo_hero_width, null)
  await context.close()
})

test('the mobile preview shrinks a saved width the same way the live site does', async () => {
  const { page, context } = await open('fixture=psw-like-saved')
  await page.getByRole('group', { name: 'Preview width' }).getByRole('button', { name: 'Mobile' }).click()
  await page.waitForTimeout(200)
  const mobile = await heroLogo(page)
  assert.equal(mobile.width, 193)
  assert.ok(Math.abs(mobile.width / mobile.height - mobile.ratio) < 0.05)
  await context.close()
})

test('before the database update the width controls stay off and nothing else changes', async () => {
  const { page, context, writes } = await open('fixture=psw-like&widths=off')
  assert.equal(await page.locator('.studio-width, #studio-primary-hero-width-number, #studio-primary-hero-width-range').count(), 0, 'no size control until the width columns exist')
  assert.equal((await heroLogo(page)).width, 527)
  // Other choices still save; no width is written.
  await page.locator('fieldset.studio-variants').first().locator('label.studio-variant', { has: page.locator('input[value="original"]') }).click()
  await save(page).click()
  await page.getByText('Changes saved.').waitFor()
  assert.equal(writes.some((write) => write.url.includes('update_my_dealer_logo_widths') || write.url.includes('update_my_dealer_logo_layout')), false)
  assert.ok(writes.some((write) => write.url.includes('update_my_dealer_logo_variants')), 'the existing variation function still saves')
  await context.close()
})

test('a low-contrast choice and a width save together; nothing blocks Save', async () => {
  const { page, context, writes } = await open('fixture=dual')
  await choosePlacement(page, 'header')
  const header = page.locator('fieldset.studio-variants').first()
  await header.locator('label.studio-variant', { has: page.locator('input[value="black"]') }).click()
  await page.locator(headerNumber).fill('180')
  await header.getByText('may be hard to see').waitFor()
  assert.equal(await header.locator('input[value="black"]').isChecked(), true, 'the width never changes the chosen color')
  assert.equal(await save(page).isDisabled(), false)
  await save(page).click()
  await page.getByText('Changes saved.').waitFor()
  const names = writes.filter((write) => write.url.includes('/rpc/')).map((write) => write.url.split('/rpc/')[1])
  assert.deepEqual(names, ['update_my_dealer_logo_layout'], 'the color and the width are one write')
  const changes = writes.find((write) => write.url.includes('/rpc/update_my_dealer_logo_layout'))?.body?.p_changes as Record<string, unknown>
  assert.equal(changes.logo_header_width, 180)
  assert.equal(changes.logo_pages_variant, 'black')
  await context.close()
})

test('if the logo save fails, no logo setting is saved and the draft stays for another try', async () => {
  const { page, context, writes } = await open('fixture=dual', { failLayout: true })
  await choosePlacement(page, 'header')
  const header = page.locator('fieldset.studio-variants').first()
  await header.locator('label.studio-variant', { has: page.locator('input[value="black"]') }).click()
  await page.locator(headerNumber).fill('180')
  await save(page).click()
  await page.getByText(/Logo settings failed/).first().waitFor()
  const rpcs = writes.filter((write) => write.url.includes('/rpc/'))
  assert.deepEqual(rpcs.map((write) => write.url.split('/rpc/')[1]), ['update_my_dealer_logo_layout'], 'one write was tried; no other logo function ran before or after it')
  const changes = rpcs[0].body?.p_changes as Record<string, unknown>
  assert.equal(changes.logo_pages_variant, 'black')
  assert.equal(changes.logo_header_width, 180)
  assert.equal(changes.logo_header_choice, 'both')
  assert.equal(changes.logo_hero_choice, 'none', 'Header is saved as header choice plus an empty hero')
  assert.equal(await save(page).isDisabled(), false, 'the unsaved changes are kept so Save can be tried again')
  assert.equal(await page.locator(headerNumber).inputValue(), '180')
  assert.equal(await header.locator('input[value="black"]').isChecked(), true)
  await context.close()
})

test('Logo 2 has its own widths while two logos show', async () => {
  const { page, context, writes } = await open('fixture=dual')
  await page.locator('#studio-secondary-hero-width-number').fill('150')
  assert.equal(await page.locator(heroNumber).inputValue(), '')
  const pair = await page.locator('.branding-studio__preview .dealer-hero-logo img').evaluateAll((images) => images.map((image) => image.getAttribute('data-logo-width')))
  assert.deepEqual(pair, [null, '150'])
  await save(page).click()
  await page.getByText('Changes saved.').waitFor()
  const rpc = writes.find((write) => write.url.includes('update_my_dealer_logo_layout'))
  assert.deepEqual(rpc?.body, { p_dealer_id: '99999999-0000-4000-8000-000000000057', p_changes: { logo_header_width: null, logo_hero_width: null, logo_secondary_header_width: null, logo_secondary_hero_width: 150 } })
  await context.close()
})

test('members are shown Access Denied instead of the width controls', async () => {
  // Dealer Members no longer reach the Website Branding Studio: the route shows Access Denied and the studio never mounts.
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const writes: string[] = []
  await context.route(`${supabase}/**`, async (route) => {
    if (route.request().method() !== 'GET' && route.request().method() !== 'HEAD') writes.push(route.request().url())
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  await page.goto(`http://127.0.0.1:${port}/?role=member&fixture=psw-like-saved&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'This page is for Dealer Admins' }).waitFor()
  assert.equal(await page.locator('.branding-studio, #studio-location-header, #studio-location-hero, input[type="number"], input[type="file"]').count(), 0)
  assert.equal(writes.length, 0)
  await context.close()
})

test('the width controls fit without sideways scrolling on phones and tablets', async () => {
  for (const width of [375, 390, 768, 1024]) {
    const { page, context } = await open('fixture=psw-like-saved', { width })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `${width}px overflow ${overflow}`)
    const fits = await page.locator('.studio-width').evaluateAll((controls) => controls.every((control) => {
      const box = control.getBoundingClientRect()
      const panel = control.closest('.branding-studio__editor')!.getBoundingClientRect()
      return box.left >= panel.left - 1 && box.right <= panel.right + 1
    }))
    assert.equal(fits, true, `${width}px width controls inside the panel`)
    await context.close()
  }
})
