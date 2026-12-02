import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import playwright from 'playwright-core'

// Super Admin > Settings > Home Guard Settings: the Save Changes button must sit in the form, never over content.
// Checked in the real AdminLayout with a synthetic settings row. Every Supabase request is answered locally and no
// request ever leaves the machine; the "database" is an in-memory object, so a reload shows only what was saved.
const port = 5291
const supabase = 'https://example.supabase.co'
const widths = [1440, 1024, 768, 390, 375]
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

const initialRow = {
  id: '11111111-0000-4000-8000-000000000081', company_name: 'Home Guard Industries (TEST ONLY)', logo_url: null, logo_light_url: null,
  email: 'info@example.test', phone: '555-0100', website: 'https://example.test', address: '100 Example Avenue', city: 'Springfield',
  state: 'IN', zip: '46000', primary_color: '#0d666c', secondary_color: '#f8d30e',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
}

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
      const response = await fetch(`http://127.0.0.1:${port}/`)
      if (response.ok) return
    } catch { /* server still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(log || 'Portal dev server did not start')
}

test.before(async () => {
  await startServer()
  browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

type Backend = { row: typeof initialRow; writes: Array<{ method: string; url: string; body: Record<string, unknown> | null }>; failSaves: boolean; saveDelayMs: number }

async function open(width: number, backend: Backend) {
  const context = await browser!.newContext({ viewport: { width, height: width >= 768 ? 900 : 800 }, reducedMotion: 'reduce' })
  await context.route(`${supabase}/**`, async (route) => {
    const request = route.request()
    const url = request.url()
    const method = request.method()
    if (!/home_guard_settings/.test(url)) {
      if (method !== 'GET') backend.writes.push({ method, url, body: null })
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    }
    if (method === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(backend.row) })
    backend.writes.push({ method, url, body: request.postDataJSON() })
    if (backend.saveDelayMs) await new Promise((resolve) => setTimeout(resolve, backend.saveDelayMs))
    if (backend.failSaves) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'synthetic failure' }) })
    backend.row = { ...backend.row, ...request.postDataJSON() }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(backend.row) })
  })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/#admin-settings-harness`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.settings-form')
  return { page, context }
}

const newBackend = (overrides: Partial<Backend> = {}): Backend => ({ row: { ...initialRow }, writes: [], failSaves: false, saveDelayMs: 0, ...overrides })

test('Save Changes has no floating container: no box, border, shadow, padding or sticky/fixed position', async () => {
  for (const width of widths) {
    const { page, context } = await open(width, newBackend())
    const styles = await page.evaluate(() => {
      const area = document.querySelector('.settings-form__actions') as HTMLElement
      const css = getComputedStyle(area)
      return {
        position: css.position, background: css.backgroundColor, border: css.borderTopWidth + css.borderRightWidth + css.borderBottomWidth + css.borderLeftWidth,
        shadow: css.boxShadow, padding: css.paddingTop + css.paddingRight + css.paddingBottom + css.paddingLeft, filter: css.backdropFilter,
      }
    })
    assert.equal(styles.position, 'static', `${width}: actions area must not be sticky or fixed`)
    assert.equal(styles.background, 'rgba(0, 0, 0, 0)', `${width}: no white background`)
    assert.equal(styles.border, '0px0px0px0px', `${width}: no border`)
    assert.equal(styles.shadow, 'none', `${width}: no shadow`)
    assert.equal(styles.padding, '0px0px0px0px', `${width}: no padding`)
    assert.equal(styles.filter, 'none', `${width}: no blur layer`)
    await context.close()
  }
})

test('Save Changes never overlaps any setting at 1440, 1024, 768, 390 and 375, at every scroll position', async () => {
  for (const width of widths) {
    const { page, context } = await open(width, newBackend())
    const result = await page.evaluate(async () => {
      const main = document.querySelector('.portal-main') as HTMLElement
      const form = document.querySelector('.settings-form') as HTMLElement
      const actions = form.querySelector('.settings-form__actions') as HTMLElement
      const button = actions.querySelector('button') as HTMLButtonElement
      const content = [...form.querySelectorAll<HTMLElement>('.settings-card, .settings-card input, .settings-card label, .settings-card h2, .settings-card h3, .settings-card p')]
      const brandCard = [...form.querySelectorAll<HTMLElement>('.settings-card')].find((card) => card.textContent?.includes('Brand Colors'))!
      const brandControls = [...brandCard.querySelectorAll<HTMLElement>('input')]
      const problems: string[] = []
      const intersects = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
      const maxScroll = main.scrollHeight - main.clientHeight
      const positions = new Set<number>([0, maxScroll])
      for (let y = 0; y <= maxScroll; y += 120) positions.add(y)
      for (const y of [...positions].sort((a, b) => a - b)) {
        main.scrollTop = y
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
        const box = button.getBoundingClientRect()
        for (const element of content) {
          if (element.contains(button)) continue
          if (intersects(box, element.getBoundingClientRect())) problems.push(`scroll ${y}: button overlaps <${element.tagName.toLowerCase()}> ${element.id || element.textContent?.slice(0, 30)}`)
        }
        // Everything painted over the Brand Colors controls must be the control itself (or its own label/card), never the Save area.
        for (const control of brandControls) {
          const rect = control.getBoundingClientRect()
          const visible = rect.bottom > main.getBoundingClientRect().top && rect.top < main.getBoundingClientRect().bottom
          if (!visible) continue
          const top = document.elementFromPoint(rect.left + rect.width / 2, Math.min(Math.max(rect.top + rect.height / 2, 0), innerHeight - 1))
          if (top && actions.contains(top)) problems.push(`scroll ${y}: Save area covers a Brand Colors control`)
        }
      }
      main.scrollTop = maxScroll
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
      const box = button.getBoundingClientRect()
      const formBox = form.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return {
        problems,
        buttonVisible: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth,
        buttonReachable: hit === button,
        buttonRightGap: Math.round(formBox.right - box.right),
        buttonWidth: Math.round(box.width), formWidth: Math.round(formBox.width), buttonHeight: Math.round(box.height),
        belowLastCard: box.top >= (form.querySelector('.settings-card:last-of-type') as HTMLElement).getBoundingClientRect().bottom,
        pageOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        mainOverflowX: main.scrollWidth > main.clientWidth,
        formOverflowX: form.scrollWidth > form.clientWidth,
        background: getComputedStyle(button).backgroundColor,
      }
    })
    assert.deepEqual(result.problems, [], `${width}: Save area overlaps content`)
    assert.equal(result.buttonVisible, true, `${width}: Save Changes is on screen when scrolled to the end`)
    assert.equal(result.buttonReachable, true, `${width}: nothing covers Save Changes (notification bell, sticky bars)`)
    assert.equal(result.belowLastCard, true, `${width}: Save Changes sits below the last settings card`)
    assert.equal(result.pageOverflowX || result.mainOverflowX || result.formOverflowX, false, `${width}: no horizontal overflow`)
    assert.ok(result.buttonHeight >= 40, `${width}: comfortable touch target (${result.buttonHeight}px)`)
    if (width >= 768) assert.ok(result.buttonRightGap === 0 && result.buttonWidth < result.formWidth / 2, `${width}: right-aligned at the form edge`)
    else assert.equal(result.buttonWidth, result.formWidth, `${width}: full-width touch target on phones`)
    assert.equal(result.background, 'rgb(13, 102, 108)', `${width}: keeps the teal Save button`)
    await context.close()
  }
})

test('every setting stays visible: Company Information, Brand Colors and Logos fields are all inside the page and readable', async () => {
  for (const width of widths) {
    const { page, context } = await open(width, newBackend())
    const report = await page.evaluate(() => {
      const form = document.querySelector('.settings-form') as HTMLElement
      const names = ['Company Name', 'Email', 'Phone', 'Website', 'Address', 'City', 'State', 'ZIP', 'Primary Brand Color', 'Secondary Brand Color']
      const labels = [...form.querySelectorAll('label')].map((label) => label.textContent?.trim().replace(' *', ''))
      const hidden = [...form.querySelectorAll<HTMLElement>('input')].filter((input) => { const r = input.getBoundingClientRect(); return r.width < 20 || r.height < 20 }).map((input) => input.id || input.getAttribute('aria-label'))
      return { missing: names.filter((name) => !labels.includes(name)), hidden, headings: [...form.querySelectorAll('h2')].map((h) => h.textContent), actionCount: form.querySelectorAll('.settings-form__actions').length }
    })
    assert.deepEqual(report.missing, [], `${width}: all setting labels present`)
    assert.deepEqual(report.hidden, [], `${width}: no collapsed inputs`)
    assert.deepEqual(report.headings, ['Company Information', 'Brand Colors', 'Home Guard Logos'])
    assert.equal(report.actionCount, 1)
    await context.close()
  }
})

test('saving works: shows Saving..., a success message, keeps the typed values, and a refresh keeps them (mocked)', async () => {
  const backend = newBackend({ saveDelayMs: 400 })
  const { page, context } = await open(1440, backend)
  await page.fill('#hg-company-name', 'Home Guard Industries (TEST ONLY) Edited')
  await page.fill('#hg-phone', '555-0199')
  await page.fill('#hg-primary-color', '#112233')
  await page.fill('#hg-secondary-color', '#ffcc00')
  const save = page.getByRole('button', { name: 'Save Changes' })
  await save.click()
  await page.getByRole('button', { name: 'Saving...' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Saving...' }).isDisabled(), true, 'button is disabled while saving')
  await page.getByText('Home Guard settings saved successfully.').waitFor()
  assert.equal(await page.getByRole('status').filter({ hasText: 'saved successfully' }).count(), 1)
  assert.equal(await page.getByRole('button', { name: 'Save Changes' }).isEnabled(), true)
  // The form is not reset by saving.
  assert.equal(await page.inputValue('#hg-company-name'), 'Home Guard Industries (TEST ONLY) Edited')
  assert.equal(await page.inputValue('#hg-phone'), '555-0199')
  assert.equal(await page.inputValue('#hg-primary-color'), '#112233')
  assert.equal(await page.inputValue('#hg-email'), 'info@example.test')
  // Exactly one write, to the settings row only, with the edited values.
  assert.equal(backend.writes.length, 1)
  assert.equal(backend.writes[0].method, 'PATCH')
  assert.match(backend.writes[0].url, /home_guard_settings\?id=eq\.11111111-0000-4000-8000-000000000081/)
  assert.equal(backend.writes[0].body?.company_name, 'Home Guard Industries (TEST ONLY) Edited')
  assert.equal(backend.writes[0].body?.phone, '555-0199')
  assert.equal(backend.writes[0].body?.primary_color, '#112233')
  assert.equal(backend.writes[0].body?.secondary_color, '#ffcc00')
  // Refresh: the page loads again and shows what was saved.
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.settings-form')
  assert.equal(await page.inputValue('#hg-company-name'), 'Home Guard Industries (TEST ONLY) Edited')
  assert.equal(await page.inputValue('#hg-phone'), '555-0199')
  assert.equal(await page.inputValue('#hg-primary-color'), '#112233')
  assert.equal(await page.inputValue('#hg-secondary-color'), '#ffcc00')
  assert.equal(await page.inputValue('#hg-city'), 'Springfield')
  assert.equal(backend.writes.length, 1, 'a refresh writes nothing')
  await context.close()
})

test('the Save button works at phone width too (390): saves and shows the message without covering anything', async () => {
  const backend = newBackend()
  const { page, context } = await open(390, backend)
  await page.fill('#hg-city', 'Fort Wayne')
  const save = page.getByRole('button', { name: 'Save Changes' })
  await save.scrollIntoViewIfNeeded()
  await save.click()
  await page.getByText('Home Guard settings saved successfully.').waitFor()
  assert.equal(backend.writes.length, 1)
  assert.equal(backend.writes[0].body?.city, 'Fort Wayne')
  assert.equal(await page.inputValue('#hg-city'), 'Fort Wayne')
  await context.close()
})

test('validation and errors are unchanged: an empty company name is blocked, a failed save shows the error and keeps the form', async () => {
  const backend = newBackend()
  const { page, context } = await open(1024, backend)
  await page.fill('#hg-company-name', '')
  await page.getByRole('button', { name: 'Save Changes' }).click()
  assert.equal(await page.$eval('#hg-company-name', (input) => (input as HTMLInputElement).validity.valueMissing), true)
  assert.equal(backend.writes.length, 0, 'invalid form sends nothing')
  await page.fill('#hg-company-name', 'Edited Name')
  await page.fill('#hg-email', 'not-an-email')
  await page.getByRole('button', { name: 'Save Changes' }).click()
  assert.equal(backend.writes.length, 0, 'invalid email sends nothing')
  await page.fill('#hg-email', 'ok@example.test')
  backend.failSaves = true
  await page.getByRole('button', { name: 'Save Changes' }).click()
  await page.getByRole('alert').filter({ hasText: 'We could not save Home Guard settings' }).waitFor()
  assert.equal(await page.getByText('Home Guard settings saved successfully.').count(), 0)
  assert.equal(await page.inputValue('#hg-company-name'), 'Edited Name', 'typed values survive a failed save')
  assert.equal(await page.inputValue('#hg-email'), 'ok@example.test')
  assert.equal(await page.getByRole('button', { name: 'Save Changes' }).isEnabled(), true)
  await context.close()
})

test('only presentation changed: the Save button markup and the Supabase calls are unchanged, and the new CSS has no box or sticky position', () => {
  const source = readFileSync(new URL('../src/pages/AdminSettingsPage.tsx', import.meta.url), 'utf8')
  assert.match(source, /<div className="settings-form__actions"><button className="button button--primary" type="submit" disabled=\{isSaving\}>\{isSaving \? 'Saving\.\.\.' : 'Save Changes'\}<\/button><\/div>/)
  assert.match(source, /\.update\(\{/)
  assert.equal((source.match(/supabase\s*\.from\(/g) ?? []).length, 2, 'one read and one update, nothing new')
  const css = readFileSync(new URL('../src/App.css', import.meta.url), 'utf8')
  const rule = css.match(/\.settings-form__actions\s*\{[^}]*\}/g) ?? []
  assert.equal(rule.length, 1)
  assert.doesNotMatch(rule[0], /sticky|fixed|box-shadow|border|backdrop|background|padding/)
  assert.doesNotMatch(css, /\.settings-form__actions\s*\{\s*bottom/)
})
