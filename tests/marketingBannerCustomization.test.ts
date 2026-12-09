// Marketing Banners: the Super Admin page, button (CTA) colors on flattened artwork, logo size and shadow, and the
// shared Customize Banner editor. Synthetic TEST ONLY dealers. Every Supabase request is answered locally, and the
// browser checks fail if anything tries to write. Customizations live in this browser tab's session storage only.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import playwright, { type Browser, type BrowserContext, type Download, type Page } from 'playwright-core'
import sharp from 'sharp'
import { MARKETING_BANNERS, resolveMarketingBanners } from '../src/features/marketing-banners/catalog.ts'
import { analyzeCtaPixels, ctaDistance, ctaPixelBounds, hexToRgb, recolorCtaPixels, type CtaRegion } from '../src/features/marketing-banners/ctaRecolor.ts'
import {
  DEFAULT_BANNER_STYLE,
  automaticCtaInk,
  ctaContrast,
  dealerBannerAccent,
  logoShadowPixels,
  readStoredStyles,
  resolveCtaColors,
  storedStylesKey,
  writeStoredStyles,
} from '../src/features/marketing-banners/bannerStyle.ts'

const port = 5341
const origin = `http://127.0.0.1:${port}`
const supabase = 'https://example.supabase.co'
const dealerId = '99999999-0000-4000-8000-000000000057'
const harborId = '6f2c1a40-8b1e-4d3a-9c77-1a2b3c4d5e6f'
const shots = process.env.BANNER_CUSTOMIZE_SHOTS ?? ''
let server: ChildProcess | undefined
let browser: Browser | undefined

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const fixturePath = (slot: number) => {
  const banner = MARKETING_BANNERS.find((item) => item.slot === slot)!
  return new URL(`../public/marketing-banner-fixtures/banner-0${slot}-${banner.category}.png`, import.meta.url)
}
const decode = async (input: Buffer | string | URL) => sharp(input instanceof URL ? readFileSync(input) : input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

async function regionPixels(slot: number) {
  const banner = MARKETING_BANNERS.find((item) => item.slot === slot)!
  const region = banner.cta!
  const { data, info } = await decode(fixturePath(slot))
  const bounds = ctaPixelBounds(region, info.width, info.height)
  const crop = new Uint8ClampedArray(bounds.width * bounds.height * 4)
  for (let row = 0; row < bounds.height; row += 1) {
    const start = ((bounds.top + row) * info.width + bounds.left) * 4
    crop.set(data.subarray(start, start + bounds.width * 4), row * bounds.width * 4)
  }
  return { banner, region, bounds, crop, data, info }
}

/** A pure button-fill pixel and a pure lettering pixel of the template, in template coordinates. */
async function samplePoints(slot: number) {
  const { region, bounds, crop } = await regionPixels(slot)
  const fill = hexToRgb(region.fill)!
  let fillPoint: { x: number; y: number } | null = null
  let inkPoint: { x: number; y: number } | null = null
  for (let row = 0; row < bounds.height && !(fillPoint && inkPoint); row += 1) {
    for (let column = 0; column < bounds.width; column += 1) {
      const x = bounds.left + column
      const y = bounds.top + row
      if (ctaDistance(region, x + 0.5, y + 0.5) > -6) continue
      const index = (row * bounds.width + column) * 4
      const pixel = [crop[index]!, crop[index + 1]!, crop[index + 2]!]
      // Away from lettering: the 7x7 neighborhood is all fill.
      if (!fillPoint && pixel.every((value, channel) => value === fill[channel])) {
        let clean = true
        for (let dy = -3; dy <= 3 && clean; dy += 1) for (let dx = -3; dx <= 3 && clean; dx += 1) {
          const near = ((row + dy) * bounds.width + column + dx) * 4
          if (crop[near] !== fill[0] || crop[near + 1] !== fill[1] || crop[near + 2] !== fill[2]) clean = false
        }
        if (clean) fillPoint = { x, y }
      }
      if (!inkPoint && pixel.every((value) => value === 255)) {
        let solid = true
        for (let dy = -1; dy <= 1 && solid; dy += 1) for (let dx = -1; dx <= 1 && solid; dx += 1) {
          if (crop[((row + dy) * bounds.width + column + dx) * 4] !== 255) solid = false
        }
        if (solid) inkPoint = { x, y }
      }
    }
  }
  assert.ok(fillPoint && inkPoint, `slot ${slot} has a fill and a lettering sample`)
  return { fillPoint, inkPoint }
}

// ---------- Artwork audit (no browser) ----------

test('all eight approved designs are single flattened images whose button separates exactly into fill, lettering and shade', async () => {
  for (const banner of MARKETING_BANNERS) {
    const meta = await sharp(readFileSync(fixturePath(banner.slot))).metadata()
    assert.equal(meta.pages ?? 1, 1, `banner ${banner.slot} has one layer`)
    assert.equal(meta.hasAlpha, false, `banner ${banner.slot} is flattened (no transparency)`)
    assert.ok(banner.cta, `banner ${banner.slot} has a measured button`)
    const { region, bounds, crop } = await regionPixels(banner.slot)
    const analysis = analyzeCtaPixels(crop, bounds, region)
    assert.equal(analysis.ok, true, `banner ${banner.slot}: ${JSON.stringify(analysis)}`)
  }
})

test('with the artwork’s own colors the recolor is bit-for-bit the original, so untouched art is never altered', async () => {
  for (const banner of MARKETING_BANNERS) {
    const { region, bounds, crop } = await regionPixels(banner.slot)
    const copy = crop.slice()
    recolorCtaPixels(copy, bounds, region, { fill: region.fill, ink: region.ink })
    assert.ok(Buffer.from(copy).equals(Buffer.from(crop)), `banner ${banner.slot}`)
  }
})

test('a new button color replaces the red without drawing a second button: same lettering, nothing outside the button changes', async () => {
  for (const banner of MARKETING_BANNERS) {
    const { region, bounds, crop } = await regionPixels(banner.slot)
    const next = crop.slice()
    recolorCtaPixels(next, bounds, region, { fill: '#1d4e89', ink: '#ffd400' })
    let redLeft = 0
    let changedOutside = 0
    let letteringBefore = 0
    let letteringAfter = 0
    for (let row = 0; row < bounds.height; row += 1) {
      for (let column = 0; column < bounds.width; column += 1) {
        const index = (row * bounds.width + column) * 4
        const distance = ctaDistance(region, bounds.left + column + 0.5, bounds.top + row + 0.5)
        const [r, g, b] = [next[index]!, next[index + 1]!, next[index + 2]!]
        if (r > 170 && g < 90 && b < 90 && r - g > 110) redLeft += 1
        if (distance >= 2 && (r !== crop[index] || g !== crop[index + 1] || b !== crop[index + 2])) changedOutside += 1
        if (crop[index]! >= 253 && crop[index + 1]! >= 253 && crop[index + 2]! >= 253 && distance < 0) letteringBefore += 1
        if (Math.abs(r - 255) <= 2 && Math.abs(g - 212) <= 2 && Math.abs(b - 0) <= 2) letteringAfter += 1
      }
    }
    assert.equal(redLeft, 0, `banner ${banner.slot}: no red fringe left`)
    assert.equal(changedOutside, 0, `banner ${banner.slot}: the photo around the button is untouched`)
    assert.equal(letteringAfter, letteringBefore, `banner ${banner.slot}: the same lettering pixels, recolored, not duplicated`)
  }
})

test('a template whose pixels do not match the measured button is left alone (it needs a clean source asset)', async () => {
  const { region, crop, bounds, data, info } = await regionPixels(3)
  // The button region moved onto the photo, as with a replaced template that has its button elsewhere.
  const moved: CtaRegion = { ...region, y: 20 }
  const movedBounds = ctaPixelBounds(moved, info.width, info.height)
  const movedCrop = new Uint8ClampedArray(movedBounds.width * movedBounds.height * 4)
  for (let row = 0; row < movedBounds.height; row += 1) {
    const start = ((movedBounds.top + row) * info.width + movedBounds.left) * 4
    movedCrop.set(data.subarray(start, start + movedBounds.width * 4), row * movedBounds.width * 4)
  }
  assert.equal(analyzeCtaPixels(movedCrop, movedBounds, moved).ok, false)
  // A button of another color (for example a blue button in new artwork).
  assert.equal(analyzeCtaPixels(crop, bounds, { ...region, fill: '#1d4e89' }).ok, false)
  // A button larger than the measured shape.
  assert.equal(analyzeCtaPixels(crop, bounds, { ...region, x: region.x + 12, width: region.width - 24 }).ok, false)
  // A replacement upload at another pixel size keeps no button region at all.
  const resolved = resolveMarketingBanners([{ slot: 3, imageUrl: 'https://example.supabase.co/storage/v1/object/sign/x/3/template.png', imageWidth: 1702, imageHeight: 630 }])
  assert.equal(resolved.templates.find((item) => item.slot === 3)?.cta, null)
  const same = resolveMarketingBanners([{ slot: 3, imageUrl: 'https://example.supabase.co/storage/v1/object/sign/x/3/template.png', imageWidth: 851, imageHeight: 315 }])
  assert.deepEqual(same.templates.find((item) => item.slot === 3)?.cta, region, 'same size: checked again in the browser before use')
})

test('Match Accent Color resolves the dealer’s effective accent, including Match Button Color', () => {
  assert.equal(dealerBannerAccent({ primary_color: '#0F6E6E', secondary_color: '#111827', door_builder_appearance: null }), '#0f6e6e', 'no accent saved: the Button color')
  assert.equal(dealerBannerAccent({ primary_color: '#0F6E6E', door_builder_appearance: { accentColor: 'primary' } }), '#0f6e6e', 'explicit Match Button Color')
  assert.equal(dealerBannerAccent({ primary_color: '#0F6E6E', door_builder_appearance: { accentColor: '' } }), '#0f6e6e')
  assert.equal(dealerBannerAccent({ primary_color: '#0F6E6E', door_builder_appearance: { accentColor: '#C2410C' } }), '#c2410c', 'custom accent')
  assert.equal(dealerBannerAccent({ primary_color: '#0F6E6E', secondary_color: '#111827', door_builder_appearance: { accentColor: 'secondary' } }), '#111827')
  assert.equal(dealerBannerAccent({ primary_color: 'not a color', door_builder_appearance: null }), '#0d666c', 'the Door Builder default Button color')
  assert.equal(dealerBannerAccent({ primary_color: '#abc' }), '#aabbcc')
  // A very light accent is used as chosen; only the lettering adapts.
  assert.equal(dealerBannerAccent({ primary_color: '#0F6E6E', door_builder_appearance: { accentColor: '#f8d30e' } }), '#f8d30e')
})

test('button and lettering colors are independent, white by default where it reads well, with a contrast check', () => {
  const region = MARKETING_BANNERS[0]!.cta!
  assert.deepEqual(resolveCtaColors(DEFAULT_BANNER_STYLE, '#0f6e6e', region), { fill: '#0f6e6e', ink: '#ffffff' })
  assert.deepEqual(resolveCtaColors(DEFAULT_BANNER_STYLE, '#f8d30e', region), { fill: '#f8d30e', ink: '#111111' }, 'white on yellow is unreadable')
  assert.deepEqual(resolveCtaColors({ ...DEFAULT_BANNER_STYLE, ctaMatchAccent: false, ctaColor: '#222222' }, '#f8d30e', region), { fill: '#222222', ink: '#ffffff' })
  assert.deepEqual(resolveCtaColors({ ...DEFAULT_BANNER_STYLE, ctaMatchAccent: false, ctaColor: null }, '#f8d30e', region), { fill: '#e72024', ink: '#ffffff' }, 'custom without a value: the artwork red')
  assert.deepEqual(resolveCtaColors({ ...DEFAULT_BANNER_STYLE, ctaTextColor: '#ffd400' }, '#1d4e89', region), { fill: '#1d4e89', ink: '#ffd400' })
  assert.equal(automaticCtaInk('#e72024'), '#ffffff')
  assert.ok(ctaContrast({ fill: '#e72024', ink: '#ffffff' }) >= 4.5, 'the original button passes')
  assert.ok(ctaContrast({ fill: '#ffffff', ink: '#eeeeee' }) < 4.5)
})

test('customizations are read defensively and kept in session storage only', () => {
  const values = new Map<string, string>()
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => { values.delete(key) } }
  writeStoredStyles(storage, 'dealer-a', { 2: { ...DEFAULT_BANNER_STYLE, ctaMatchAccent: false, ctaColor: '#123456' } })
  assert.deepEqual(readStoredStyles(storage, 'dealer-a')[2]?.ctaColor, '#123456')
  assert.deepEqual(readStoredStyles(storage, 'dealer-b'), {}, 'each dealership has its own')
  values.set(storedStylesKey('dealer-a'), JSON.stringify({ 1: { shadow: { strength: 900, offsetX: 'x' } }, x: {}, 3: DEFAULT_BANNER_STYLE, 4: 'bad' }))
  const parsed = readStoredStyles(storage, 'dealer-a')
  assert.deepEqual(Object.keys(parsed), ['1'])
  assert.equal(parsed[1]!.shadow.strength, 100)
  assert.equal(parsed[1]!.shadow.offsetX, DEFAULT_BANNER_STYLE.shadow.offsetX)
  values.set(storedStylesKey('dealer-a'), '{not json')
  assert.deepEqual(readStoredStyles(storage, 'dealer-a'), {})
  writeStoredStyles(storage, 'dealer-a', {})
  assert.equal(values.has(storedStylesKey('dealer-a')), false)
  for (const path of ['../src/features/marketing-banners/bannerStyle.ts', '../src/features/marketing-banners/ctaRecolor.ts', '../src/components/marketing-banners/BannerLibraryDialogs.tsx', '../src/components/marketing-banners/MarketingBannerLibrary.tsx']) {
    assert.doesNotMatch(read(path), /supabase|\.update\(|\.insert\(|\.upsert\(|localStorage|saveMarketingBanner/, `${path} never writes branding or templates`)
  }
})

test('shadow strength 0 is no shadow; offsets go left to right and up to down; the shadow belongs to the logo only', () => {
  assert.equal(logoShadowPixels({ strength: 0, offsetX: 50, offsetY: 50, blur: 50 }, 200, 80), null)
  const right = logoShadowPixels({ strength: 60, offsetX: 100, offsetY: -100, blur: 0 }, 200, 80)!
  assert.ok(right.offsetX > 0 && right.offsetY < 0 && right.blur === 0)
  assert.match(right.color, /^rgba\(0, 0, 0, 0\.540\)$/)
  const render = read('../src/features/marketing-banners/renderBanner.ts')
  assert.match(render, /context\.save\(\)\s+context\.shadowColor = shadow\.color/)
  assert.match(render, /context\.drawImage\(logo, plan\.logo\.x/)
  assert.match(render, /if \(shadow\) context\.restore\(\)/)
  // The button is recolored before the logo is drawn, so a logo never gets recolored and the shadow is never on the template.
  assert.ok(render.indexOf('applyCta(context, template, input.cta)') < render.indexOf('context.drawImage(logo, plan.logo.x'))
  assert.match(render, /return drawMarketingBanner\(/, 'previews and downloads share one drawing routine')
})

test('the editor layout: large preview, Logo / CTA Colors / Logo Shadow groups, Reset to Default and both downloads once', () => {
  const dialogs = read('../src/components/marketing-banners/BannerLibraryDialogs.tsx')
  for (const title of ['>Logo</h3>', '>CTA Colors</h3>', '>Logo Shadow</h3>']) assert.ok(dialogs.includes(title), title)
  for (const label of ['Match Accent Color', 'label="CTA Button Color"', 'label="CTA Text Color"', 'label="Shadow Strength"', 'label="Horizontal Offset"', 'label="Vertical Offset"', 'label="Blur"']) assert.ok(dialogs.includes(label), label)
  assert.equal((dialogs.match(/Reset to Default/g) ?? []).length, 1)
  assert.equal((dialogs.match(/'Download PNG'/g) ?? []).length, 1, 'one Download PNG in Customize Banner')
  assert.equal((dialogs.match(/'Download JPG'/g) ?? []).length, 1, 'one Download JPG in Customize Banner')
  const css = read('../src/features/marketing-banners/marketing-banners.css')
  assert.match(css, /\.mbl-customize \{ display: grid; grid-template-columns: minmax\(0, 1fr\) 240px/)
  assert.match(css, /\.mbl-customize__preview \{ position: sticky/)
  const editor = read('../src/components/marketing-banners/BannerLogoEditor.tsx')
  assert.match(editor, /createPortal\(controls, controlsTarget\)/)
  assert.match(editor, /mbl-logo-size__value/)
})

// ---------- Browser ----------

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

type Opened = { page: Page; context: BrowserContext; writes: string[]; errors: string[] }

async function newContext(width: number, height = width < 768 ? 780 : 900) {
  const context = await browser!.newContext({ viewport: { width, height }, acceptDownloads: true })
  const writes: string[] = []
  const errors: string[] = []
  await context.route(`${supabase}/**`, async (route) => {
    const method = route.request().method()
    if (method !== 'GET' && method !== 'HEAD') writes.push(`${method} ${route.request().url()}`)
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  return { context, page, writes, errors }
}

async function openDealer(width: number, options: { fixture?: string; role?: 'admin' | 'member'; height?: number } = {}): Promise<Opened> {
  const opened = await newContext(width, options.height)
  const fixture = options.fixture ? `&fixture=${options.fixture}` : ''
  await opened.page.goto(`${origin}/?role=${options.role ?? 'admin'}&path=${encodeURIComponent('/marketing')}${fixture}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  return opened
}

async function openAdminBanners(width: number, query = ''): Promise<Opened> {
  const opened = await newContext(width)
  await opened.page.goto(`${origin}/?path=banners${query}#dealer-detail-preview`, { waitUntil: 'networkidle' })
  return opened
}

async function openCustomize(page: Page, slot: number) {
  if (slot > 4) await page.getByRole('tab', { name: 'Square' }).click()
  await page.locator('li.mbl-card', { hasText: `Banner ${slot} ·` }).getByRole('button', { name: 'Customize Banner' }).click()
  await page.waitForSelector('dialog[open] [data-testid=logo-frame]')
  await page.locator('dialog[open] [data-testid=cta-colors] input[type=checkbox], dialog[open] [data-testid=cta-unavailable]').first().waitFor()
  await page.waitForTimeout(120)
}

const stage = 'dialog[open] .mbl-logo-stage canvas'

async function pixel(page: Page, point: { x: number; y: number }, selector = stage) {
  return page.evaluate(({ selector, point }) => {
    const canvas = document.querySelector<HTMLCanvasElement>(selector)!
    return [...canvas.getContext('2d')!.getImageData(point.x, point.y, 1, 1).data.slice(0, 3)]
  }, { selector, point })
}

async function canvasPng(page: Page, selector = stage) {
  const url = await page.evaluate((selector) => document.querySelector<HTMLCanvasElement>(selector)!.toDataURL('image/png'), selector)
  return decode(Buffer.from(url.split(',')[1] ?? '', 'base64'))
}

function hex(rgb: number[]) {
  return `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

function near(actual: number[], expected: string, tolerance = 1, message = '') {
  const target = hexToRgb(expected)!
  assert.ok(actual.every((value, index) => Math.abs(value - target[index]!) <= tolerance), `${message} ${hex(actual)} is not ${expected}`)
}

async function setHex(page: Page, label: string, value: string) {
  const input = page.locator('dialog[open]').getByLabel(label, { exact: true })
  await input.fill(value)
  await page.waitForTimeout(80)
}

async function setRange(page: Page, label: string, value: number) {
  await page.locator('dialog[open]').getByLabel(label, { exact: true }).fill(String(value))
  await page.waitForTimeout(80)
}

async function download(page: Page, name: 'Download PNG' | 'Download JPG'): Promise<Download> {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('dialog[open]').getByRole('button', { name }).click()])
  return file
}

async function overflowX(page: Page) {
  return page.evaluate(() => Math.max(
    document.documentElement.scrollWidth - document.documentElement.clientWidth,
    (() => { const body = document.querySelector<HTMLElement>('dialog[open] .portal-modal__body'); return body ? body.scrollWidth - body.clientWidth : 0 })(),
  ))
}

test('dealer default: the button follows the dealer’s Button color (Match Button Color) and the download matches the preview', async () => {
  const { page, context, writes, errors } = await openDealer(1440, { fixture: 'banner-shapes' })
  try {
    const { fillPoint, inkPoint } = await samplePoints(1)
    await openCustomize(page, 1)
    assert.equal(await page.locator('dialog[open]').getByLabel('Match Accent Color').isChecked(), true, 'on by default')
    near(await pixel(page, fillPoint), '#0f6e6e', 1, 'button')
    near(await pixel(page, inkPoint), '#ffffff', 1, 'lettering')
    assert.equal(await page.locator('dialog[open]').getByLabel('CTA Button Color', { exact: true }).isDisabled(), true, 'the picker waits until Match Accent Color is off')
    const png = await download(page, 'Download PNG')
    const exported = await decode(readFileSync((await png.path())!))
    const preview = await canvasPng(page)
    assert.ok(preview.data.equals(exported.data), 'PNG is pixel-identical to the preview')
    const jpg = await download(page, 'Download JPG')
    const jpeg = await decode(readFileSync((await jpg.path())!))
    assert.equal(jpeg.info.width, 851)
    let diff = 0
    for (let index = 0; index < jpeg.data.length; index += 4) diff += Math.abs(jpeg.data[index]! - preview.data[index]!) + Math.abs(jpeg.data[index + 1]! - preview.data[index + 1]!) + Math.abs(jpeg.data[index + 2]! - preview.data[index + 2]!)
    assert.ok(diff / (jpeg.data.length / 4) / 3 < 3, 'JPG matches the preview within JPEG compression')
    assert.deepEqual(writes, [])
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
})

test('custom Accent Color, independent button and text colors, contrast warning, and Reset to Default', async () => {
  const { page, context, writes } = await openDealer(1440, { fixture: 'banner-accent' })
  try {
    const { fillPoint, inkPoint } = await samplePoints(3)
    await openCustomize(page, 3)
    near(await pixel(page, fillPoint), '#6d28d9', 1, 'custom accent')
    const before = await canvasPng(page)
    await page.locator('dialog[open]').getByLabel('Match Accent Color').uncheck()
    await setHex(page, 'CTA Button Color', '#1D4E89')
    near(await pixel(page, fillPoint), '#1d4e89', 1, 'custom button color shows immediately')
    near(await pixel(page, inkPoint), '#ffffff', 1, 'text color unchanged by the button color')
    await setHex(page, 'CTA Text Color', '#FFD400')
    near(await pixel(page, inkPoint), '#ffd400', 1, 'lettering')
    near(await pixel(page, fillPoint), '#1d4e89', 1, 'button unchanged by the text color')
    if (shots) await page.screenshot({ path: `${shots}/04-cta-colors-desktop.png` })
    assert.equal(await page.locator('dialog[open] [data-testid=cta-contrast-warning]').count(), 0)
    await setHex(page, 'CTA Button Color', '#FFFFFF')
    await setHex(page, 'CTA Text Color', '#EEEEEE')
    await page.locator('dialog[open] [data-testid=cta-contrast-warning]').waitFor()
    // Kept for this tab: close, reopen, the card download uses the same colors.
    await page.locator('dialog[open]').getByRole('button', { name: 'Close' }).click()
    await page.waitForFunction(() => !document.querySelector('dialog[open]'))
    const stored = await page.evaluate((key) => JSON.parse(window.sessionStorage.getItem(key) ?? '{}'), storedStylesKey(dealerId))
    assert.equal(stored[3].ctaColor, '#ffffff')
    const card = page.locator('li.mbl-card', { hasText: 'Banner 3 ·' })
    const [file] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Download PNG' }).click()])
    const fromCard = await decode(readFileSync((await file.path())!))
    await openCustomize(page, 3)
    near(await pixel(page, fillPoint), '#ffffff', 1, 'reopened')
    assert.ok((await canvasPng(page)).data.equals(fromCard.data), 'the card download carries the same edits as the popup')
    await page.locator('dialog[open]').getByRole('button', { name: 'Reset to Default' }).click()
    await page.waitForTimeout(150)
    assert.equal(await page.locator('dialog[open]').getByLabel('Match Accent Color').isChecked(), true)
    assert.ok((await canvasPng(page)).data.equals(before.data), 'Reset to Default restores the default banner exactly')
    assert.deepEqual(await page.evaluate((key) => window.sessionStorage.getItem(key), storedStylesKey(dealerId)), null)
    assert.deepEqual(writes, [])
  } finally {
    await context.close()
  }
})

test('logo size shows a live percentage; shadow strength and offsets change only pixels around the logo and reach the download', async () => {
  const { page, context, writes } = await openDealer(1440, { fixture: 'banner-accent' })
  try {
    await openCustomize(page, 6)
    // White logo version: the tip suggests a shadow.
    await page.locator('dialog[open] .mbl-logo-option:has(input[value=light-custom])').click()
    await page.waitForTimeout(150)
    await page.locator('dialog[open]').getByText('Tip: a Logo Shadow keeps a white logo visible').waitFor()
    const size = page.locator('dialog[open] .mbl-logo-size__value')
    assert.equal(await size.innerText(), '100%')
    await page.locator('dialog[open] .mbl-logo-size input').fill('30')
    await page.waitForTimeout(100)
    assert.match(await size.innerText(), /^\d+%$/)
    assert.notEqual(await size.innerText(), '100%')
    const noShadow = await canvasPng(page)
    await setRange(page, 'Shadow Strength', 0)
    assert.ok((await canvasPng(page)).data.equals(noShadow.data), '0% is no shadow')
    await setRange(page, 'Shadow Strength', 90)
    await setRange(page, 'Horizontal Offset', 100)
    await setRange(page, 'Vertical Offset', 100)
    await setRange(page, 'Blur', 10)
    const right = await canvasPng(page)
    const frame = await page.evaluate(() => {
      const f = document.querySelector<HTMLElement>('dialog[open] [data-testid=logo-frame]')!.getBoundingClientRect()
      const c = document.querySelector<HTMLCanvasElement>('dialog[open] .mbl-logo-stage canvas')!
      const r = c.getBoundingClientRect()
      const k = c.width / r.width
      return { x: (f.left - r.left) * k, y: (f.top - r.top) * k, width: f.width * k, height: f.height * k }
    })
    let darkerRight = 0
    let changedFar = 0
    const width = right.info.width
    for (let y = 0; y < right.info.height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4
        const delta = (noShadow.data[index]! + noShadow.data[index + 1]! + noShadow.data[index + 2]!) - (right.data[index]! + right.data[index + 1]! + right.data[index + 2]!)
        const nearLogo = x >= frame.x - 2 && x <= frame.x + frame.width + 80 && y >= frame.y - 2 && y <= frame.y + frame.height + 80
        if (!nearLogo && delta !== 0) changedFar += 1
        if (nearLogo && x > frame.x + frame.width && delta > 30) darkerRight += 1
      }
    }
    assert.ok(darkerRight > 50, `a shadow appears to the right of the logo (${darkerRight})`)
    assert.equal(changedFar, 0, 'nothing else on the banner changes')
    await setRange(page, 'Horizontal Offset', -100)
    const left = await canvasPng(page)
    assert.ok(!left.data.equals(right.data), 'the offset moves the shadow')
    if (shots) await page.screenshot({ path: `${shots}/05-logo-shadow-desktop.png` })
    const png = await download(page, 'Download PNG')
    assert.ok((await decode(readFileSync((await png.path())!))).data.equals(left.data), 'the shadow is in the PNG')
    assert.deepEqual(writes, [])
  } finally {
    await context.close()
  }
})

for (const width of [390, 1024]) {
  test(`${width}px: the Customize Banner popup stacks without sideways scroll and the preview stays in view`, async () => {
    const { page, context } = await openDealer(width, { fixture: 'banner-accent' })
    try {
      await openCustomize(page, 2)
      assert.equal(await overflowX(page), 0)
      const body = page.locator('dialog[open] .portal-modal__body')
      await body.evaluate((element) => { element.scrollTop = element.scrollHeight })
      await page.waitForTimeout(150)
      const visible = await page.evaluate(() => {
        const canvas = document.querySelector('dialog[open] .mbl-logo-stage canvas')!.getBoundingClientRect()
        const scroller = document.querySelector('dialog[open] .portal-modal__body')!.getBoundingClientRect()
        return canvas.top >= scroller.top - 1 && canvas.bottom <= scroller.bottom + 1
      })
      if (width < 900) assert.equal(visible, true, 'the banner is still visible after scrolling to the shadow settings')
      if (shots && width === 390) {
        await page.screenshot({ path: `${shots}/03-dealer-mobile-390-settings.png` })
        await body.evaluate((element) => { element.scrollTop = 0 })
        await page.waitForTimeout(100)
        await page.screenshot({ path: `${shots}/03-dealer-mobile-390.png` })
      }
      assert.equal(await overflowX(page), 0)
    } finally {
      await context.close()
    }
  })
}

test('Dealer desktop screenshot and Dealer Members get the same editor with only their own dealership', async () => {
  const { page, context, writes } = await openDealer(1440, { fixture: 'banner-accent', role: 'member' })
  try {
    await openCustomize(page, 1)
    assert.equal(await page.locator('dialog[open] select').count(), 0, 'no dealership picker for dealers')
    if (shots) await page.screenshot({ path: `${shots}/02-dealer-desktop.png` })
    assert.deepEqual(writes, [])
  } finally {
    await context.close()
  }
})

test('Super Admin page: Templates tab lists all 8 designs with their button status; Customize for a Dealer uses that dealer’s logo and accent', async () => {
  const { page, context, writes, errors } = await openAdminBanners(1440)
  try {
    await page.getByRole('heading', { name: 'Marketing Banners', level: 1 }).waitFor()
    assert.equal(await page.getByRole('tab', { name: 'Templates' }).getAttribute('aria-selected'), 'true')
    await page.locator('.mbl-banner-pick').first().waitFor()
    assert.equal(await page.locator('.mbl-banner-pick').count(), 8, 'all landscape and square templates')
    for (const slot of [2, 6]) {
      await page.locator('.mbl-banner-pick', { hasText: `${slot}. ` }).click()
      await page.locator('[data-testid=cta-status]').waitFor()
      assert.equal(await page.locator('[data-testid=cta-status]').innerText(), 'Button colors adjustable')
    }
    assert.ok(await page.getByText('Replace template image').or(page.getByText('Upload template image')).first().isVisible(), 'upload and replace stay available')
    assert.ok(await page.getByRole('button', { name: 'Save this banner' }).isVisible(), 'default logo placement is still set here')
    if (shots) await page.screenshot({ path: `${shots}/01b-super-admin-templates.png`, fullPage: false })
    await page.getByRole('tab', { name: 'Customize for a Dealer' }).click()
    await page.getByLabel('Dealership').selectOption(harborId)
    await page.getByRole('region', { name: 'Banner Library' }).waitFor()
    assert.ok(await page.getByRole('tab', { name: 'Landscape' }).isVisible())
    assert.ok(await page.getByRole('tab', { name: 'Square' }).isVisible())
    const { fillPoint } = await samplePoints(4)
    await openCustomize(page, 4)
    near(await pixel(page, fillPoint), '#c2410c', 1, 'Harbor & Pine custom accent')
    if (shots) await page.screenshot({ path: `${shots}/01-super-admin-customize-desktop.png` })
    await page.locator('dialog[open]').getByRole('button', { name: 'Close' }).click()
    await page.waitForFunction(() => !document.querySelector('dialog[open]'))
    await page.getByLabel('Dealership').selectOption({ label: 'Lakeview Entry Doors' })
    await page.locator('li.mbl-card', { hasText: 'Banner 4 ·' }).waitFor()
    await openCustomize(page, 4)
    near(await pixel(page, fillPoint), '#0f6e6e', 1, 'Lakeview follows its Button color (Match Button Color)')
    await page.getByRole('tab', { name: 'Square' }).count()
    assert.deepEqual(writes, [])
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
})

test('flattened-template state: a button that cannot be separated keeps its artwork and says a clean source file is needed', async () => {
  const { page, context } = await openDealer(1440, { fixture: 'banner-shapes' })
  try {
    // Serve a replacement for banner 2 whose button is blue: it no longer matches the measured red button.
    const { data, info } = await decode(fixturePath(2))
    const recolored = Buffer.from(data)
    for (let index = 0; index < recolored.length; index += 4) {
      if (recolored[index]! > 170 && recolored[index + 1]! < 90 && recolored[index + 2]! < 90) { recolored[index] = 29; recolored[index + 1] = 78; recolored[index + 2] = 137 }
    }
    const replacement = await sharp(recolored, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()
    await page.route('**/marketing-banner-fixtures/banner-02-landscape.png', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: replacement }))
    await page.reload({ waitUntil: 'networkidle' })
    await openCustomize(page, 2)
    await page.locator('dialog[open] [data-testid=cta-unavailable]').waitFor()
    assert.match(await page.locator('dialog[open] [data-testid=cta-unavailable]').innerText(), /clean source file/)
    assert.equal(await page.locator('dialog[open]').getByLabel('Match Accent Color').count(), 0, 'no button color controls')
    const preview = await canvasPng(page)
    const source = await decode(replacement)
    const cta = MARKETING_BANNERS.find((item) => item.slot === 2)!.cta!
    let changed = 0
    for (let y = cta.y; y < cta.y + cta.height; y += 1) for (let x = 0; x < cta.x + cta.width; x += 1) {
      const index = (y * info.width + x) * 4
      if (preview.data[index] !== source.data[index] || preview.data[index + 1] !== source.data[index + 1] || preview.data[index + 2] !== source.data[index + 2]) changed += 1
    }
    assert.equal(changed, 0, 'the button artwork is shown exactly as uploaded, nothing drawn over it')
    if (shots) await page.screenshot({ path: `${shots}/06-flattened-template-state.png` })
  } finally {
    await context.close()
  }
})

test('sidebar: Super Admins see Marketing Banners under System and it opens the page; other roles do not get the item', async () => {
  for (const role of ['super', 'billing', 'rep'] as const) {
    const { page, context } = await newContext(1440)
    try {
      await page.goto(`${origin}/?role=${role}#admin-shell-harness`, { waitUntil: 'networkidle' })
      const nav = page.getByRole('navigation', { name: 'Home Guard Admin navigation' })
      await nav.waitFor()
      const item = nav.getByRole('link', { name: 'Marketing Banners' })
      if (role !== 'super') {
        assert.equal(await item.count(), 0, `${role} has no item`)
        continue
      }
      const sections = await nav.locator('.admin-nav__section').evaluateAll((items) => items.map((section) => ({ label: section.querySelector('h2')?.textContent, links: [...section.querySelectorAll('a')].map((link) => link.textContent?.trim()) })))
      const system = sections.find((section) => section.label === 'System')
      assert.ok(system?.links.includes('Marketing Banners'), JSON.stringify(sections))
      await item.click()
      await page.getByRole('heading', { name: 'Marketing Banners', level: 1 }).waitFor()
      assert.equal(await item.getAttribute('aria-current'), 'page')
      if (shots) await page.screenshot({ path: `${shots}/00-super-admin-sidebar.png` })
    } finally {
      await context.close()
    }
  }
})
