import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import test from 'node:test'
import playwright, { type Browser, type Locator, type Page } from 'playwright-core'
import { PSW_SOURCE_BRANDS, embedSnippet } from '../src/features/visualizer-install/embedInstall.ts'

const port = Number(process.env.VISUALIZER_INSTALL_PORT ?? 6644)
const origin = `http://127.0.0.1:${port}`
const shots = process.env.VISUALIZER_INSTALL_SHOTS ?? ''
let server: ChildProcess | undefined
let browser: Browser | undefined

test.before(async () => {
  if (shots) mkdirSync(shots, { recursive: true })
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  const deadline = Date.now() + 30000
  for (;;) {
    try { if ((await fetch(`${origin}/`)).ok) break } catch { /* starting */ }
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

async function open(hash: string, query: string, width = 1440) {
  const context = await browser!.newContext({
    viewport: { width, height: width < 800 ? 900 : 1100 },
    reducedMotion: 'reduce',
  })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
  const blocked: string[] = []
  // Only external hosts. A catch-all route breaks Vite's dynamic harness import.
  await context.route(/https:\/\/example\.supabase\.co\/.*/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  await context.route(/hgidoorbuilder\.com|zapier\.com|hubspot\.com|leadperfection|api\.openai\.com/i, (route) => {
    blocked.push(route.request().url())
    return route.abort()
  })
  const page = await context.newPage()
  await page.goto(`${origin}/?${query}#${hash}`, { waitUntil: 'networkidle' })
  return { page, context, blocked }
}

function install(page: Page) {
  return page.locator('.viz-install')
}

/** Scroll the target below the sticky dealer tabs, then capture just that element. */
async function shot(locator: Locator, file: string) {
  await locator.evaluate((element) => {
    const scroller = element.closest('.portal-main') ?? document.scrollingElement
    const nav = document.querySelector('.dealer-detail-nav')
    const offset = nav ? nav.getBoundingClientRect().height + 16 : 16
    if (scroller && 'scrollTop' in scroller) {
      const top = element.getBoundingClientRect().top - (scroller instanceof Element ? scroller.getBoundingClientRect().top : 0) + scroller.scrollTop - offset
      scroller.scrollTop = Math.max(0, top)
    }
  })
  await locator.screenshot({ path: file })
}

test('super admin euro-tech visualizer tab: standalone link, embed snippet, both previews, pending domains', async () => {
  const { page, context, blocked } = await open('dealer-detail-preview', 'install=euro-tech&section=visualizer&domains=example')
  const card = install(page)
  await card.getByRole('heading', { name: 'Visualizer Installation' }).waitFor()
  const standalone = card.getByRole('region', { name: 'Standalone Link' })
  await standalone.getByText('https://www.hgidoorbuilder.com/euro-tech', { exact: true }).waitFor()
  assert.equal(await standalone.getByRole('link', { name: 'Open Visualizer' }).getAttribute('href'), 'https://www.hgidoorbuilder.com/euro-tech')
  assert.equal(await standalone.getByRole('link', { name: 'Open Visualizer' }).getAttribute('target'), '_blank')
  await standalone.getByRole('button', { name: 'Copy Link' }).click()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://www.hgidoorbuilder.com/euro-tech')

  const embed = card.getByRole('region', { name: 'Embed on Website' })
  assert.equal((await embed.locator('pre code').first().innerText()).trim(), embedSnippet('euro-tech', null))
  await embed.getByRole('button', { name: 'Copy Embed Code' }).click()
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).trim(), embedSnippet('euro-tech', null))
  assert.equal(await card.locator('iframe').count(), 0, 'preview does not load the Door Builder')
  assert.equal(await embed.locator('[data-viewport="desktop"]').count(), 1)
  assert.equal(await embed.locator('[data-viewport="mobile"]').count(), 1)
  assert.match(await embed.locator('[data-viewport="mobile"]').innerText(), /https:\/\/www\.hgidoorbuilder\.com\/embed\/euro-tech/)
  for (const guide of ['WordPress', 'Elementor', 'WPBakery', 'GoHighLevel']) {
    assert.match(await embed.innerText(), new RegExp(guide))
  }
  assert.match(await card.innerText(), /Embed not released/)
  assert.doesNotMatch(await card.locator('[data-availability]').innerText(), /pull request|ready to copy|ready to install|\bActive\b/i)
  assert.equal(await card.getByLabel('Source brand').count(), 0)

  const domains = card.getByRole('region', { name: 'Approved website domains' })
  assert.match(await domains.innerText(), /does not update Vercel/)
  assert.match(await domains.innerText(), /Recorded in Portal — not enforced/)
  assert.match(await domains.innerText(), /Do not paste it over that setting/)
  assert.match(await domains.innerText(), /Keep every dealer key/)
  assert.doesNotMatch(await domains.innerText(), /\bActive\b/)
  assert.doesNotMatch(await domains.locator('pre').innerText(), /\{"euro-tech"/)
  await domains.getByLabel('Website origin').fill('https://*.euro.example')
  await domains.getByRole('button', { name: 'Add domain' }).click()
  await domains.getByRole('alert').waitFor()
  assert.match(await domains.getByRole('alert').innerText(), /Wildcards are not allowed/)
  await domains.getByLabel('Website origin').fill('https://doors.euro.example')
  await domains.getByRole('button', { name: 'Add domain' }).click()
  await domains.getByText('https://doors.euro.example', { exact: true }).waitFor()
  assert.equal(await domains.locator('.viz-install__status').count(), 2)
  assert.match(await domains.locator('pre').innerText(), /https:\/\/eurotech\.example/)
  assert.match(await domains.locator('pre').innerText(), /https:\/\/doors\.euro\.example/)
  await domains.getByRole('button', { name: 'Copy merge steps' }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  assert.match(copied, /Do not paste it over that setting/)
  assert.match(copied, /Keep every dealer key/)
  assert.throws(() => JSON.parse(copied))
  assert.deepEqual(blocked, [])

  if (shots) {
    await shot(standalone, `${shots}/visualizer-standalone-link.png`)
    await shot(embed, `${shots}/visualizer-embed-desktop-mobile.png`)
    await shot(domains, `${shots}/visualizer-domain-management.png`)
  }
  await context.close()
})

test('availability states are Embed not released, Domain approval required, and Embed can be installed', async () => {
  for (const [state, title] of [
    ['not_deployed', 'Embed not released'],
    ['domain_approval_required', 'Domain approval required'],
    ['available', 'Embed can be installed'],
    ['not_verified', 'Availability not verified'],
  ] as const) {
    const opened = await open('dealer-detail-preview', `install=euro-tech&section=visualizer&availability=${state}`)
    const card = install(opened.page)
    await card.getByRole('heading', { name: 'Visualizer Installation' }).waitFor()
    assert.equal(await card.locator('[data-availability]').getAttribute('data-availability'), state)
    assert.match(await card.innerText(), new RegExp(title))
    assert.doesNotMatch(await card.innerText(), /pull request|\bActive\b/)
    await opened.context.close()
  }
})

test('psw source dropdown writes each approved source and no other dealer receives one', async () => {
  const { page, context } = await open('dealer-detail-preview', 'install=psw&section=visualizer')
  const card = install(page)
  await card.getByRole('heading', { name: 'Visualizer Installation' }).waitFor()
  const select = card.getByLabel('Source brand')
  const values = await select.locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))
  assert.deepEqual(values, PSW_SOURCE_BRANDS.map((brand) => brand.id))
  for (const brand of PSW_SOURCE_BRANDS) {
    await select.selectOption(brand.id)
    assert.match(await card.locator('pre code').first().innerText(), new RegExp(`src="https://www\\.hgidoorbuilder\\.com/embed/psw\\?source=${brand.id}"`))
  }
  assert.equal(await card.getByRole('link', { name: 'Open Visualizer' }).getAttribute('href'), 'https://www.hgidoorbuilder.com/psw')
  if (shots) {
    await select.evaluate((element) => { (element as HTMLSelectElement).size = 6 })
    await shot(card.locator('.viz-install__source'), `${shots}/visualizer-psw-sources.png`)
  }
  await context.close()

  const other = await open('dealer-portal-harness', 'role=admin&fixture=other-dealer&path=/company')
  const otherCard = install(other.page)
  await otherCard.getByRole('heading', { name: 'Visualizer Installation' }).waitFor()
  assert.equal(await otherCard.getByLabel('Source brand').count(), 0)
  assert.match(await otherCard.locator('pre code').first().innerText(), /src="https:\/\/www\.hgidoorbuilder\.com\/embed\/other-dealer-test"/)
  assert.doesNotMatch(await otherCard.innerText(), /source=/)
  assert.equal(await otherCard.getByRole('button', { name: 'Add domain' }).count(), 0)
  await other.context.close()
})

test('dealer admin can copy their own euro-tech code, members cannot open it, and non-super-admins cannot manage domains', async () => {
  const admin = await open('dealer-portal-harness', 'role=admin&fixture=euro-install&path=/company')
  const card = install(admin.page)
  await card.getByRole('heading', { name: 'Visualizer Installation' }).waitFor()
  assert.match(await card.locator('pre code').first().innerText(), /embed\/euro-tech"/)
  assert.match(await card.innerText(), /A Super Admin records/)
  assert.equal(await card.getByLabel('Website origin').count(), 0)
  await admin.context.close()

  const member = await open('dealer-portal-harness', 'role=member&fixture=euro-install&path=/company')
  await member.page.getByRole('heading', { name: 'This page is for Dealer Admins' }).waitFor()
  assert.equal(await member.page.getByText('Visualizer Installation').count(), 0)
  await member.context.close()

  const limited = await open('dealer-detail-preview', 'access=limited&install=euro-tech&section=visualizer')
  const locked = install(limited.page)
  await locked.getByRole('heading', { name: 'Visualizer Installation' }).waitFor()
  assert.match(await locked.locator('pre code').first().innerText(), /embed\/euro-tech"/)
  assert.equal(await locked.getByRole('button', { name: 'Add domain' }).count(), 0)
  assert.match(await locked.innerText(), /A Super Admin records/)
  await limited.context.close()
})

test('full installation section screenshots', async () => {
  if (!shots) return
  async function capture(hash: string, query: string, width: number, file: string) {
    const opened = await open(hash, query, width)
    await opened.page.addStyleTag({ content: '.dealer-detail-nav, .dd-section-bar, .mobile-header, .dealer-settings-nav { position: static !important; }' })
    const card = install(opened.page)
    await card.getByRole('heading', { name: 'Visualizer Installation' }).waitFor()
    // Lift the section out of the scrolling shell so the capture includes every block, not a clipped viewport.
    await card.evaluate((element) => {
      document.body.replaceChildren(element)
      document.body.style.margin = '0'
      document.body.style.background = '#f4f7f7'
      element.style.maxWidth = '100%'
    })
    await card.screenshot({ path: `${shots}/${file}` })
    await opened.context.close()
  }
  await capture('dealer-detail-preview', 'install=psw&section=visualizer&domains=example', 1440, 'visualizer-installation-desktop.png')
  await capture('dealer-detail-preview', 'install=psw&section=visualizer&domains=example', 390, 'visualizer-installation-mobile.png')
  await capture('dealer-portal-harness', 'role=admin&fixture=psw-install&path=/company', 1440, 'visualizer-installation-dealer-admin-desktop.png')
  await capture('dealer-portal-harness', 'role=admin&fixture=psw-install&path=/company', 390, 'visualizer-installation-dealer-admin-mobile.png')
})

test('mobile width stacks the embed previews and still shows the euro-tech snippet', async () => {
  const { page, context } = await open('dealer-detail-preview', 'install=euro-tech&section=visualizer', 390)
  const card = install(page)
  await card.getByRole('heading', { name: 'Visualizer Installation' }).waitFor()
  const desktop = card.locator('[data-viewport="desktop"]')
  const mobile = card.locator('[data-viewport="mobile"]')
  const desktopBox = await desktop.boundingBox()
  const mobileBox = await mobile.boundingBox()
  assert.ok(desktopBox && mobileBox)
  assert.ok(mobileBox.y >= desktopBox.y + desktopBox.height - 1, 'mobile preview sits under the desktop preview')
  assert.match(await card.locator('pre code').first().innerText(), /embed\/euro-tech"/)
  await context.close()
})
