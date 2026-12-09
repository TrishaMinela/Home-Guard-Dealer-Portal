// Marketing Tools > Customize Banner: drag, resize, reset and export of the dealer's logo.
// Synthetic TEST ONLY dealer. Every Supabase request is answered locally, and the test fails if any request tries to
// write anything. Nothing is saved to the database: positions live in this browser tab's session storage only.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import playwright, { type Browser, type BrowserContext, type CDPSession, type Download, type Page } from 'playwright-core'
import sharp from 'sharp'
import {
  MIN_LOGO_WIDTH_PERCENT,
  clampLogoLayout,
  defaultLogoLayout,
  layoutFromRect,
  logoLayoutRect,
  maxLogoWidthPercent,
  moveLogoLayout,
  nudgeLogoLayout,
  readStoredLayouts,
  resizeLogoLayoutAround,
  resizeLogoLayoutFromCorner,
  storedLayoutsKey,
  writeStoredLayouts,
  type BannerLogoLayout,
  type LayoutSize,
} from '../src/features/marketing-banners/logoLayout.ts'
import { MARKETING_BANNERS } from '../src/features/marketing-banners/catalog.ts'

/**
 * The artwork's button (CTA). By default it follows the dealer's Accent Color (Match Accent Color is on), so the
 * logo-placement checks below leave the button and its 3-pixel surroundings out. Button colors have their own tests
 * in marketingBannerCustomization.test.ts.
 */
function inCta(slot: number, x: number, y: number) {
  const cta = MARKETING_BANNERS.find((item) => item.slot === slot)?.cta
  return Boolean(cta && x >= cta.x - 3 && x <= cta.x + cta.width + 3 && y >= cta.y - 3 && y <= cta.y + cta.height + 3)
}

const port = 5278
const origin = `http://127.0.0.1:${port}`
const supabase = 'https://example.supabase.co'
const dealerId = '99999999-0000-4000-8000-000000000057'
const shots = process.env.BANNER_LOGO_SHOTS ?? ''
let server: ChildProcess | undefined
let browser: Browser | undefined

async function startServer() {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabase, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let log = ''
  server.stdout?.on('data', (chunk) => { log += chunk })
  server.stderr?.on('data', (chunk) => { log += chunk })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${origin}/`)).ok) return
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(log || 'Portal dev server did not start')
}

test.before(async () => {
  if (shots) mkdirSync(shots, { recursive: true })
  await startServer()
  browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

function close(actual: number, expected: number, epsilon: number, message = '') {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} ${actual} is not within ${epsilon} of ${expected}`)
}

// ---------- Layout math (no browser) ----------

const landscape: LayoutSize = { templateWidth: 851, templateHeight: 315, aspect: 4 }
const square: LayoutSize = { templateWidth: 1080, templateHeight: 1080, aspect: 1 }
const tall: LayoutSize = { templateWidth: 1080, templateHeight: 1080, aspect: 0.44 }

test('layouts are stored as percentages of the template and the height always follows the logo aspect ratio', () => {
  for (const size of [landscape, square, tall]) {
    for (const scale of [1, 0.4, 2.5]) {
      const rect = logoLayoutRect({ centerX: 40, centerY: 55, width: 20 }, size, scale)
      close(rect.width / rect.height, size.aspect, 1e-9, 'aspect')
      close(rect.x + rect.width / 2, 0.4 * size.templateWidth * scale, 1e-3)
      close(rect.y + rect.height / 2, 0.55 * size.templateHeight * scale, 1e-3)
    }
  }
  const native = logoLayoutRect({ centerX: 30, centerY: 60, width: 25 }, landscape, 1)
  const preview = logoLayoutRect({ centerX: 30, centerY: 60, width: 25 }, landscape, 0.37)
  close(preview.x, native.x * 0.37, 1e-9)
  close(preview.width, native.width * 0.37, 1e-9)
})

test('the logo is clamped inside the banner and never gets wider than fits', () => {
  for (const size of [landscape, square, tall]) {
    const far = moveLogoLayout({ centerX: 50, centerY: 50, width: 20 }, 99999, -99999, size)
    const rect = logoLayoutRect(far, size)
    assert.ok(rect.x >= -0.01 && rect.y >= -0.01)
    assert.ok(rect.x + rect.width <= size.templateWidth + 0.01)
    assert.ok(rect.y + rect.height <= size.templateHeight + 0.01)
    const huge = clampLogoLayout({ centerX: 0, centerY: 100, width: 500 }, size)
    assert.ok(huge.width <= maxLogoWidthPercent(size) + 1e-9)
    const huge2 = logoLayoutRect(huge, size)
    assert.ok(huge2.x >= -0.01 && huge2.y >= -0.01 && huge2.x + huge2.width <= size.templateWidth + 0.01 && huge2.y + huge2.height <= size.templateHeight + 0.01)
    assert.equal(clampLogoLayout({ centerX: 50, centerY: 50, width: 0 }, size).width, MIN_LOGO_WIDTH_PERCENT)
  }
  const keys = nudgeLogoLayout({ centerX: 1, centerY: 1, width: 10 }, -50, -50, landscape)
  assert.ok(keys.centerX >= 5 - 1e-9)
})

