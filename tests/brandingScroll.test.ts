import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type BrowserContext, type Page } from 'playwright-core'

// Regression: Dealers > (dealer) > Branding must scroll as a normal page, reach the last Logos/Colors control and Save Changes,
// and must not repeat the Public Door Builder card that the Studio's own "Open Live Website" button already covers.

const detail = readFileSync(new URL('../src/pages/DealerDetailPage.tsx', import.meta.url), 'utf8')
const studioSource = readFileSync(new URL('../src/pages/BrandingStudioPage.tsx', import.meta.url), 'utf8')
const detailCss = readFileSync(new URL('../src/styles/dealerDetail.css', import.meta.url), 'utf8')

test('source: the Public Door Builder card is skipped on the Branding tab (and on Marketing, which has its own Door Builder Link), and the Branding tab no longer locks the page height', () => {
  assert.match(detail, /sectionPath !== 'branding' && !\(sectionPath === 'marketing' && canManageDealerCredentials\) && <DealerVisualizerLink/)
  assert.equal((detail.match(/<DealerVisualizerLink/g) ?? []).length, 1, 'one shared card, not deleted or duplicated')
  assert.match(studioSource, /Open Live Website/)
  const branding = detailCss.slice(detailCss.indexOf('Branding tab:'), detailCss.indexOf('.dd-crumb {'))
  assert.doesNotMatch(branding, /overflow:\s*hidden/, 'no overflow: hidden clamp on the Dealer Details containers')
  assert.doesNotMatch(branding, /100vh|100dvh\s*;/, 'the Studio is not sized to one viewport')
})

const port = 5299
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

async function open(section: string, width: number, height: number): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser!.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
  await context.route('https://example.supabase.co/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/?section=${section}#dealer-detail-preview`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { level: 1 }).first().waitFor()
  return { page, context }
}

/** The element is fully inside the viewport and nothing (a sticky bar, the notification bell) sits on top of it. */
const reachable = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => {
  const box = el.getBoundingClientRect()
  const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  return { inView: box.top >= 0 && box.bottom <= window.innerHeight && box.height > 0, uncovered: !!top && (el === top || el.contains(top) || top.contains(el)), top: Math.round(box.top), bottom: Math.round(box.bottom) }
})

