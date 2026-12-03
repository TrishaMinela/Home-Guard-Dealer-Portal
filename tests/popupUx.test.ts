// Popup standard for the whole Dealer Portal (HDV-33): backdrop and Escape close, a fixed X, focus trap and restore,
// page scroll lock, an inner scroll area, an unsaved-changes question, and no accidental dismissal of destructive or
// security dialogs. Real components, synthetic TEST ONLY data, every Supabase request answered locally.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import playwright, { type Browser, type BrowserContext, type Page } from 'playwright-core'
import { isOutsideBox } from '../src/components/modal/modalBehavior.ts'

const port = 5281
const origin = `http://127.0.0.1:${port}`
const supabaseOrigin = 'https://example.supabase.co'
const shots = process.env.POPUP_UX_SHOTS ?? ''
let server: ChildProcess | undefined
let browser: Browser | undefined

test.before(async () => {
  if (shots) mkdirSync(shots, { recursive: true })
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabaseOrigin, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let log = ''
  server.stdout?.on('data', (chunk) => { log += chunk })
  server.stderr?.on('data', (chunk) => { log += chunk })
  const deadline = Date.now() + 30000
  for (;;) {
    try { if ((await fetch(`${origin}/`)).ok) break } catch { /* starting */ }
    if (Date.now() > deadline) throw new Error(log || 'Portal dev server did not start')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'], ignoreDefaultArgs: ['--hide-scrollbars'] })
  // Warm the dev server so Vite's first-load dependency reload cannot land in the middle of a test.
  const warm = await browser.newPage()
  await warm.route(`${supabaseOrigin}/**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  for (const hash of ['#dealer-portal-harness', '#popup-harness']) await warm.goto(`${origin}/?path=/marketing&tutorial=completed${hash}`, { waitUntil: 'networkidle' })
  await warm.close()
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

const WIDTHS = [1440, 1024, 768, 390, 375]
const heightFor = (width: number) => (width < 768 ? 844 : width < 1200 ? 1024 : 900)

async function newContext(width: number, height = heightFor(width)): Promise<BrowserContext> {
  const context = await browser!.newContext({ viewport: { width, height }, hasTouch: width < 768, reducedMotion: 'reduce' })
  await context.route(`${supabaseOrigin}/**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  return context
}

async function openMarketing(width: number, height?: number, query = '') {
  const context = await newContext(width, height)
  const page = await context.newPage()
  await page.goto(`${origin}/?path=/marketing&tutorial=completed${query}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Customize Banner' }).first().waitFor()
  return { page, context }
}

async function openPopupHarness(width: number, height = heightFor(width), query = '') {
  const context = await newContext(width, height)
  const page = await context.newPage()
  await page.goto(`${origin}/?x=1${query}#popup-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Popup harness' }).waitFor()
  return { page, context }
}

const logOf = (page: Page) => page.getByTestId('log').innerText()
const BACKDROP = { x: 4, y: 4 }

async function boxes(page: Page, dialog = 'dialog[open]') {
  return page.evaluate((selector) => {
    const rect = (element: Element | null) => { const r = element?.getBoundingClientRect(); return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null }
    const root = document.querySelector<HTMLElement>(selector)!
    const body = root.querySelector<HTMLElement>('.portal-modal__body')
    return {
      dialog: rect(root), close: rect(root.querySelector('[data-modal-close]')), header: rect(root.querySelector('.portal-modal__header')),
      footer: rect(root.querySelector('.portal-modal__footer')), body: rect(body),
      bodyScrolls: body ? body.scrollHeight > body.clientHeight + 1 : false,
      bodyScrollbar: body ? body.offsetWidth - body.clientWidth : 0,
      dialogScrollsItself: root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1,
      bodyOverflowX: body ? body.scrollWidth > body.clientWidth + 1 : false,
      pageOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    }
  }, dialog)
}

// ---------- Pure helper ----------

test('a backdrop hit is a position outside the dialog box', () => {
  const box = { left: 100, right: 300, top: 50, bottom: 250 }
  assert.equal(isOutsideBox(box, 150, 100), false)
  assert.equal(isOutsideBox(box, 100, 50), false)
  for (const [x, y] of [[99, 100], [301, 100], [150, 49], [150, 251]]) assert.equal(isOutsideBox(box, x, y), true)
})

// ---------- Customize Banner ----------

test('Customize Banner at every width: a fixed X, nothing clipped, no sideways overflow, a preview that fits', async () => {
  for (const width of WIDTHS) {
    for (const category of ['landscape', 'square'] as const) {
      const { page, context } = await openMarketing(width)
      if (category === 'square') await page.getByRole('tab', { name: /square/i }).click()
      await page.getByRole('button', { name: 'Customize Banner' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Customize Banner' })
      await dialog.waitFor()
      await page.locator('.mbl-dialog .mbl-preview-fit canvas').waitFor()
      await page.waitForTimeout(500)
      const b = await boxes(page)
      const label = `${width} ${category}`
      assert.ok(b.dialog && b.close && b.footer && b.body && b.header, label)
      // Inside the screen, never taller than it, and centered.
      assert.ok(b.dialog.left >= -0.5 && b.dialog.right <= b.viewport.width + 0.5 && b.dialog.top >= -0.5 && b.dialog.bottom <= b.viewport.height + 0.5, `${label} inside viewport`)
      assert.ok(Math.abs((b.dialog.left + b.dialog.right) / 2 - b.viewport.width / 2) < 2, `${label} centered`)
      assert.ok(b.dialog.width <= 1200.5, `${label} max width`)
      // The X sits at the top-right of the dialog, in the fixed header, big enough to tap.
      assert.ok(b.dialog.right - b.close.right < 24 && b.close.top - b.dialog.top < 28 && b.close.bottom <= b.header.bottom, `${label} X at top right`)
      assert.ok(Math.min(b.close.width, b.close.height) >= (width <= 640 ? 44 : 40) - 0.5, `${label} X size ${b.close.width}`)
      // Download actions stay in view in a footer; every button is a comfortable target on phones.
      assert.ok(b.footer.bottom <= b.viewport.height + 0.5 && b.footer.top >= b.header.bottom, `${label} footer in view`)
      if (width <= 640) for (const height of await dialog.locator('.portal-modal__footer .button').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))) assert.ok(height >= 44 - 0.5, `${label} footer button ${height}`)
      assert.equal(b.pageOverflowX || b.bodyOverflowX || b.dialogScrollsItself, false, `${label} overflow`)
      // The preview keeps the template's proportions and does not make the dialog tall.
      const frame = await page.locator('.mbl-dialog .mbl-preview-fit canvas').evaluate((element) => { const r = element.getBoundingClientRect(); return { width: r.width, height: r.height } })
      const ratio = category === 'landscape' ? 851 / 315 : 1
      assert.ok(Math.abs(frame.width / frame.height - ratio) / ratio < 0.02, `${label} preview ratio ${frame.width}x${frame.height}`)
      assert.ok(frame.height <= b.viewport.height * 0.58, `${label} preview height ${frame.height}`)
      assert.ok(b.dialog.height <= Math.min(b.viewport.height - 15, 820), `${label} dialog height ${b.dialog.height}`)
      // The logo choices and both downloads are still there.
      await dialog.getByRole('radio').first().waitFor({ state: 'attached' })
      await dialog.getByRole('button', { name: 'Download PNG' }).waitFor()
      await dialog.getByRole('button', { name: 'Download JPG' }).waitFor()
      if (shots && (category === 'landscape' || width === 390)) await page.screenshot({ path: join(shots, `after-customize-${category}-${width}.png`) })
      await context.close()
    }
  }
})

test('on a short screen the scrollbar is inside the content area, the header and footer stay put, and the page behind does not move', async () => {
  for (const [width, height] of [[1440, 400], [1024, 420], [768, 520], [390, 520], [375, 480]]) {
    const { page, context } = await openMarketing(width, height, '&fixture=dual')
    await page.getByRole('button', { name: 'Customize Banner' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Customize Banner' })
    await dialog.waitFor()
    await page.locator('.mbl-dialog .mbl-preview-fit canvas').waitFor()
    await page.waitForTimeout(400)
    const before = await boxes(page)
    const label = `${width}x${height}`
    assert.equal(before.bodyScrolls, true, `${label} content scrolls inside`)
    assert.equal(before.dialogScrollsItself, false, `${label} the dialog itself never scrolls`)
    assert.ok(before.dialog!.bottom <= before.viewport.height + 0.5 && before.dialog!.top >= -0.5, `${label} fits`)
    // The scrollbar belongs to the body, and the body lies inside the dialog's border.
    if (width >= 768) assert.ok(before.bodyScrollbar > 0, `${label} scrollbar inside content area`)
    assert.ok(before.body!.right <= before.dialog!.right + 0.5 && before.body!.left >= before.dialog!.left - 0.5, `${label} body inside dialog`)
    const pageTop = await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)
    await page.locator('.portal-modal__body').evaluate((element) => { element.scrollTop = element.scrollHeight })
    const after = await boxes(page)
    assert.deepEqual([after.close!.top, after.header!.bottom, after.footer!.top], [before.close!.top, before.header!.bottom, before.footer!.top], `${label} header and footer do not move`)
    assert.ok(after.footer!.bottom <= after.viewport.height + 0.5, `${label} footer visible when scrolled`)
    assert.equal(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0), pageTop, `${label} page did not scroll`)
    // A wheel over the dimmed backdrop does not scroll the page behind.
    await page.mouse.move(BACKDROP.x, BACKDROP.y)
    await page.mouse.wheel(0, 600)
    assert.equal(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0), pageTop, `${label} wheel on backdrop`)
    if (shots && (width === 1440 || width === 390)) await page.screenshot({ path: join(shots, `after-customize-short-scrolled-${width}.png`) })
    await context.close()
  }
})

test('Customize and Preview close with the backdrop, Escape or the X, and give focus back to the card button that opened them', async () => {
  for (const width of [1440, 390]) {
    const { page, context } = await openMarketing(width)
    const trigger = page.getByRole('button', { name: 'Customize Banner' }).first()
    const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? document.activeElement?.tagName)
    for (const how of ['backdrop', 'escape', 'x'] as const) {
      await trigger.click()
      const dialog = page.getByRole('dialog', { name: 'Customize Banner' })
      await dialog.waitFor()
      assert.equal(await page.evaluate(() => document.querySelector('dialog')?.matches(':modal')), true)
      if (how === 'backdrop') await page.mouse.click(BACKDROP.x, BACKDROP.y)
      else if (how === 'escape') await page.keyboard.press('Escape')
      else await dialog.getByRole('button', { name: 'Close' }).click()
      await dialog.waitFor({ state: 'detached' })
      assert.equal(await focused(), 'Customize Banner', `${width} ${how} focus returns`)
      assert.equal(await page.evaluate(() => document.body.classList.contains('has-dialog')), false)
    }
    // Pressing inside the dialog and releasing on the backdrop (selecting text) must not close it.
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: 'Customize Banner' })
    await dialog.waitFor()
    const box = (await dialog.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + 30)
    await page.mouse.down()
    await page.mouse.move(BACKDROP.x, BACKDROP.y)
    await page.mouse.up()
    await page.waitForTimeout(150)
    assert.equal(await dialog.count(), 1, `${width} drag out does not close`)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })

    // Preview -> Customize hand-off: focus still ends on the card button that started it.
    await page.locator('.mbl-card__media').first().click()
    const preview = page.getByRole('dialog').first()
    await preview.getByRole('button', { name: 'Customize Banner' }).waitFor()
    if (shots && width === 1440) await page.screenshot({ path: join(shots, 'after-preview-dialog-1440.png') })
    if (shots && width === 390) await page.screenshot({ path: join(shots, 'after-preview-dialog-390.png') })
    await preview.getByRole('button', { name: 'Customize Banner' }).click()
    await page.getByRole('dialog', { name: 'Customize Banner' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('dialog', { name: 'Customize Banner' }).waitFor({ state: 'detached' })
    const activeIsCardButton = await page.evaluate(() => { const active = document.activeElement; return active instanceof HTMLElement && active.closest('.mbl-card') != null })
    assert.equal(activeIsCardButton, true, `${width} focus returns to the card after Preview -> Customize`)
    await context.close()
  }
})

test('keyboard focus stays inside the Customize dialog in both directions, and the page behind cannot be reached', async () => {
  for (const width of [1440, 375]) {
    const { page, context } = await openMarketing(width, undefined, '&fixture=dual')
    await page.getByRole('button', { name: 'Customize Banner' }).first().click()
    await page.getByRole('dialog', { name: 'Customize Banner' }).waitFor()
    const inside = () => page.evaluate(() => document.activeElement?.closest('dialog[open]') != null)
    assert.equal(await inside(), true)
    for (let index = 0; index < 14; index += 1) { await page.keyboard.press('Tab'); assert.equal(await inside(), true, `${width} Tab ${index}`) }
    for (let index = 0; index < 14; index += 1) { await page.keyboard.press('Shift+Tab'); assert.equal(await inside(), true, `${width} Shift+Tab ${index}`) }
    // Tabbing through the controls never scrolls the dialog itself (that would push the X out of view).
    assert.equal(await page.evaluate(() => document.querySelector('dialog[open]')!.scrollTop), 0, `${width} dialog scrollTop`)
    // Visible focus ring on the X.
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle)
    assert.ok(['auto', 'solid'].includes(ring), `${width} focus ring ${ring}`)
    // Logo choice keeps working inside the new layout.
    const radios = page.getByRole('dialog').getByRole('radio')
    assert.ok((await radios.count()) >= 2)
    await radios.nth(1).check({ force: true })
    assert.equal(await radios.nth(1).isChecked(), true)
    await context.close()
  }
})

test('the dialog adds nothing that fights logo dragging: no touch-action, wheel, scroll or touch handlers on the preview', () => {
  const css = readFileSync('src/features/marketing-banners/marketing-banners.css', 'utf8')
  const dialogCss = css.slice(css.indexOf('Banner dialogs sit in the shared Portal modal'), css.indexOf('.mbl-logo-list {'))
  const modalCss = readFileSync('src/styles/modal.css', 'utf8')
  const dialogs = readFileSync('src/components/marketing-banners/BannerLibraryDialogs.tsx', 'utf8')
  for (const [name, text] of [['dialog css', dialogCss], ['modal css', modalCss]]) assert.doesNotMatch(text, /touch-action|pointer-events/, name)
  assert.doesNotMatch(dialogs, /onWheel|onScroll|onTouch|onPointer|touchAction/)
  // The preview is only wrapped in a width limiter; the canvas frame inside it is the same element as before.
  assert.match(dialogs, /<PreviewFit banner=\{banner\}( editor=\{Boolean\(selected\)\})?>\s*(\{selected \? \(\s*<BannerLogoEditor|<BannerPreviewCanvas)/)
  // A scale animation would shift the banner's measured size while it opens, and the logo editor measures it once.
  assert.doesNotMatch(modalCss, /scale\(/, 'the open animation must not scale the dialog')
  assert.doesNotMatch(dialogCss, /\.mbl-canvas-frame|\.mbl-stage/)
  // The one rule that reaches the logo editor only sets the width of its banner stage (and centers it): the stage is
  // measured live by the editor, so a different size is fine, but nothing about pointer handling or scrolling is touched.
  const stageRules = dialogCss.match(/[^{}]*\.mbl-logo-stage[^{}]*\{[^}]*\}/g) ?? []
  assert.equal(stageRules.length, 1)
  assert.match(stageRules[0]!.trim(), /^\.mbl-preview-fit--editor \.mbl-logo-stage \{ width: min\(100%, calc\(var\(--mbl-preview-max\) \* var\(--mbl-ratio, 1\.5\)\)\); margin-inline: auto; \}$/)
})

// ---------- The shared standard, on every kind of dialog ----------

test('editing popup: unsaved edits are confirmed before Escape, the X or the backdrop discard them; a clean one just closes', async () => {
  for (const width of [1440, 390]) {
    const { page, context } = await openPopupHarness(width)
    const trigger = page.getByRole('button', { name: 'Open editing popup' })
    const popup = page.getByRole('dialog', { name: 'Edit note' })
    // Clean: every way closes immediately and focus returns to the button.
    for (const how of ['backdrop', 'escape', 'x']) {
      await trigger.click()
      await popup.waitFor()
      if (how === 'backdrop') await page.mouse.click(BACKDROP.x, BACKDROP.y)
      else if (how === 'escape') await page.keyboard.press('Escape')
      else await popup.getByRole('button', { name: 'Close' }).click()
      await popup.waitFor({ state: 'detached' })
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Open editing popup', `${width} ${how} focus`)
    }
    // Dirty: each way asks first. "Keep Editing" leaves the text alone; "Discard Changes" closes.
    for (const how of ['backdrop', 'escape', 'x']) {
      await trigger.click()
      await popup.waitFor()
      await popup.getByRole('textbox', { name: 'Note' }).fill('Half-written text')
      if (how === 'backdrop') await page.mouse.click(BACKDROP.x, BACKDROP.y)
      else if (how === 'escape') await page.keyboard.press('Escape')
      else await popup.getByRole('button', { name: 'Close' }).click()
      const ask = page.getByRole('alertdialog', { name: 'Discard your changes?' })
      await ask.waitFor()
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Keep Editing', 'safe choice has focus')
      if (shots && how === 'escape') await page.screenshot({ path: join(shots, `after-unsaved-confirm-${width}.png`) })
      // The question is not dismissed by the backdrop, and its Escape closes only the question.
      await page.mouse.click(BACKDROP.x, BACKDROP.y)
      await page.waitForTimeout(150)
      assert.equal(await ask.count(), 1, `${width} ${how} destructive question ignores backdrop`)
      await page.keyboard.press('Escape')
      await ask.waitFor({ state: 'detached' })
      assert.equal(await popup.getByRole('textbox', { name: 'Note' }).inputValue(), 'Half-written text', `${width} ${how} text kept`)
      // Tab stays in the popup even though a second dialog came and went.
      assert.equal(await page.evaluate(() => document.activeElement?.closest('dialog[open]')?.getAttribute('aria-labelledby') != null), true)
      await page.keyboard.press('Escape')
      await ask.waitFor()
      await ask.getByRole('button', { name: 'Discard Changes' }).click()
      await popup.waitFor({ state: 'detached' })
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Open editing popup', `${width} ${how} focus after discard`)
    }
    assert.match(await logOf(page), /closed-standard/)
    await context.close()
  }
})

test('long popup content scrolls inside the popup with the X and Save always in view, at every width', async () => {
  for (const width of WIDTHS) {
    const { page, context } = await openPopupHarness(width, width < 768 ? 560 : 640, '&long=1')
    await page.getByRole('button', { name: 'Open editing popup' }).click()
    const popup = page.getByRole('dialog', { name: 'Edit note' })
    await popup.waitFor()
    const before = await boxes(page)
    assert.equal(before.bodyScrolls, true, `${width} scrolls`)
    assert.equal(before.dialogScrollsItself || before.pageOverflowX || before.bodyOverflowX, false, `${width} overflow`)
    assert.ok(before.body!.right <= before.dialog!.right && before.dialog!.bottom <= before.viewport.height + 0.5, `${width} inside`)
    await page.locator('.portal-modal__body').evaluate((element) => { element.scrollTop = element.scrollHeight })
    const after = await boxes(page)
    assert.deepEqual([after.close!.top, after.close!.right, after.footer!.top], [before.close!.top, before.close!.right, before.footer!.top], `${width} X and footer fixed`)
    assert.ok(after.close!.top >= 0 && after.footer!.bottom <= after.viewport.height + 0.5, `${width} in view`)
    if (shots && (width === 1440 || width === 390)) await page.screenshot({ path: join(shots, `after-long-popup-scrolled-${width}.png`) })
    await context.close()
  }
})

test('confirmations: a plain one closes on the backdrop; destructive and security ones only on Cancel, the X or Escape', async () => {
  for (const width of [1440, 390]) {
    const { page, context } = await openPopupHarness(width)
    const buttonFor = (name: string) => page.getByRole('button', { name, exact: true })
    // Plain confirmation: backdrop = cancel.
    await buttonFor('Open confirmation').click()
    const confirm = page.getByRole('alertdialog', { name: 'Send sample lead?' })
    await confirm.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Cancel', 'Cancel is focused first')
    await page.mouse.click(BACKDROP.x, BACKDROP.y)
    await confirm.waitFor({ state: 'detached' })
    assert.match(await logOf(page), /cancelled-confirm/)
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Open confirmation')

    for (const [open, name, expected] of [['Open destructive confirmation', 'Remove dealer access?', 'cancelled-destructive'], ['Open security confirmation', 'Change dealer user password?', 'cancelled-sensitive']] as const) {
      for (const how of ['escape', 'x', 'cancel']) {
        await buttonFor(open).click()
        const dialog = page.getByRole('alertdialog', { name })
        await dialog.waitFor()
        await page.mouse.click(BACKDROP.x, BACKDROP.y)
        await page.waitForTimeout(150)
        assert.equal(await dialog.count(), 1, `${width} ${name} ignores backdrop`)
        if (shots && how === 'escape') await page.screenshot({ path: join(shots, `after-${open.includes('destructive') ? 'destructive' : 'security'}-confirm-${width}.png`) })
        if (how === 'escape') await page.keyboard.press('Escape')
        else if (how === 'x') await dialog.getByRole('button', { name: 'Close' }).click()
        else await dialog.getByRole('button', { name: 'Cancel' }).click()
        await dialog.waitFor({ state: 'detached' })
        assert.equal(await page.evaluate(() => document.activeElement?.textContent), open, `${width} ${name} focus`)
      }
      assert.match(await logOf(page), new RegExp(expected))
    }
    assert.doesNotMatch(await logOf(page), /removed|continued|confirmed/, 'nothing was confirmed by accident')
    await context.close()
  }
})

test('Internal User Management: invite and user dialogs use the standard (X, Escape, backdrop, inner scroll); a typed email asks first', async () => {
  for (const width of [1440, 768, 390, 375]) {
    const { page, context } = await openPopupHarness(width)
    const trigger = page.getByRole('button', { name: 'Open internal invite' })
    const invite = page.getByRole('dialog', { name: 'Invite internal user' })
    for (const how of ['backdrop', 'escape', 'x']) {
      await trigger.click()
      await invite.waitFor()
      const box = await boxes(page)
      assert.ok(box.close!.top >= 0 && box.close!.right <= box.dialog!.right + 0.5 && box.close!.right > box.dialog!.right - 70, `${width} X top right`)
      assert.ok(box.dialog!.bottom <= box.viewport.height + 0.5 && box.dialog!.top >= -0.5, `${width} fits`)
      assert.equal(box.dialogScrollsItself || box.pageOverflowX, false, `${width} scrolls inside only`)
      if (shots && how === 'backdrop' && (width === 1440 || width === 390)) await page.screenshot({ path: join(shots, `after-internal-invite-${width}.png`) })
      if (how === 'backdrop') await page.mouse.click(BACKDROP.x, BACKDROP.y)
      else if (how === 'escape') await page.keyboard.press('Escape')
      else await invite.getByRole('button', { name: 'Close' }).click()
      await invite.waitFor({ state: 'detached' })
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Open internal invite', `${width} ${how} focus`)
    }
    // A typed email is not thrown away by a stray click.
    await trigger.click()
    await invite.getByRole('textbox', { name: /Email address/ }).fill('new.person@sample.example')
    await page.mouse.click(BACKDROP.x, BACKDROP.y)
    const ask = page.getByRole('alertdialog', { name: 'Discard your changes?' })
    await ask.waitFor()
    await ask.getByRole('button', { name: 'Keep Editing' }).click()
    await ask.waitFor({ state: 'detached' })
    assert.equal(await invite.getByRole('textbox', { name: /Email address/ }).inputValue(), 'new.person@sample.example')
    assert.equal(await invite.getByRole('combobox', { name: /Role/ }).inputValue(), 'hgi_representative', 'defaults to HGI Representative')
    await page.keyboard.press('Escape')
    await ask.waitFor()
    await ask.getByRole('button', { name: 'Discard Changes' }).click()
    await invite.waitFor({ state: 'detached' })

    const detail = page.getByRole('dialog', { name: 'Sample Representative (TEST ONLY)' })
    await page.getByRole('button', { name: 'Open internal user' }).click()
    await detail.waitFor()
    if (shots && (width === 1440 || width === 390)) await page.screenshot({ path: join(shots, `after-internal-user-${width}.png`) })
    const box = await boxes(page)
    assert.ok(box.dialog!.bottom <= box.viewport.height + 0.5 && box.close!.top >= 0, `${width} detail fits with X in view`)
    assert.equal(box.dialogScrollsItself || box.pageOverflowX, false, `${width} detail scrolls inside only`)
    await page.mouse.click(BACKDROP.x, BACKDROP.y)
    await detail.waitFor({ state: 'detached' })
    assert.doesNotMatch(await logOf(page), /invite-|role-|disable|revoke|resend/, 'nothing was sent or changed')
    assert.equal(await page.evaluate(() => document.body.classList.contains('has-dialog') || document.documentElement.style.overflow === 'hidden'), false, 'page unlocked')
    await context.close()
  }
})

test('password dialog: the backdrop never closes it, a half-typed password asks before it is discarded', async () => {
  for (const width of [1440, 375]) {
    const { page, context } = await openPopupHarness(width)
    await page.getByRole('button', { name: 'Open password dialog' }).click()
    const dialog = page.getByRole('dialog', { name: 'Set password for dealer user' })
    await dialog.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('type')), 'password', 'focus starts in the first field')
    await page.mouse.click(BACKDROP.x, BACKDROP.y)
    await page.waitForTimeout(150)
    assert.equal(await dialog.count(), 1)
    await dialog.getByLabel('New password').fill('abc')
    await page.keyboard.press('Escape')
    await page.getByRole('alertdialog', { name: 'Discard this password?' }).waitFor()
    await page.getByRole('button', { name: 'Keep Editing' }).click()
    assert.equal(await dialog.getByLabel('New password').inputValue(), 'abc')
    // Validation still works, and Set Password (in the footer) still submits the form.
    await dialog.getByRole('button', { name: 'Set Password' }).click()
    await dialog.getByText('Password must be at least 6 characters.').waitFor()
    await dialog.getByLabel('New password').fill('abcdef')
    await dialog.getByLabel('Confirm password').fill('abcdef')
    await dialog.getByRole('button', { name: 'Set Password' }).click()
    await dialog.waitFor({ state: 'detached' })
    assert.match(await logOf(page), /password-submitted/)
    await context.close()
  }
})

test('logo background preview: Escape and the X cancel it, the backdrop does not, and all three choices stay in the footer', async () => {
  for (const width of [1440, 390]) {
    const { page, context } = await openPopupHarness(width)
    await page.getByRole('button', { name: 'Open background preview' }).click()
    const dialog = page.getByRole('dialog', { name: 'Flat background removed' })
    await dialog.waitFor()
    const b = await boxes(page)
    assert.equal(b.pageOverflowX || b.bodyOverflowX || b.dialogScrollsItself, false)
    assert.ok(b.footer!.bottom <= b.viewport.height + 0.5 && b.close!.top >= 0)
    for (const name of ['Cancel', 'Keep Original', 'Accept Transparent Logo']) await dialog.getByRole('button', { name }).waitFor()
    if (shots) await page.screenshot({ path: join(shots, `after-logo-background-${width}.png`) })
    await page.mouse.click(BACKDROP.x, BACKDROP.y)
    await page.waitForTimeout(150)
    assert.equal(await dialog.count(), 1)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.match(await logOf(page), /cancelled-background/)
    await page.getByRole('button', { name: 'Open background preview' }).click()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await dialog.waitFor({ state: 'detached' })
    await context.close()
  }
})

test('contact history side sheet: X at top right, backdrop and Escape close it, focus returns, the page stays locked', async () => {
  for (const width of [1440, 375]) {
    const { page, context } = await openPopupHarness(width)
    const trigger = page.getByRole('button', { name: 'Open contact history' })
    await trigger.click()
    const sheet = page.getByRole('dialog', { name: 'Alex Sample' })
    await sheet.waitFor()
    const b = await boxes(page, 'dialog.lead-detail[open]')
    assert.ok(Math.abs(b.dialog!.right - b.viewport.width) < 1 && b.dialog!.top <= 0.5 && b.dialog!.bottom >= b.viewport.height - 0.5, `${width} docked right, full height`)
    const close = await sheet.getByRole('button', { name: 'Close lead details' }).boundingBox()
    assert.ok(close && close.y < 60 && b.dialog!.right - (close.x + close.width) < 40, `${width} X top right`)
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflowY), 'hidden')
    if (shots) await page.screenshot({ path: join(shots, `after-contact-history-${width}.png`) })
    await page.mouse.click(BACKDROP.x, width === 375 ? 4 : 400)
    if (width === 1440) {
      await sheet.waitFor({ state: 'detached' })
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Open contact history')
    } else {
      // At phone width the sheet covers the screen: there is no backdrop to hit. Escape and the X close it.
      await page.keyboard.press('Escape')
      await sheet.waitFor({ state: 'detached' })
    }
    await trigger.click()
    await sheet.waitFor()
    await sheet.getByRole('button', { name: 'Close lead details' }).click()
    await sheet.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Open contact history')
    assert.equal(await page.evaluate(() => document.body.classList.contains('has-dialog')), false)
    await context.close()
  }
})

test('stacked dialogs release the page scroll lock only when the last one closes', async () => {
  const { page, context } = await openPopupHarness(1440)
  await page.getByRole('button', { name: 'Open editing popup' }).click()
  await page.getByRole('textbox', { name: 'Note' }).fill('x')
  await page.keyboard.press('Escape')
  await page.getByRole('alertdialog').waitFor()
  assert.equal(await page.evaluate(() => document.body.classList.contains('has-dialog')), true)
  await page.getByRole('button', { name: 'Keep Editing' }).click()
  await page.getByRole('alertdialog').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.body.classList.contains('has-dialog')), true, 'still locked under the first dialog')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Discard Changes' }).click()
  await page.getByRole('dialog', { name: 'Edit note' }).waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.body.classList.contains('has-dialog')), false)
  await context.close()
})

test('the navigation drawer and notification drawer close with Escape', async () => {
  const phone = await newContext(390)
  const page = await phone.newPage()
  await page.goto(`${origin}/?path=/dashboard&tutorial=completed#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.locator('aside.sidebar.is-open').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('aside.sidebar:not(.is-open)').waitFor({ state: 'attached' })
  const bell = page.locator('.notification-bell')
  await bell.click()
  await page.locator('.notification-drawer').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.notification-drawer').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('notification-bell')), true)
  await phone.close()
})

// ---------- Welcome tutorial under the same standard ----------

test('welcome tutorial: backdrop and Escape both leave and keep the place; the X is fixed top right at every width', async () => {
  for (const width of WIDTHS) {
    const context = await newContext(width)
    const page = await context.newPage()
    await page.goto(`${origin}/?path=/dashboard&tutorial=in_progress&tutorialStep=leads#dealer-portal-harness`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Open the Dealer Portal tutorial' }).click()
    const dialog = page.getByRole('dialog', { name: 'Welcome to Your Dealer Portal!' })
    await dialog.waitFor()
    const b = await boxes(page, 'dialog.welcome-tutorial[open]')
    assert.equal(b.pageOverflowX || b.dialogScrollsItself, false, `${width}`)
    const close = await dialog.getByRole('button', { name: 'Close tutorial' }).boundingBox()
    assert.ok(close && b.dialog!.right - (close.x + close.width) < 24 && close.y - b.dialog!.top < 28, `${width} X top right`)
    assert.ok(Math.min(close!.width, close!.height) >= (width <= 640 ? 44 : 40) - 0.5, `${width} X size`)
    assert.ok(b.dialog!.bottom <= b.viewport.height + 0.5 && b.dialog!.top >= -0.5, `${width} fits`)
    await page.mouse.click(BACKDROP.x, BACKDROP.y)
    await dialog.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Open the Dealer Portal tutorial', `${width} focus returns to the ⓘ button`)
    await context.close()
  }
})

// ---------- Audit guard ----------

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

test('audit guard: every modal in the Portal goes through the shared behavior, and no new native confirm() is added', () => {
  const files = sourceFiles('src').filter((path) => !/Harness\.tsx$/.test(path))
  const showModal = files.filter((path) => /\.showModal\(/.test(readFileSync(path, 'utf8')))
  assert.deepEqual(showModal, [join('src', 'components', 'modal', 'useDialogBehavior.ts')], 'only the shared hook opens a modal dialog')
  const nativeDialogs = files.filter((path) => path.endsWith('.tsx') && /<dialog\b/.test(readFileSync(path, 'utf8'))).sort()
  assert.deepEqual(nativeDialogs, [
    join('src', 'components', 'LeadContactHistory.tsx'),
    join('src', 'components', 'PageTutorial.tsx'),
    join('src', 'components', 'WelcomeTutorial.tsx'),
    join('src', 'components', 'modal', 'ModalFrame.tsx'),
  ], 'a <dialog> element exists only in the shared frame and the special layouts (contact history, welcome tutorial, page tutorial) that use the shared hook')
  for (const path of [join('src', 'components', 'LeadContactHistory.tsx'), join('src', 'components', 'PageTutorial.tsx'), join('src', 'components', 'WelcomeTutorial.tsx')]) assert.match(readFileSync(path, 'utf8'), /useDialogBehavior/, path)
  // The only native confirm() calls left guard in-page navigation away from unsaved forms (they must answer synchronously).
  const confirms = files.filter((path) => /window\.confirm\(/.test(readFileSync(path, 'utf8'))).sort()
  assert.deepEqual(confirms, [join('src', 'pages', 'BrandingStudioPage.tsx'), join('src', 'pages', 'DealerCompanyProfilePage.tsx')])
  // Hand-written document-level scroll locks and Escape listeners for dialogs are gone.
  for (const path of ['DisableDealerDialog', 'ConfirmationModal', 'DealerPasswordModal', 'LogoBackgroundDialog'].map((name) => join('src', 'components', `${name}.tsx`))) {
    assert.doesNotMatch(readFileSync(path, 'utf8'), /addEventListener|document\.body|has-dialog|wheel/, path)
  }
})