test('corner resize keeps the opposite corner fixed and the aspect ratio', () => {
  const origin: BannerLogoLayout = { centerX: 40, centerY: 50, width: 20 }
  const start = logoLayoutRect(origin, landscape)
  const corners = {
    se: { anchor: [start.x, start.y], dx: 30, dy: 7.5 },
    nw: { anchor: [start.x + start.width, start.y + start.height], dx: -30, dy: -7.5 },
    ne: { anchor: [start.x, start.y + start.height], dx: 30, dy: -7.5 },
    sw: { anchor: [start.x + start.width, start.y], dx: -30, dy: 7.5 },
  } as const
  for (const [corner, { anchor, dx, dy }] of Object.entries(corners)) {
    const next = logoLayoutRect(resizeLogoLayoutFromCorner(origin, corner as 'se', dx, dy, landscape), landscape)
    assert.ok(next.width > start.width, `${corner} grows`)
    close(next.width / next.height, landscape.aspect, 0.02, `${corner} aspect`)
    const fixedX = corner === 'se' || corner === 'ne' ? next.x : next.x + next.width
    const fixedY = corner === 'se' || corner === 'sw' ? next.y : next.y + next.height
    close(fixedX, anchor[0] ?? 0, 0.05, `${corner} anchor x`)
    close(fixedY, anchor[1] ?? 0, 0.05, `${corner} anchor y`)
    const shrink = logoLayoutRect(resizeLogoLayoutFromCorner(origin, corner as 'se', -dx, -dy, landscape), landscape)
    assert.ok(shrink.width < start.width, `${corner} shrinks`)
  }
  // Dragging far past the banner edge stops at the edge instead of clipping or distorting.
  const pushed = logoLayoutRect(resizeLogoLayoutFromCorner(origin, 'se', 5000, 5000, landscape), landscape)
  assert.ok(pushed.x + pushed.width <= landscape.templateWidth + 0.01 && pushed.y + pushed.height <= landscape.templateHeight + 0.01)
  close(pushed.width / pushed.height, landscape.aspect, 0.02)
  const tiny = resizeLogoLayoutFromCorner(origin, 'se', -5000, -5000, landscape)
  assert.equal(tiny.width, MIN_LOGO_WIDTH_PERCENT)
})

test('the default layout is the template\'s suggested position and a changed logo shape keeps center and width', () => {
  for (const banner of MARKETING_BANNERS) {
    const layout = defaultLogoLayout(banner.placement, banner.width, banner.height, 1600, 400)
    const rect = logoLayoutRect(layout, { templateWidth: banner.width, templateHeight: banner.height, aspect: 4 })
    const box = { x: (banner.placement.x / 100) * banner.width, y: (banner.placement.y / 100) * banner.height, w: (banner.placement.width / 100) * banner.width, h: (banner.placement.height / 100) * banner.height }
    assert.ok(rect.x >= box.x - 0.5 && rect.y >= box.y - 0.5 && rect.x + rect.width <= box.x + box.w + 0.5 && rect.y + rect.height <= box.y + box.h + 0.5, `slot ${banner.slot} default inside the suggested box`)
  }
  const wide = resizeLogoLayoutAround({ centerX: 30, centerY: 40, width: 20 }, 20, landscape)
  const swapped = logoLayoutRect(wide, { ...landscape, aspect: 1 })
  close(swapped.x + swapped.width / 2, 0.3 * landscape.templateWidth, 1e-6)
  close(swapped.width, 0.2 * landscape.templateWidth, 1e-6)
  const rect = { x: 100, y: 50, width: 200, height: 50 }
  const roundTrip = logoLayoutRect(layoutFromRect(rect, landscape), landscape)
  close(roundTrip.x, rect.x, 0.01)
  close(roundTrip.width, rect.width, 0.01)
})

test('stored layouts are read defensively and written to session storage only', () => {
  const memory = new Map<string, string>()
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value) },
    removeItem: (key: string) => { memory.delete(key) },
  }
  writeStoredLayouts(storage, 'dealer-1', { 2: { centerX: 10, centerY: 20, width: 15 } })
  assert.deepEqual(readStoredLayouts(storage, 'dealer-1'), { 2: { centerX: 10, centerY: 20, width: 15 } })
  assert.deepEqual(readStoredLayouts(storage, 'dealer-2'), {})
  memory.set(storedLayoutsKey('dealer-3'), JSON.stringify({ 1: { centerX: 500, centerY: 1, width: 5 }, x: { centerX: 1, centerY: 1, width: 5 }, 3: { centerX: 'a' } }))
  assert.deepEqual(readStoredLayouts(storage, 'dealer-3'), {})
  memory.set(storedLayoutsKey('dealer-4'), '{not json')
  assert.deepEqual(readStoredLayouts(storage, 'dealer-4'), {})
  assert.deepEqual(readStoredLayouts(null, 'dealer-4'), {})
  writeStoredLayouts(storage, 'dealer-1', {})
  assert.equal(memory.size, 2)
  const throwing = { setItem: () => { throw new Error('full') }, removeItem: () => { throw new Error('blocked') } }
  writeStoredLayouts(throwing, 'dealer-1', { 1: { centerX: 1, centerY: 1, width: 5 } })
})