for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]] as const) {
  test(`Branding at ${width}x${height}: the whole page scrolls to the bottom and nothing is clipped`, async () => {
    const { page, context } = await open('branding', width, height)
    await page.locator('.branding-studio').waitFor()
    const before = await page.evaluate(() => {
      const main = document.querySelector<HTMLElement>('.portal-main')!
      const studio = document.querySelector<HTMLElement>('.branding-studio')!.getBoundingClientRect()
      return { overflow: getComputedStyle(main).overflowY, scrollable: main.scrollHeight > main.clientHeight + 1, studioHeight: studio.height }
    })
    assert.equal(before.overflow, 'auto')
    assert.ok(before.scrollable, 'the page content is taller than the screen, so the page itself must scroll')
    assert.ok(before.studioHeight >= 420, `the Studio is not squeezed into leftover space (${before.studioHeight}px)`)

    await page.mouse.move(width / 2, height / 2)
    await page.mouse.wheel(0, 6000)
    await page.waitForTimeout(250)
    const end = await page.locator('.portal-main').evaluate((main) => ({ top: main.scrollTop, max: main.scrollHeight - main.clientHeight }))
    assert.ok(end.top > 0 && Math.abs(end.top - end.max) <= 2, `mouse wheel reaches the bottom (${end.top}/${end.max})`)

    // Studio card ends inside the viewport once scrolled to the bottom: nothing cut off below it.
    const studioBottom = await page.locator('.branding-studio').evaluate((el) => el.getBoundingClientRect().bottom)
    assert.ok(studioBottom <= height, `the Studio's bottom edge is reachable (${studioBottom} <= ${height})`)

    // No hidden nested scrollbars: only the preview itself may scroll on its own (and the phone's settings sheet, which is closed here).
    const nested = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.dealer-detail-page *')]
      .filter((el) => el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY))
      .filter((el) => !el.closest('.db-preview-shell'))
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`))
    assert.deepEqual(nested, [], 'no nested scroll areas besides the preview')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'no sideways scrolling')

    // Save Changes is reachable at the bottom on tablet/desktop (pinned bar) and at the top on phones (settings sheet has its own Save).
    if (width >= 768) {
      const save = await reachable(page, '.branding-studio__actions .button--primary')
      assert.ok(save.inView && save.uncovered, `Save Changes stays visible and uncovered after scrolling (${save.top}-${save.bottom})`)
    } else {
      await page.locator('.portal-main').evaluate((main) => { main.scrollTop = 0 })
      const save = await reachable(page, '.branding-studio__actions .button--primary')
      assert.ok(save.inView && save.uncovered, 'Save Changes is visible at the top on a phone')
    }
    await context.close()
  })

  test(`Branding at ${width}x${height}: Colors tab is reachable and its last control is in view after scrolling`, async () => {
    const { page, context } = await open('branding', width, height)
    await page.getByRole('button', { name: 'Colors', exact: true }).click()
    // On a phone, choosing a tab may already open the settings sheet.
    if (width < 1024 && !(await page.locator('.branding-studio.is-editing').count())) await page.getByRole('button', { name: 'Edit Settings' }).click()
    await page.locator('#studio-text-color').waitFor()
    if (width >= 1024) {
      await page.mouse.move(width / 4, height / 2)
      await page.mouse.wheel(0, 6000)
      await page.waitForTimeout(250)
    } else {
      await page.locator('.branding-studio__editor').evaluate((sheet) => { sheet.scrollTop = sheet.scrollHeight })
    }
    for (const id of ['studio-footer-color', 'studio-button-color', 'studio-text-color', 'studio-accent-color', 'studio-accent-match']) {
      await page.locator(`#${id}`).scrollIntoViewIfNeeded()
      const r = await reachable(page, `#${id}`)
      assert.ok(r.inView && r.uncovered, `${id} is visible and not covered (${r.top}-${r.bottom} of ${height})`)
    }
    const save = await reachable(page, width < 1024 ? '.branding-studio__sheet-actions .button--primary, .branding-studio__sheet-bar .button--primary' : '.branding-studio__actions .button--primary')
    assert.ok(save.inView && save.uncovered, 'Save Changes is reachable while editing Colors')
    await context.close()
  })
}

test('Public Door Builder card: gone on Branding, still on the other tabs except Marketing; the Studio keeps Open Live Website and the header has no website link', async () => {
  const { page, context } = await open('branding', 1280, 900)
  await page.locator('.branding-studio').waitFor()
  assert.equal(await page.getByRole('region', { name: 'Public Door Builder' }).count(), 0)
  assert.equal(await page.getByText('Public Door Builder').count(), 0)
  assert.equal(await page.getByText('Customer-facing page. Opens in a new tab.').count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Copy Link' }).count(), 0)
  assert.equal(await page.getByRole('link', { name: /Open Live Website/ }).count(), 1, 'only the Studio\'s own Open Live Website link')
  assert.equal(await page.locator('.dd-website').count(), 0, 'no dealer website link under the dealer name (it stays in the summary and Company tab)')
  assert.equal(await page.getByRole('link', { name: 'Open Live Website' }).getAttribute('href'), 'https://www.hgidoorbuilder.com/harbor-pine')
  const studioTop = await page.locator('.branding-studio').evaluate((el) => el.getBoundingClientRect().top)
  await context.close()

  // Marketing shows the same link once, inside Marketing Tools, as "Door Builder Link" (see simplifyMarketingTools.test.ts).
  for (const section of ['', 'company', 'leads', 'crm', 'visualizer', 'access']) {
    const other = await open(section, 1280, 900)
    const card = other.page.getByRole('region', { name: 'Public Door Builder' })
    await card.waitFor()
    assert.equal(await card.getByRole('link', { name: /Open Live Website/ }).getAttribute('href'), 'https://www.hgidoorbuilder.com/harbor-pine', section || 'overview')
    assert.equal(await card.getByRole('button', { name: 'Copy Link' }).count(), 1)
    await other.context.close()
  }
  assert.ok(studioTop < 330, `the Studio sits higher now that the card is gone (${studioTop}px)`)
})
