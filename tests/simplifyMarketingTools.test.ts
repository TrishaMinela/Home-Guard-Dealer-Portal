import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type BrowserContext, type Page } from 'playwright-core'

// Dealers > (dealer) > Marketing, simplified: one Door Builder Link section, then the Banner Library, then Embed Code.
// Runs against the synthetic Dealer Details harness. No real dealers, no network: Supabase, logos and the public
// Door Builder are answered locally.

const detail = readFileSync('src/pages/DealerDetailPage.tsx', 'utf8')
const adminTools = readFileSync('src/components/AdminDealerMarketingTools.tsx', 'utf8')
const tools = readFileSync('src/pages/MarketingToolsPage.tsx', 'utf8')
const library = readFileSync('src/components/marketing-banners/MarketingBannerLibrary.tsx', 'utf8')
const linkBar = readFileSync('src/components/DealerVisualizerLink.tsx', 'utf8')
const logoPng = readFileSync('public/appearance-preview/hgi-logo-white.png')

const harbor = { id: '6f2c1a40-8b1e-4d3a-9c77-1a2b3c4d5e6f', slug: 'harbor-pine' }
const summit = { id: '8b4e3c62-0d3a-4f5c-9e99-3c4d5e6f7081', slug: 'summit-glass' }
const cedar = { id: '9c5f4d73-1e4b-4a6d-8faa-4d5e6f708192', slug: 'cedar-ridge' }
const url = (slug: string) => `https://www.hgidoorbuilder.com/${slug}`