// ---------- Source guarantees ----------

test('the outline is a page element, downloads share the preview drawing code, and nothing reaches the database', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const editor = read('../src/components/marketing-banners/BannerLogoEditor.tsx')
  const render = read('../src/features/marketing-banners/renderBanner.ts')
  const layout = read('../src/features/marketing-banners/logoLayout.ts')
  const library = read('../src/components/marketing-banners/MarketingBannerLibrary.tsx')
  const css = read('../src/features/marketing-banners/marketing-banners.css')
  assert.doesNotMatch(editor, /getContext|strokeRect|fillRect/, 'the editor never draws an outline into the canvas')
  assert.match(editor, /drawMarketingBanner\(/)
  assert.match(render, /export function drawMarketingBanner/)
  assert.match(render, /return drawMarketingBanner\(/)
  assert.match(render, /canvas\.width = template\.naturalWidth/)
  assert.doesNotMatch(editor + layout, /supabase|fetch\(|\.from\(|\.update\(|\.insert\(|\.upsert\(|localStorage/)
  assert.match(library, /logoLayout: layouts\[banner\.slot\] \?\? null/)
  assert.match(library, /sessionStorage/)
  assert.match(css, /\.mbl-logo-frame \{[^}]*cursor: move; touch-action: none/)
  assert.match(css, /\.mbl-logo-stage__art canvas \{ display: block; width: 100%; height: auto; \}/)
  assert.match(editor, /Drag your logo to reposition it\. Use the handles to resize\./)
  assert.match(editor, /Reset Position/)
})

// ---------- Browser ----------

type Opened = { page: Page; context: BrowserContext; writes: string[]; errors: string[] }

async function open(width: number, options: { touch?: boolean; role?: 'admin' | 'member'; fixture?: string; height?: number } = {}): Promise<Opened> {
  const context = await browser!.newContext({
    viewport: { width, height: options.height ?? (width < 768 ? 780 : 900) },
    acceptDownloads: true,
    ...(options.touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}),
  })
  const writes: string[] = []
  const errors: string[] = []
  await context.route(`${supabase}/**`, async (route) => {
    const method = route.request().method()
    if (method !== 'GET' && method !== 'HEAD') writes.push(`${method} ${route.request().url()}`)
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  const fixture = options.fixture ? `&fixture=${options.fixture}` : ''
  await page.goto(`${origin}/?role=${options.role ?? 'admin'}&path=${encodeURIComponent('/marketing')}${fixture}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  return { page, context, writes, errors }
}

async function openCustomize(page: Page, slot: number) {
  if (slot > 4) await page.getByRole('tab', { name: 'Square' }).click()
  await page.locator('li.mbl-card', { hasText: `Banner ${slot} ·` }).getByRole('button', { name: 'Customize Banner' }).click()
  await page.waitForSelector('dialog[open] [data-testid=logo-frame]')
  await settle(page)
}

async function settle(page: Page) {
  await page.waitForFunction(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('dialog[open] .mbl-logo-stage canvas')
    return Boolean(canvas && canvas.width > 300 && document.querySelector('dialog[open] [data-testid=logo-frame]'))
  })
  await page.waitForTimeout(80)
}

type Box = { x: number; y: number; width: number; height: number }

async function geometry(page: Page) {
  const frame = page.locator('dialog[open] [data-testid=logo-frame]')
  await frame.scrollIntoViewIfNeeded()
  const f = (await frame.boundingBox()) as Box
  const c = (await page.locator('dialog[open] .mbl-logo-stage canvas').boundingBox()) as Box
  return {
    frame: f,
    canvas: c,
    // Fractions of the banner, independent of the on-screen size.
    centerX: ((f.x + f.width / 2 - c.x) / c.width) * 100,
    centerY: ((f.y + f.height / 2 - c.y) / c.height) * 100,
    width: (f.width / c.width) * 100,
    aspect: f.width / f.height,
  }
}

async function dragBy(page: Page, dx: number, dy: number, from: 'center' | 'se' | 'nw' | 'ne' | 'sw' = 'center') {
  const { frame } = await geometry(page)
  const point = from === 'center'
    ? { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
    : { x: frame.x + (from.includes('e') ? frame.width : 0), y: frame.y + (from.includes('s') ? frame.height : 0) }
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + dx / 2, point.y + dy / 2, { steps: 4 })
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(60)
}

async function storedLayouts(page: Page): Promise<Record<string, BannerLogoLayout>> {
  return page.evaluate((key) => JSON.parse(window.sessionStorage.getItem(key) ?? '{}'), storedLayoutsKey(dealerId))
}

async function overflowX(page: Page) {
  return page.evaluate(() => Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, (() => {
    const dialog = document.querySelector<HTMLElement>('dialog[open]')
    return dialog ? dialog.scrollWidth - dialog.clientWidth : 0
  })()))
}

const decode = async (input: Buffer | string) => sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

async function download(page: Page, name: 'Download PNG' | 'Download JPG'): Promise<Download> {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('dialog[open]').getByRole('button', { name }).click(),
  ])
  return file
}

type VerifyInput = { slot: number; layout: BannerLogoLayout; aspect: number; format: 'png' | 'jpeg'; file: Download; page: Page }

/** The export must be the template at native size, with the logo at exactly the stored rectangle and nothing else added. */
async function verifyExport({ slot, layout, aspect, format, file, page }: VerifyInput) {
  const banner = MARKETING_BANNERS.find((item) => item.slot === slot)!
  const template = await decode(readFileSync(new URL(`../public/marketing-banner-fixtures/banner-0${slot}-${banner.category}.png`, import.meta.url)))
  const exported = await decode(await readFileSync((await file.path())!))
  assert.equal(exported.info.width, banner.width, 'native width')
  assert.equal(exported.info.height, banner.height, 'native height')
  assert.equal(template.info.width, banner.width)
  const size: LayoutSize = { templateWidth: banner.width, templateHeight: banner.height, aspect }
  const rect = logoLayoutRect(layout, size)
  const margin = format === 'png' ? 1.5 : 10
  let outsideDiff = 0
  let outsideCount = 0
  let inside = { minX: Infinity, minY: Infinity, maxX: -1, maxY: -1, count: 0 }
  for (let y = 0; y < banner.height; y += 1) {
    for (let x = 0; x < banner.width; x += 1) {
      const index = (y * banner.width + x) * 4
      const diff = Math.abs((exported.data[index] ?? 0) - (template.data[index] ?? 0)) + Math.abs((exported.data[index + 1] ?? 0) - (template.data[index + 1] ?? 0)) + Math.abs((exported.data[index + 2] ?? 0) - (template.data[index + 2] ?? 0))
      const within = x >= rect.x - margin && x <= rect.x + rect.width + margin && y >= rect.y - margin && y <= rect.y + rect.height + margin
      if (!within && inCta(slot, x, y)) continue
      if (!within) {
        outsideDiff += diff
        outsideCount += 1
        if (format === 'png') assert.equal(diff, 0, `PNG pixel outside the logo changed at ${x},${y}`)
      } else if (diff > 40 && format === 'png') {
        inside = { minX: Math.min(inside.minX, x), minY: Math.min(inside.minY, y), maxX: Math.max(inside.maxX, x), maxY: Math.max(inside.maxY, y), count: inside.count + 1 }
      }
    }
  }
  if (format === 'jpeg') assert.ok(outsideDiff / outsideCount / 3 < 4, `JPG background drifted: ${outsideDiff / outsideCount / 3}`)
  if (format === 'png') {
    assert.ok(inside.count > 50, 'the logo is visible in the PNG')
    assert.ok(inside.minX >= rect.x - 1.5 && inside.minY >= rect.y - 1.5 && inside.maxX <= rect.x + rect.width + 1.5 && inside.maxY <= rect.y + rect.height + 1.5, `logo pixels stay inside the stored rectangle ${JSON.stringify(rect)} got ${JSON.stringify(inside)}`)
    const preview = await page.evaluate(() => document.querySelector<HTMLCanvasElement>('dialog[open] .mbl-logo-stage canvas')!.toDataURL('image/png'))
    const previewPixels = await decode(Buffer.from(preview.split(',')[1] ?? '', 'base64'))
    assert.equal(previewPixels.info.width, exported.info.width)
    assert.ok(previewPixels.data.equals(exported.data), 'the PNG download is pixel-identical to the preview canvas')
    return { rect, inside, template }
  }
  return { rect, inside, template }
}

const ASPECT = { wide: 4, square: 1, tall: 400 / 900 }

test('dragging moves the logo with a move cursor, keeps it inside the banner, and shows the instruction and outline', async () => {
  const { page, context, writes, errors } = await open(1440)
  try {
    await openCustomize(page, 1)
    await page.locator('dialog[open]').getByText('Drag your logo to reposition it. Use the handles to resize.', { exact: true }).waitFor()
    assert.equal(await page.locator('dialog[open] [data-testid=logo-frame]').evaluate((element) => getComputedStyle(element).cursor), 'move')
    assert.equal(await page.locator('dialog[open] [data-testid=logo-frame]').evaluate((element) => getComputedStyle(element).touchAction), 'none')
    assert.notEqual(await page.locator('dialog[open] [data-testid=logo-frame]').evaluate((element) => getComputedStyle(element).outlineStyle), 'none')
    const before = await geometry(page)
    await dragBy(page, 150, 40)
    const after = await geometry(page)
    close(after.frame.x - before.frame.x, 150, 2)
    close(after.frame.y - before.frame.y, 40, 2)
    close(after.width, before.width, 0.2, 'drag keeps the size')
    assert.equal(Object.keys(await storedLayouts(page)).join(), '1')
    await dragBy(page, 9000, 9000)
    const far = await geometry(page)
    assert.ok(far.frame.x + far.frame.width <= far.canvas.x + far.canvas.width + 0.6 && far.frame.y + far.frame.height <= far.canvas.y + far.canvas.height + 0.6, 'stays inside bottom-right')
    await dragBy(page, -9000, -9000)
    const origin = await geometry(page)
    assert.ok(origin.frame.x >= origin.canvas.x - 0.6 && origin.frame.y >= origin.canvas.y - 0.6, 'stays inside top-left')
    assert.deepEqual(writes, [], 'no write requests')
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
})

test('corner handles resize without distortion, the slider resizes, and Reset Position restores the suggested position', async () => {
  const { page, context } = await open(1440)
  try {
    await openCustomize(page, 1)
    const reset = page.locator('dialog[open]').getByRole('button', { name: 'Reset Position' })
    assert.equal(await reset.isDisabled(), true, 'nothing to reset yet')
    const start = await geometry(page)
    await dragBy(page, 40, 15, 'se')
    const bigger = await geometry(page)
    assert.ok(bigger.width > start.width + 2, 'the corner handle enlarges the logo')
    close(bigger.aspect, start.aspect, 0.02, 'aspect after resize')
    close(bigger.frame.x, start.frame.x, 1.5, 'top-left stays put')
    await dragBy(page, -30, -30, 'nw')
    const nw = await geometry(page)
    close(nw.aspect, start.aspect, 0.02)
    close(nw.frame.x + nw.frame.width, bigger.frame.x + bigger.frame.width, 1.5, 'bottom-right stays put')
    const slider = page.locator('dialog[open] .mbl-logo-size input')
    await slider.fill('10')
    const small = await geometry(page)
    close(small.width, 10, 0.3)
    close(small.aspect, start.aspect, 0.03)
    assert.equal((await storedLayouts(page))[1]?.width, 10)
    await reset.click()
    const restored = await geometry(page)
    close(restored.frame.x, start.frame.x, 0.5)
    close(restored.frame.y, start.frame.y, 0.5)
    close(restored.frame.width, start.frame.width, 0.5)
    assert.deepEqual(await storedLayouts(page), {})
    assert.equal(await reset.isDisabled(), true)
  } finally {
    await context.close()
  }
})

test('arrow keys move the logo, plus and minus resize it, and focus is visible', async () => {
  const { page, context } = await open(1024)
  try {
    await openCustomize(page, 3)
    const frame = page.locator('dialog[open] [data-testid=logo-frame]')
    await frame.focus()
    const start = await geometry(page)
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Shift+ArrowUp')
    const moved = await geometry(page)
    close(moved.centerX - start.centerX, -1, 0.1)
    close(moved.centerY - start.centerY, -2, 0.1)
    await page.keyboard.press('+')
    const grown = await geometry(page)
    assert.ok(grown.width > moved.width)
    await page.keyboard.press('-')
    await page.keyboard.press('-')
    const shrunk = await geometry(page)
    assert.ok(shrunk.width < grown.width)
    for (let index = 0; index < 120; index += 1) await page.keyboard.press('Shift+ArrowRight')
    const edge = await geometry(page)
    assert.ok(edge.frame.x + edge.frame.width <= edge.canvas.x + edge.canvas.width + 0.6, 'keyboard moves stop at the edge')
    assert.notEqual(await frame.evaluate((element) => getComputedStyle(element).outlineStyle), 'none')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'logo-frame')
    assert.match(await page.locator('dialog[open] .sr-only[role=status]').innerText(), /% from the left/)
  } finally {
    await context.close()
  }
})

test('switching the logo version keeps the position and size, never switches by itself, and survives a different shape', async () => {
  const { page, context } = await open(1440, { fixture: 'banner-shapes' })
  try {
    await openCustomize(page, 5)
    const options = page.locator('dialog[open] .mbl-logo-option input')
    assert.equal(await options.count(), 3, 'primary, custom light and custom black')
    const checked = async () => page.locator('dialog[open] .mbl-logo-option input:checked').evaluate((element) => (element as HTMLInputElement).value)
    const initial = await checked()
    assert.equal(initial, 'light-custom', 'the existing automatic choice is unchanged')
    await dragBy(page, 60, 90)
    await dragBy(page, 20, 20, 'se')
    const placed = await geometry(page)
    for (const value of ['primary', 'black-custom', 'light-custom', 'primary']) {
      await page.locator(`dialog[open] .mbl-logo-option:has(input[value=${value}])`).click()
      await page.waitForTimeout(150)
      await settle(page)
      assert.equal(await checked(), value, 'only the dealer changes the version')
      const now = await geometry(page)
      close(now.centerX, placed.centerX, 0.4, `${value} center x`)
      close(now.centerY, placed.centerY, 0.6, `${value} center y`)
      close(now.width, placed.width, 0.4, `${value} width`)
    }
    const stored = (await storedLayouts(page))[5]!
    close(stored.width, placed.width, 0.4)
    // Resizing the browser window must not change where the logo is on the banner.
    await page.setViewportSize({ width: 900, height: 700 })
    await page.waitForTimeout(250)
    const resized = await geometry(page)
    close(resized.centerX, placed.centerX, 0.4, 'after window resize x')
    close(resized.width, placed.width, 0.4, 'after window resize width')
    await page.setViewportSize({ width: 1440, height: 900 })
  } finally {
    await context.close()
  }
})

test('a logo shape that cannot fit at the chosen size is held inside the banner, and the dealer\'s size returns with the original shape', async () => {
  const { page, context } = await open(1440, { fixture: 'banner-shapes' })
  try {
    await openCustomize(page, 1)
    await page.locator('dialog[open] .mbl-logo-option:has(input[value=primary])').click()
    await settle(page)
    await page.locator('dialog[open] .mbl-logo-size input').fill('24')
    const placed = await geometry(page)
    await page.locator('dialog[open] .mbl-logo-option:has(input[value=black-custom])').click()
    await page.waitForTimeout(200)
    await settle(page)
    const tallLogo = await geometry(page)
    assert.ok(tallLogo.frame.y >= tallLogo.canvas.y - 0.6 && tallLogo.frame.y + tallLogo.frame.height <= tallLogo.canvas.y + tallLogo.canvas.height + 0.6, 'a tall logo is never clipped by a short banner')
    assert.ok(tallLogo.width < placed.width, 'it is shown smaller only because it would not fit')
    await page.locator('dialog[open] .mbl-logo-option:has(input[value=primary])').click()
    await page.waitForTimeout(200)
    await settle(page)
    const back = await geometry(page)
    close(back.width, placed.width, 0.3)
    close(back.centerX, placed.centerX, 0.3)
  } finally {
    await context.close()
  }
})

test('a logo still at the suggested position is pinned before the version changes, so a different-shaped logo does not jump', async () => {
  const { page, context } = await open(1440, { fixture: 'banner-shapes' })
  try {
    await openCustomize(page, 2)
    const start = await geometry(page)
    await page.locator('dialog[open] .mbl-logo-option:has(input[value=black-custom])').click()
    await page.waitForTimeout(250)
    await settle(page)
    const next = await geometry(page)
    close(next.centerX, start.centerX, 0.4)
    close(next.width, start.width, 0.4)
    assert.deepEqual(Object.keys(await storedLayouts(page)), ['2'])
  } finally {
    await context.close()
  }
})

for (const slot of [1, 2, 3, 4, 5, 6, 7, 8]) {
  test(`banner ${slot}: PNG and JPG downloads match the preview at native resolution after moving and resizing`, async () => {
    const { page, context, writes } = await open(slot % 2 ? 1440 : 1024, { fixture: 'banner-shapes' })
    try {
      await openCustomize(page, slot)
      // Square, then wide, then tall logos across the eight templates (3 shapes, 2 aspect ratios).
      const value = (['light-custom', 'primary', 'black-custom'] as const)[slot % 3]!
      await page.locator(`dialog[open] .mbl-logo-option:has(input[value=${value}])`).click()
      await page.waitForTimeout(200)
      await settle(page)
      await dragBy(page, slot % 2 ? -30 : 25, slot > 4 ? 60 : 12)
      await dragBy(page, slot % 2 ? 14 : -12, slot % 2 ? 8 : -6, slot % 2 ? 'se' : 'nw')
      const layout = (await storedLayouts(page))[slot]!
      assert.ok(layout, 'a layout was stored')
      const aspect = value === 'primary' ? ASPECT.wide : value === 'light-custom' ? ASPECT.square : ASPECT.tall
      const png = await verifyExport({ slot, layout, aspect, format: 'png', file: await download(page, 'Download PNG'), page })
      assert.ok(png.inside.count > 0)
      await page.waitForTimeout(150)
      await verifyExport({ slot, layout, aspect, format: 'jpeg', file: await download(page, 'Download JPG'), page })
      assert.deepEqual(writes, [])
    } finally {
      await context.close()
    }
  })
}

test('a saved layout is used by the card download, the preview and a reopened popup, and a download is unchanged without editing', async () => {
  const { page, context } = await open(1440, { fixture: 'banner-shapes' })
  try {
    await openCustomize(page, 4)
    await dragBy(page, -60, -20)
    await dragBy(page, 20, 8, 'se')
    const layout = (await storedLayouts(page))[4]!
    await page.locator('dialog[open]').getByRole('button', { name: 'Close' }).click()
    await page.waitForFunction(() => !document.querySelector('dialog[open]'))
    const card = page.locator('li.mbl-card', { hasText: 'Banner 4 ·' })
    const [file] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Download PNG' }).click()])
    const banner = MARKETING_BANNERS.find((item) => item.slot === 4)!
    const template = await decode(readFileSync(new URL('../public/marketing-banner-fixtures/banner-04-landscape.png', import.meta.url)))
    const exported = await decode(readFileSync((await file.path())!))
    assert.equal(exported.info.width, banner.width)
    const rect = logoLayoutRect(layout, { templateWidth: banner.width, templateHeight: banner.height, aspect: ASPECT.square })
    let changedOutside = 0
    for (let y = 0; y < banner.height; y += 1) {
      for (let x = 0; x < banner.width; x += 1) {
        if (x >= rect.x - 2 && x <= rect.x + rect.width + 2 && y >= rect.y - 2 && y <= rect.y + rect.height + 2) continue
        if (inCta(4, x, y)) continue
        const index = (y * banner.width + x) * 4
        if (exported.data[index] !== template.data[index] || exported.data[index + 1] !== template.data[index + 1] || exported.data[index + 2] !== template.data[index + 2]) changedOutside += 1
      }
    }
    assert.equal(changedOutside, 0, 'the card download carries the same position as the popup')
    // Reload in the same tab: the position is still there. Reset removes it.
    await page.reload({ waitUntil: 'networkidle' })
    await openCustomize(page, 4)
    const reopened = await geometry(page)
    close(reopened.width, layout.width, 0.4)
    close(reopened.centerX, layout.centerX, 0.4)
    await page.locator('dialog[open]').getByRole('button', { name: 'Reset Position' }).click()
    assert.deepEqual(await storedLayouts(page), {})
  } finally {
    await context.close()
  }
})

test('an untouched banner downloads exactly what its preview shows, with no layout saved', async () => {
  const { page, context } = await open(1440, { fixture: 'banner-shapes' })
  try {
    await openCustomize(page, 1)
    const file = await download(page, 'Download PNG')
    const banner = MARKETING_BANNERS.find((item) => item.slot === 1)!
    const exported = await decode(readFileSync((await file.path())!))
    const preview = await page.evaluate(() => document.querySelector<HTMLCanvasElement>('dialog[open] .mbl-logo-stage canvas')!.toDataURL('image/png'))
    const previewPixels = await decode(Buffer.from(preview.split(',')[1] ?? '', 'base64'))
    assert.ok(previewPixels.data.equals(exported.data))
    assert.equal(exported.info.width, banner.width)
    assert.deepEqual(await storedLayouts(page), {})
  } finally {
    await context.close()
  }
})

for (const width of [1440, 1024, 768, 390, 375]) {
  test(`${width}px: the editor fits, has no sideways scroll, and dragging and resizing work`, async () => {
    const { page, context, errors, writes } = await open(width, { fixture: 'banner-shapes' })
    try {
      await openCustomize(page, 1)
      assert.equal(await overflowX(page), 0, 'no horizontal scroll')
      const dialog = (await page.locator('dialog[open]').boundingBox()) as Box
      assert.ok(dialog.x >= -0.5 && dialog.x + dialog.width <= width + 0.5, 'popup fits the width')
      const start = await geometry(page)
      assert.ok(start.canvas.width >= width * 0.6, 'the banner is large enough to work with')
      await dragBy(page, 25, 10)
      const moved = await geometry(page)
      close(moved.frame.x - start.frame.x, 25, 2)
      await dragBy(page, 14, 6, 'se')
      const grown = await geometry(page)
      assert.ok(grown.width > moved.width)
      close(grown.aspect, moved.aspect, 0.03)
      const overlap = await page.evaluate(() => {
        const boxes = ['dialog[open] .mbl-logo-controls .button', 'dialog[open] .mbl-logo-size input', 'dialog[open] .mbl-dialog__actions .button'].flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)].map((element) => element.getBoundingClientRect()))
        for (let a = 0; a < boxes.length; a += 1) for (let b = a + 1; b < boxes.length; b += 1) {
          const first = boxes[a]!
          const second = boxes[b]!
          if (first.left < second.right - 1 && second.left < first.right - 1 && first.top < second.bottom - 1 && second.top < first.bottom - 1) return true
        }
        return false
      })
      assert.equal(overlap, false, 'no overlapping controls')
      assert.equal(await overflowX(page), 0)
      if (shots) {
        await page.locator('dialog[open]').evaluate((element) => { element.scrollTop = 0 })
        await page.screenshot({ path: `${shots}/after-edit-${width}.png` })
      }
      assert.deepEqual(errors, [])
      assert.deepEqual(writes, [])
    } finally {
      await context.close()
    }
  })
}

async function touch(session: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) {
  await session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x ?? 0, y: y ?? 0, id: 1 }] })
}

for (const width of [390, 375, 768]) {
  test(`${width}px touch: dragging the logo and its handle works, and swiping elsewhere still scrolls the popup`, async () => {
    const { page, context, writes } = await open(width, { touch: true, fixture: 'banner-shapes', height: width === 768 ? 900 : 640 })
    const session = await context.newCDPSession(page)
    try {
      await openCustomize(page, 1)
      assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true)
      const frameBox = async () => (await geometry(page)).frame
      const start = await geometry(page)
      const center = { x: start.frame.x + start.frame.width / 2, y: start.frame.y + start.frame.height / 2 }
      const scrollBefore = await page.locator('dialog[open]').evaluate((element) => element.scrollTop)
      await touch(session, 'touchStart', center.x, center.y)
      for (let step = 1; step <= 8; step += 1) await touch(session, 'touchMove', center.x + step * 4, center.y + step * 3)
      await touch(session, 'touchEnd')
      await page.waitForTimeout(100)
      const moved = await geometry(page)
      close(moved.frame.x - start.frame.x, 32, 3, 'touch drag x')
      close(moved.frame.y - start.frame.y, 24, 3, 'touch drag y')
      assert.equal(await page.locator('dialog[open]').evaluate((element) => element.scrollTop), scrollBefore, 'dragging the logo did not scroll the popup')
      // The bottom-right handle by touch.
      const frame = await frameBox()
      const corner = { x: frame.x + frame.width, y: frame.y + frame.height }
      await touch(session, 'touchStart', corner.x, corner.y)
      for (let step = 1; step <= 6; step += 1) await touch(session, 'touchMove', corner.x + step * 3, corner.y + step * 1)
      await touch(session, 'touchEnd')
      await page.waitForTimeout(100)
      const grown = await geometry(page)
      assert.ok(grown.width > moved.width + 1, 'touch resize')
      close(grown.aspect, moved.aspect, 0.03)
      // Swiping on the banner outside the logo scrolls the popup instead of moving anything.
      const canvas = grown.canvas
      const spot = { x: canvas.x + canvas.width - 6, y: canvas.y + canvas.height - 6 }
      const dialogScrollable = await page.locator('dialog[open]').evaluate((element) => element.scrollHeight - element.clientHeight)
      if (dialogScrollable > 40) {
        await page.locator('dialog[open]').evaluate((element) => { element.scrollTop = 0 })
        const before = await geometry(page)
        const y0 = Math.min(before.canvas.y + before.canvas.height - 6, (page.viewportSize()?.height ?? 600) - 20)
        const x0 = before.canvas.x + before.canvas.width - 6
        await touch(session, 'touchStart', x0, y0)
        for (let step = 1; step <= 10; step += 1) await touch(session, 'touchMove', x0, y0 - step * 12)
        await touch(session, 'touchEnd')
        await page.waitForTimeout(400)
        assert.ok(await page.locator('dialog[open]').evaluate((element) => element.scrollTop) > 30, `swiping elsewhere scrolls the popup (${JSON.stringify(spot)})`)
        const after = await geometry(page)
        close(after.centerX, before.centerX, 0.2, 'logo did not move while scrolling')
      }
      if (shots) {
        await page.locator('dialog[open]').evaluate((element) => { element.scrollTop = 0 })
        await page.screenshot({ path: `${shots}/after-touch-${width}.png` })
      }
      assert.deepEqual(writes, [])
    } finally {
      await context.close()
    }
  })
}

test('Dealer Members can use the same editor and still see only their three pages', async () => {
  const { page, context, writes } = await open(1440, { role: 'member', fixture: 'banner-shapes' })
  try {
    assert.deepEqual(await page.locator('.portal-sidebar a, nav a').allInnerTexts().then((items) => items.map((item) => item.trim()).filter((item) => ['Dashboard', 'Leads', 'Marketing Tools', 'Company Profile', 'Website Branding Studio', 'Settings'].includes(item))), ['Dashboard', 'Leads', 'Marketing Tools'])
    await openCustomize(page, 1)
    const start = await geometry(page)
    await dragBy(page, 30, 5)
    close((await geometry(page)).frame.x - start.frame.x, 30, 2)
    assert.deepEqual(writes, [])
  } finally {
    await context.close()
  }
})

test('screenshots: before-and-after set and a sample export', async (t) => {
  if (!shots) return t.skip('set BANNER_LOGO_SHOTS to save screenshots')
  const { page, context } = await open(1440, { fixture: 'banner-shapes' })
  try {
    await openCustomize(page, 1)
    await page.locator('dialog[open] .mbl-logo-option:has(input[value=primary])').click()
    await page.waitForTimeout(250)
    await settle(page)
    await page.screenshot({ path: `${shots}/after-default-1440.png` })
    await dragBy(page, 260, 90)
    await dragBy(page, 60, 22, 'se')
    await page.screenshot({ path: `${shots}/after-moved-resized-1440.png` })
    const file = await download(page, 'Download PNG')
    await file.saveAs(`${shots}/sample-export-banner-1.png`)
    await page.locator('dialog[open] .mbl-logo-option:has(input[value=black-custom])').click()
    await page.waitForTimeout(250)
    await settle(page)
    await page.screenshot({ path: `${shots}/after-variant-switched-1440.png` })
    const jpg = await download(page, 'Download JPG')
    await jpg.saveAs(`${shots}/sample-export-banner-1-black.jpg`)
    await page.locator('dialog[open]').getByRole('button', { name: 'Close' }).click()
    await page.screenshot({ path: `${shots}/after-library-thumbnail-1440.png` })
  } finally {
    await context.close()
  }
})