test('source: one shared link component and the existing slug and URL helpers; nothing hardcoded', () => {
  // The card above the tabs is skipped on Marketing only when Marketing Tools (which shows the link itself) is available.
  assert.match(detail, /sectionPath !== 'branding' && !\(sectionPath === 'marketing' && canManageDealerCredentials\) && <DealerVisualizerLink key=\{dealer\.id\} dealer=\{dealer\} \/>/)
  assert.match(detail, /<AdminDealerMarketingTools dealerId=\{dealer\.id\} linkDealer=\{dealer\}/)
  assert.match(adminTools, /<DealerVisualizerLink key=\{dealerId\} dealer=\{linkDealer\} title="Door Builder Link"/)
  assert.match(linkBar, /getDealerVisualizerUrl\(slug\)/)
  assert.match(tools, /getDealerVisualizerUrl\(dealer\.slug\)/)
  for (const source of [adminTools, tools, linkBar]) assert.doesNotMatch(source, /hgidoorbuilder\.com/)
  // Removed repeats.
  assert.doesNotMatch(tools, /Visualizer Link/)
  assert.doesNotMatch(adminTools, /dd-note|does not publish a new asset/)
  // The dealer-facing Marketing page keeps its own single link card and wording.
  assert.match(tools, /\{embedded \? null : \(/)
  assert.match(tools, /Copy Door Builder Link/)
  assert.match(tools, /\{embedded \? 'Copy Code' : 'Copy Embed Code'\}/)
  // Banner Library behavior is untouched: categories, placement admin link, approval badge, customize and downloads.
  assert.match(library, /bannersInCategory\(library\.templates, category\)/)
  assert.match(library, /adminHref \? <Link className="mbl-admin-link" to=\{adminHref\}>Edit template placements<\/Link>/)
  assert.match(library, /banner\.placementVerified \?/)
  assert.match(library, /library\?\.notice/)
  assert.match(adminTools, /bannerAdminHref=\{`\/admin\/marketing-banners\?dealer=\$\{encodeURIComponent\(dealerId\)\}`\}/)
})

const port = Number(process.env.SIMPLIFY_MARKETING_PORT ?? 6631)
const origin = `http://127.0.0.1:${port}`
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

test.before(async () => {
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

type Opened = { page: Page; context: BrowserContext; writes: string[]; errors: string[] }

async function open(options: { width?: number; height?: number; dealer?: string; section?: string; limited?: boolean } = {}): Promise<Opened> {
  const width = options.width ?? 1440
  const context = await browser!.newContext({ viewport: { width, height: options.height ?? (width < 768 ? 844 : 900) }, acceptDownloads: true, reducedMotion: 'reduce' })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
  const writes: string[] = []
  const errors: string[] = []
  await context.route('https://example.supabase.co/**', async (route) => {
    const method = route.request().method()
    if (method !== 'GET' && method !== 'HEAD') writes.push(`${method} ${route.request().url()}`)
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  // Synthetic dealer logos (https://example.com/*.png) and the public Door Builder are served locally.
  await context.route('https://example.com/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: logoPng }))
  await context.route('https://www.hgidoorbuilder.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Door Builder</title><h1>Door Builder</h1>' }))
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  const params = new URLSearchParams({ section: options.section ?? 'marketing' })
  if (options.dealer) params.set('dealer', options.dealer)
  if (options.limited) params.set('access', 'limited')
  await page.goto(`${origin}/?${params}#dealer-detail-preview`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { level: 1 }).first().waitFor()
  return { page, context, writes, errors }
}

const linkSection = (page: Page) => page.getByRole('region', { name: 'Door Builder Link' })

test('1. the Door Builder URL appears once, in one Door Builder Link section at the top of Marketing Tools', async () => {
  const { page, context, errors } = await open()
  const section = linkSection(page)
  await section.waitFor()
  await page.getByRole('heading', { name: 'Embed Code' }).waitFor()
  assert.equal(await page.getByText(url(harbor.slug), { exact: true }).count(), 1, 'the address is shown once')
  assert.equal(await section.getByText(url(harbor.slug), { exact: true }).count(), 1)
  for (const removed of ['Public Door Builder', 'Visualizer Link', 'Use this on your website', 'This is the same Door Builder address copied above.']) {
    assert.equal(await page.getByText(removed).count(), 0, removed)
  }
  assert.equal(await page.getByRole('button', { name: 'Copy Link', exact: true }).count(), 1)
  assert.equal(await page.getByRole('button', { name: /Copy Door Builder Link/ }).count(), 0)
  assert.equal(await page.getByRole('link', { name: /Open Live Website/ }).count(), 1)
  // Order: Door Builder Link, then Banner Library, then Embed Code.
  const tops = await Promise.all(['Door Builder Link', 'Banner Library', 'Embed Code'].map((name) => page.getByRole('heading', { name, exact: true }).evaluate((el) => el.getBoundingClientRect().top)))
  assert.ok(tops[0] < tops[1] && tops[1] < tops[2], `order ${tops.join(' < ')}`)
  assert.deepEqual(errors, [])
  await context.close()
})

test('2. Copy Link copies the dealer URL', async () => {
  const { page, context } = await open()
  await linkSection(page).getByRole('button', { name: 'Copy Link' }).click()
  await linkSection(page).getByText('Link copied.').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), url(harbor.slug))
  await context.close()
})

test('3. Open Live Website opens the correct dealer URL in a new tab', async () => {
  const { page, context } = await open()
  const openLink = linkSection(page).getByRole('link', { name: /Open Live Website/ })
  assert.equal(await openLink.getAttribute('href'), url(harbor.slug))
  assert.equal(await openLink.getAttribute('target'), '_blank')
  assert.match((await openLink.getAttribute('rel')) ?? '', /noopener/)
  const [popup] = await Promise.all([context.waitForEvent('page'), openLink.click()])
  await popup.waitForLoadState()
  assert.equal(popup.url(), url(harbor.slug))
  await context.close()
})

test('4 and 5. banner previews, Customize Banner, downloads, and the Landscape and Square options still work', async () => {
  const { page, context, writes } = await open()
  const library = page.getByRole('region', { name: 'Banner Library' })
  await library.locator('li.mbl-card canvas').first().waitFor()
  assert.equal(await library.locator('li.mbl-card').count(), 4)
  assert.equal(await library.getByText('This preview could not be rendered.').count(), 0)
  assert.equal(await library.getByRole('tab', { name: 'Landscape' }).getAttribute('aria-selected'), 'true')
  assert.ok(await library.getByText('Banner 1 ·').count() === 1)

  const [png] = await Promise.all([page.waitForEvent('download'), library.locator('li.mbl-card').first().getByRole('button', { name: 'Download PNG' }).click()])
  assert.match(png.suggestedFilename(), new RegExp(`${harbor.slug}.*\\.png$`))
  const [jpg] = await Promise.all([page.waitForEvent('download'), library.locator('li.mbl-card').first().getByRole('button', { name: 'Download JPG' }).click()])
  assert.match(jpg.suggestedFilename(), new RegExp(`${harbor.slug}.*\\.jpg$`))

  await library.getByRole('button', { name: /^Preview / }).first().click()
  await page.locator('dialog[open]').waitFor()
  await page.keyboard.press('Escape')

  await library.getByRole('tab', { name: 'Square' }).click()
  assert.equal(await library.getByRole('tab', { name: 'Square' }).getAttribute('aria-selected'), 'true')
  await library.getByText('Banner 5 ·').waitFor()
  assert.equal(await library.locator('li.mbl-card').count(), 4)
  await library.locator('li.mbl-card').first().getByRole('button', { name: 'Customize Banner' }).click()
  await page.waitForSelector('dialog[open] [data-testid=logo-frame]')
  assert.ok(await page.locator('dialog[open]').getByRole('button', { name: /Download PNG/ }).count() > 0)
  await page.keyboard.press('Escape')
  await library.getByRole('tab', { name: 'Landscape' }).click()
  await library.getByText('Banner 1 ·').waitFor()
  assert.deepEqual(writes, [], 'previewing, customizing and downloading write nothing')
  await context.close()
})

test('6. Embed Code shows the dealer embed and Copy Code copies it', async () => {
  const { page, context } = await open()
  const embed = page.getByRole('region', { name: 'Embed Code' })
  const expected = `<a href="${url(harbor.slug)}">\n  <img src="YOUR-BANNER-IMAGE-URL" alt="Design Your New Front Door">\n</a>`
  assert.equal(await embed.locator('pre code').innerText(), expected)
  await embed.getByRole('button', { name: 'Copy Code' }).click()
  await page.getByText('Embed code copied.').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected)
  await context.close()
})

test('7. template placement link and the approval notice are preserved', async () => {
  const { page, context } = await open()
  const library = page.getByRole('region', { name: 'Banner Library' })
  await library.locator('.mbl-notice').waitFor()
  assert.match(await library.locator('.mbl-notice').innerText(), /until a Home Guard admin approves them/)
  const placements = library.getByRole('link', { name: 'Edit template placements' })
  assert.equal(await placements.getAttribute('href'), `/admin/marketing-banners?dealer=${harbor.id}`)
  await placements.click()
  await page.getByRole('heading', { name: 'Marketing Banners', level: 1 }).waitFor()
  await context.close()
})

test('8. other dealers use their own slug; other tabs and limited access keep the Public Door Builder card', async () => {
  const other = await open({ dealer: summit.id })
  await linkSection(other.page).waitFor()
  assert.equal(await linkSection(other.page).getByRole('link', { name: /Open Live Website/ }).getAttribute('href'), url(summit.slug))
  assert.match(await other.page.getByRole('region', { name: 'Embed Code' }).locator('pre code').innerText(), new RegExp(`href="${url(summit.slug)}"`))
  assert.equal(await other.page.getByText(url(harbor.slug), { exact: true }).count(), 0)
  await other.context.close()

  // A disabled dealer: the link is off and Open Live Website is disabled, as before.
  const off = await open({ dealer: cedar.id })
  await linkSection(off.page).getByText('Link is off while this dealer is disabled.').waitFor()
  assert.equal(await linkSection(off.page).getByRole('button', { name: 'Open Live Website' }).isDisabled(), true)
  await off.context.close()

  for (const section of ['', 'company', 'leads', 'crm', 'visualizer', 'access']) {
    const tab = await open({ section })
    const card = tab.page.getByRole('region', { name: 'Public Door Builder' })
    await card.waitFor()
    assert.equal(await card.getByRole('link', { name: /Open Live Website/ }).getAttribute('href'), url(harbor.slug), section || 'overview')
    assert.equal(await tab.page.getByRole('region', { name: 'Door Builder Link' }).count(), 0)
    await tab.context.close()
  }

  // Without Marketing Tools access the tab shows the locked card, so the shared Public Door Builder card stays.
  const limited = await open({ limited: true })
  await limited.page.getByText('This section needs additional access.').waitFor()
  await limited.page.getByRole('region', { name: 'Public Door Builder' }).waitFor()
  await limited.context.close()
})

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`9. ${width}px: no sideways scroll, the page scrolls normally, and every action is reachable`, async () => {
    const { page, context } = await open({ width, height })
    await page.getByRole('heading', { name: 'Embed Code' }).waitFor()
    const overflow = await page.evaluate(() => {
      const main = document.querySelector('.portal-main')
      return Math.max(document.documentElement.scrollWidth, main?.scrollWidth ?? 0) - window.innerWidth
    })
    assert.ok(overflow <= 1, `horizontal overflow ${overflow}px`)
    for (const target of [
      linkSection(page).getByRole('link', { name: /Open Live Website/ }),
      linkSection(page).getByRole('button', { name: 'Copy Link' }),
      page.getByRole('region', { name: 'Banner Library' }).getByRole('button', { name: 'Download JPG' }).last(),
      page.getByRole('region', { name: 'Embed Code' }).getByRole('button', { name: 'Copy Code' }),
    ]) {
      await target.scrollIntoViewIfNeeded()
      const state = await target.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        // 1px tolerance: scrolling lands on whole pixels, so an element at a fractional offset can end 0.3px past the edge.
        return { inView: box.top >= -1 && box.bottom <= window.innerHeight + 1 && box.left >= 0 && box.right <= window.innerWidth, uncovered: Boolean(hit && (hit === el || el.contains(hit))), width: box.width }
      })
      assert.ok(state.inView && state.uncovered, `${await target.innerText()} reachable at ${width}px`)
    }
    // Banner action buttons sit inside their card (they used to be cut off at the card edge).
    const clipped = await page.locator('li.mbl-card').evaluateAll((cards) => cards.flatMap((card) => {
      const edge = card.getBoundingClientRect()
      return [...card.querySelectorAll('.mbl-card__actions .button')].filter((button) => button.getBoundingClientRect().right > edge.right + 0.5).map((button) => button.textContent)
    }))
    assert.deepEqual(clipped, [])
    await context.close()
  })
}
