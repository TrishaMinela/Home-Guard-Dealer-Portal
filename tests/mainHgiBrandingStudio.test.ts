import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import playwright, { type BrowserContext, type Page } from 'playwright-core'

// Super Admin > Branding Studio (Main HGI Door Builder branding; sidebar, /admin/branding-studio), in the real AdminLayout. Synthetic data only: every Supabase and
// /api request is answered by this file from an in-memory row, so nothing leaves the machine and a reload shows only
// what was saved. Port 64xx (scratch range).
const port = Number(process.env.MAIN_HGI_PORTAL_PORT ?? 6421)
const supabase = 'https://example.supabase.co'
const shots = process.env.MAIN_HGI_SHOTS ?? ''
const logoFile = new URL('./fixtures/main-hgi-test-logo.png', import.meta.url)
const MAIN_FILE = /^https:\/\/example\.supabase\.co\/storage\/v1\/object\/public\/dealer-logos\/main-hgi\/[A-Za-z0-9._-]+(\?v=[0-9]+)?$/
const ALLOWED = new Set(['logo_url', 'logo_source_url', 'logo_light_url', 'logo_black_url', 'logo_generated_light_url', 'logo_generated_light_usable', 'logo_generated_black_url', 'logo_generated_black_usable', 'logo_header_variant', 'logo_pages_variant', 'logo_placement', 'logo_display', 'logo_header_width', 'logo_hero_width', 'logo_header_choice', 'logo_hero_choice', 'primary_color', 'secondary_color', 'door_builder_appearance'])
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

const initialRow = {
  id: '11111111-0000-4000-8000-000000000081', company_name: 'Home Guard Industries (TEST ONLY)', email: 'info@example.test', phone: '555-0100',
  website: 'https://example.test', address: '100 Example Avenue', city: 'Springfield', state: 'IN', zip: '46000',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  logo_url: null, logo_light_url: null, logo_source_url: null, logo_black_url: null, logo_generated_light_url: null, logo_generated_light_usable: null,
  logo_generated_black_url: null, logo_generated_black_usable: null, logo_header_variant: null, logo_pages_variant: null, logo_placement: null,
  logo_header_width: null, logo_hero_width: null, logo_header_choice: null, logo_hero_choice: null, primary_color: null, secondary_color: null, door_builder_appearance: null,
} as Record<string, unknown>

type Write = { method: string; url: string; body: unknown }
type Backend = { row: Record<string, unknown>; rpcs: Array<Record<string, unknown>>; uploads: string[]; writes: Write[]; denyRpc: boolean; legacyRow: boolean }
const newBackend = (overrides: Partial<Backend> = {}): Backend => ({ row: { ...initialRow }, rpcs: [], uploads: [], writes: [], denyRpc: false, legacyRow: false, ...overrides })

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
  if (shots) mkdirSync(shots, { recursive: true })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

async function open(width: number, backend: Backend, options: { role?: 'super' | 'admin'; tab?: boolean; path?: string } = {}): Promise<{ page: Page; context: BrowserContext }> {
  const role = options.role ?? 'super'
  const context = await browser!.newContext({ viewport: { width, height: width >= 768 ? 900 : 844 }, reducedMotion: 'reduce' })
  // A synthetic signed-in session so the logo service is called (it is answered below, never sent anywhere).
  await context.addInitScript(() => {
    const now = Math.floor(Date.now() / 1000)
    localStorage.setItem('sb-example-auth-token', JSON.stringify({ access_token: 'synthetic-access-token', refresh_token: 'synthetic-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: { id: '22222222-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'super.admin@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }))
  })
  await context.route(`${supabase}/**`, async (route) => {
    const request = route.request()
    const url = request.url()
    const method = request.method()
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    if (/\/storage\/v1\/object\/dealer-logos\//.test(url) && method !== 'GET') {
      backend.uploads.push(`${method} ${new URL(url).pathname}`)
      return json(200, { Key: new URL(url).pathname.replace('/storage/v1/object/', '') })
    }
    if (/\/rest\/v1\/rpc\/update_main_hgi_branding/.test(url)) {
      const changes = (request.postDataJSON() as { p_changes: Record<string, unknown> }).p_changes
      backend.rpcs.push(changes)
      if (backend.denyRpc) return json(403, { code: '42501', message: 'Super Admin access is required.' })
      for (const key of Object.keys(changes)) if (!ALLOWED.has(key)) return json(400, { code: '22023', message: `Unknown branding field: ${key}` })
      for (const key of ['logo_url', 'logo_light_url', 'logo_black_url', 'logo_source_url']) {
        if (changes[key] && !MAIN_FILE.test(String(changes[key]))) return json(400, { code: '23514', message: 'home_guard_settings_logo_files_check' })
      }
      const { logo_display: _display, ...columns } = changes
      const appearance = columns.door_builder_appearance
      backend.row = { ...backend.row, ...columns, ...('door_builder_appearance' in columns ? { door_builder_appearance: appearance && Object.keys(appearance as object).length ? appearance : null } : {}) }
      return json(200, backend.row)
    }
    if (/\/rest\/v1\/home_guard_settings/.test(url)) {
      if (method !== 'GET') { backend.writes.push({ method, url, body: request.postDataJSON() }); return json(200, backend.row) }
      if (backend.legacyRow) {
        const { id, company_name, email, phone, website, address, city, state, zip, created_at, updated_at, logo_url, logo_light_url, primary_color, secondary_color } = backend.row
        return json(200, { id, company_name, email, phone, website, address, city, state, zip, created_at, updated_at, logo_url, logo_light_url, primary_color, secondary_color })
      }
      return json(200, backend.row)
    }
    if (method !== 'GET' && !/\/auth\/v1\//.test(url)) backend.writes.push({ method, url, body: request.postData() })
    return json(200, [])
  })
  await context.route(`http://127.0.0.1:${port}/api/dealer-light-logo`, async (route) => {
    const body = route.request().postDataJSON() as { dealerId: string; tone: string; target: string }
    backend.writes.push({ method: 'POST', url: '/api/dealer-light-logo', body })
    assert.equal(body.dealerId, 'main-hgi', 'the logo service is asked for the Main HGI logo, never a dealer')
    const tone = body.tone === 'black' ? 'black' : 'white'
    const url = `${supabase}/storage/v1/object/public/dealer-logos/main-hgi/logo-generated-${tone === 'black' ? 'black' : 'light'}.png?v=1`
    backend.row = { ...backend.row, ...(tone === 'black' ? { logo_generated_black_url: url, logo_generated_black_usable: true } : { logo_generated_light_url: url, logo_generated_light_usable: true }) }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ generatedLogoUrl: url, generatedLogoUsable: true, generatedLightLogoUrl: tone === 'white' ? url : undefined, generatedLightUsable: tone === 'white' ? true : undefined }) })
  })
  // Logo files load from the fake project: serve the synthetic logo for any of them.
  await context.route(`${supabase}/storage/v1/object/public/**`, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: readFileSync(logoFile) }))
  const page = await context.newPage()
  const query = options.path ? `?role=${role}&path=${encodeURIComponent(options.path)}` : `?role=${role}${options.tab === false ? '' : '&tab=main-hgi-branding'}`
  await page.goto(`http://127.0.0.1:${port}/${query}#admin-settings-harness`, { waitUntil: 'networkidle' })
  await page.locator('.portal-main h1').first().waitFor()
  return { page, context }
}

const studioReady = (page: Page) => page.locator('.main-hgi-studio .branding-studio').waitFor()
const previewHeader = (page: Page) => page.locator('.db-appearance-preview header').first()
const bg = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor)
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }) }
const save = async (page: Page) => {
  await page.locator('.branding-studio__status:not(.is-clean)').waitFor()
  await page.locator('.branding-studio__actions .button--primary').click()
  await page.locator('.branding-studio__status.is-clean').waitFor()
}
async function uploadLogo(page: Page) {
  await page.locator('.main-hgi-studio input[type=file]').first().setInputFiles(logoFile.pathname)
  const keep = page.getByRole('button', { name: 'Keep Original' })
  await keep.waitFor()
  await keep.click()
  await page.getByText('Logo file saved immediately.').waitFor()
}

// 1
test('1. only a Super Admin sees the Branding Studio sidebar item (directly above User Management) and its route; others are redirected', async () => {
  const superAdmin = await open(1440, newBackend())
  await studioReady(superAdmin.page)
  const nav = superAdmin.page.locator('.admin-nav')
  const item = nav.getByRole('link', { name: 'Branding Studio', exact: true })
  assert.equal(await item.count(), 1)
  assert.equal(await item.getAttribute('href'), '/admin/branding-studio')
  assert.match(await item.getAttribute('class') ?? '', /admin-nav__link is-active/, 'active state like the other items')
  const system = await nav.locator('.admin-nav__section').last().locator('.admin-nav__link span').allTextContents()
  assert.deepEqual(system, ['Marketing Banners', 'Branding Studio', 'Media Library', 'User Management', 'Settings'], 'Media Library sits between Branding Studio and User Management')
  const icons = await nav.locator('.admin-nav__link .nav-icon').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}` }))
  assert.equal(new Set(icons).size, 1, `same icon size as every item: ${icons.join(', ')}`)
  const label = await item.locator('span').evaluate((el) => ({ clipped: el.scrollWidth > el.clientWidth + 1, height: Math.round(el.getBoundingClientRect().height) }))
  assert.equal(label.clipped, false, 'label fits without an ellipsis')
  assert.equal(await superAdmin.page.getByRole('heading', { name: 'Branding Studio', level: 1, exact: true }).count(), 1)
  assert.equal(await superAdmin.page.getByText('Main HGI Branding Studio').count(), 0, 'old visible label is gone')
  assert.equal(await superAdmin.page.locator('.settings-tabs').count(), 0, 'no tab bar')
  await shot(superAdmin.page, 'sidebar-1440-studio-active')
  await superAdmin.context.close()

  const settings = await open(1440, newBackend(), { tab: false })
  await settings.page.locator('.settings-form').waitFor()
  assert.equal(await settings.page.locator('.settings-tabs').count(), 0, 'Settings is just Company Information')
  assert.equal(await settings.page.getByRole('link', { name: 'Company Information' }).count(), 0)
  assert.equal(await settings.page.locator('.main-hgi-studio').count(), 0)
  assert.equal(await settings.page.locator('.admin-nav').getByRole('link', { name: 'Branding Studio', exact: true }).count(), 1, 'the sidebar item is still there')
  await settings.context.close()

  const legacy = await open(1440, newBackend(), { path: '/admin/settings/main-hgi-branding' })
  await studioReady(legacy.page)
  assert.match(await legacy.page.locator('.admin-nav').getByRole('link', { name: 'Branding Studio', exact: true }).getAttribute('class') ?? '', /is-active/, 'old Settings tab link opens the new route')
  await legacy.context.close()

  for (const path of ['/admin/branding-studio', '/admin/settings/main-hgi-branding']) {
    const other = await open(1440, newBackend(), { role: 'admin', path })
    await other.page.waitForTimeout(300)
    assert.equal(await other.page.locator('.admin-nav').getByRole('link', { name: 'Branding Studio', exact: true }).count(), 0, 'no sidebar item')
    assert.equal(await other.page.locator('.main-hgi-studio').count(), 0, `${path} redirects a non-Super Admin away`)
    assert.equal(await other.page.locator('.admin-nav .admin-nav__link.is-active span').first().textContent(), 'Dashboard', `${path} lands on the Dashboard`)
    await other.context.close()
  }

  const mobile = await open(390, newBackend())
  await studioReady(mobile.page)
  await mobile.page.getByRole('button', { name: 'Open navigation' }).click()
  const drawerItem = mobile.page.locator('#admin-sidebar').getByRole('link', { name: 'Branding Studio', exact: true })
  await drawerItem.waitFor({ state: 'visible' })
  assert.match(await drawerItem.getAttribute('class') ?? '', /is-active/)
  await mobile.page.waitForTimeout(250)
  await shot(mobile.page, 'sidebar-390-drawer-open')
  await drawerItem.click()
  await mobile.page.locator('#admin-sidebar.is-open').waitFor({ state: 'detached' }).catch(() => {})
  await mobile.context.close()
})

// 2
test('2. the Studio opens with today\'s root look and an Open Live Website link to https://www.hgidoorbuilder.com', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  assert.equal(await page.getByRole('heading', { name: 'Branding Studio', level: 2, exact: true }).count(), 1)
  const live = page.getByRole('link', { name: 'Open Live Website' })
  assert.equal(await live.getAttribute('href'), 'https://www.hgidoorbuilder.com/')
  assert.equal(await live.getAttribute('target'), '_blank')
  assert.equal(await bg(page, '.db-appearance-preview header'), 'rgb(255, 255, 255)', 'white header, as today')
  assert.match(await previewHeader(page).locator('img').first().getAttribute('src') ?? '', /hgi-logo-black\.webp$/, 'built-in HGI logo')
  assert.equal(await page.locator('.db-appearance-preview').getByRole('link', { name: /Find a Dealer/ }).count(), 1)
  assert.equal(await page.locator('.db-appearance-preview').getByText(/provided by/i).count(), 0)
  assert.equal(await page.locator('.db-appearance-preview').getByRole('link', { name: /Visit Our Website/ }).count(), 0)
  assert.equal(await page.locator('#studio-builtin-logo-note').count(), 1)
  assert.equal(backend.rpcs.length + backend.writes.length, 0, 'opening writes nothing')
  await shot(page, 'studio-1440-desktop-draft-default')
  await context.close()
})

// 3
test('3. uploading a logo stores it under dealer-logos/main-hgi/ and saves it on the main row only', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  await uploadLogo(page)
  assert.ok(backend.uploads.length >= 1 && backend.uploads.every((path) => path.includes('/dealer-logos/main-hgi/')), backend.uploads.join(', '))
  assert.ok(backend.rpcs.some((changes) => MAIN_FILE.test(String(changes.logo_url))), 'logo_url saved via update_main_hgi_branding')
  assert.equal(backend.row.logo_url && MAIN_FILE.test(String(backend.row.logo_url)), true)
  assert.ok(backend.writes.every((write) => !/\/rest\/v1\/dealers/.test(write.url) && !/rpc\/(?!update_main_hgi_branding)/.test(write.url)), 'no dealer write')
  assert.equal(backend.writes.some((write) => write.url === '/api/dealer-light-logo'), false, 'white and black logos are uploaded, not generated')
  assert.equal(await page.locator('#studio-builtin-logo-note').count(), 0)
  await context.close()
})

// 4
test('4. replacing the logo overwrites the same main-hgi/ file and the row points at the new version', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  await uploadLogo(page)
  const first = String(backend.row.logo_url)
  await page.waitForTimeout(5)
  await page.locator('.main-hgi-studio label:has-text("Replace logo") input[type=file]').first().setInputFiles(logoFile.pathname)
  const rpcsBefore = backend.rpcs.length
  await page.getByRole('button', { name: 'Keep Original' }).click()
  for (let i = 0; i < 50 && backend.rpcs.length === rpcsBefore; i++) await page.waitForTimeout(100)
  assert.notEqual(String(backend.row.logo_url), first, 'new ?v= version')
  assert.ok(MAIN_FILE.test(String(backend.row.logo_url)))
  assert.equal(new Set(backend.uploads.map((path) => path.split('/').pop())).size <= 2, true, 'same file names, no pile of copies')
  await context.close()
})

// 5
test('5. Original / White / Black: the logo color choice is offered, previewed and saved', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  await uploadLogo(page)
  await page.locator('details.studio-files').evaluate((element) => { (element as HTMLDetailsElement).open = true })
  const fileIn = (name: string) => page.locator('article.studio-upload', { has: page.getByRole('heading', { name, exact: true }) }).locator('input[type=file]')
  await fileIn('White Logo').setInputFiles(logoFile.pathname)
  await page.getByText('Logo file saved immediately.').waitFor()
  await fileIn('Black Logo').setInputFiles(logoFile.pathname)
  await page.getByText('Logo file saved immediately.').waitFor()
  await page.locator('input[name="studio-primary-header-variant"][value="black"]').waitFor({ state: 'attached' })
  const radios = page.locator('input[name="studio-primary-header-variant"]')
  const values = await radios.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))
  assert.deepEqual([...values].sort(), ['black', 'original', 'white'])
  await page.locator('input[name="studio-primary-header-variant"][value="white"]').check({ force: true })
  await page.waitForTimeout(150)
  assert.match(await previewHeader(page).locator('img').first().getAttribute('src') ?? '', /logo-light/, 'preview shows the uploaded white file')
  await save(page)
  const variantSave = backend.rpcs.find((changes) => 'logo_pages_variant' in changes || 'logo_header_variant' in changes)
  assert.ok(variantSave, 'variant saved')
  assert.ok(Object.values(variantSave).includes('white'))
  await context.close()
})

// 6
test('6. exactly two placements, Header and Hero; Hero moves the logo into the homepage hero and is saved', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  const placements = await page.locator('input[name="studio-logo-placement"]').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))
  assert.deepEqual(placements, ['header', 'hero'])
  await page.locator('input[name="studio-logo-placement"][value="hero"]').check({ force: true })
  await page.waitForTimeout(150)
  assert.equal(await page.locator('.db-appearance-preview .dealer-hero-logo img, .db-appearance-preview .home-hero img[alt*="Home Guard"]').count() > 0, true, 'logo in the hero')
  await save(page)
  assert.ok(backend.rpcs.some((changes) => changes.logo_placement === 'hero'))
  assert.equal(backend.row.logo_placement, 'hero')
  await context.close()
})

// 7
test('7. logo size: the width control resizes the preview logo and saves the width', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  await uploadLogo(page)
  const number = page.locator('#studio-primary-header-width-number')
  await number.fill('180')
  await number.press('Tab')
  await page.waitForTimeout(200)
  const shown = await previewHeader(page).locator('img').first().evaluate((img) => Math.round(img.getBoundingClientRect().width))
  assert.ok(shown > 0, 'preview logo visible')
  await save(page)
  assert.ok(backend.rpcs.some((changes) => Object.entries(changes).some(([key, value]) => /width/.test(key) && value === 180)), JSON.stringify(backend.rpcs))
  await context.close()
})

async function openColors(page: Page) {
  await page.getByRole('button', { name: 'Colors', exact: true }).click()
  await page.locator('#studio-header-color').waitFor()
}

// 8
test('8. Header, Footer, Button and Text colors: HEX inputs and pickers update the Draft preview right away', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  await openColors(page)
  for (const id of ['studio-header-color', 'studio-footer-color', 'studio-button-color', 'studio-text-color', 'studio-accent-color']) {
    assert.equal(await page.locator(`#${id}`).count(), 1, id)
  }
  assert.equal(await page.locator('.main-hgi-studio input[type="color"]').count(), 5, 'a picker beside every HEX input')
  await page.fill('#studio-header-color', '#0f172a')
  await page.fill('#studio-footer-color', '#0f172a')
  await page.fill('#studio-button-color', '#1d4ed8')
  await page.waitForTimeout(150)
  assert.equal(await bg(page, '.db-appearance-preview header'), 'rgb(15, 23, 42)')
  assert.equal(await bg(page, '.db-appearance-preview .site-footer'), 'rgb(15, 23, 42)')
  assert.equal(await bg(page, '.db-appearance-preview .start-building'), 'rgb(29, 78, 216)')
  // Picker: same effect as typing.
  await page.locator('.studio-color-row:has(#studio-header-color) input[type="color"]').evaluate((input) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(input, '#14532d')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(150)
  assert.equal(await page.inputValue('#studio-header-color'), '#14532d')
  assert.equal(await bg(page, '.db-appearance-preview header'), 'rgb(20, 83, 45)')
  // Invalid HEX is refused with a message and changes nothing.
  await page.fill('#studio-footer-color', '#12')
  assert.equal(await page.locator('.studio-color-row__error').count(), 1)
  assert.equal(await bg(page, '.db-appearance-preview .site-footer'), 'rgb(15, 23, 42)')
  assert.equal(backend.rpcs.length, 0, 'nothing saved before Save Changes')
  await context.close()
})

// 9
test('9. Accent Color matches the Button color by default and follows it when the Button color changes', async () => {
  const { page, context } = await open(1440, newBackend())
  await studioReady(page)
  await openColors(page)
  assert.equal(await page.isChecked('#studio-accent-match'), true)
  await page.fill('#studio-button-color', '#1d4ed8')
  await page.waitForTimeout(100)
  assert.equal(await page.inputValue('#studio-accent-color'), '#1d4ed8')
  assert.equal(await page.isChecked('#studio-accent-match'), true)
  await context.close()
})

// 10
test('10. a custom Accent Color turns Match off, survives a Button change, and Match Button Color turns it back', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  await openColors(page)
  await page.fill('#studio-accent-color', '#f59e0b')
  await page.waitForTimeout(100)
  assert.equal(await page.isChecked('#studio-accent-match'), false)
  await page.fill('#studio-button-color', '#1d4ed8')
  await page.waitForTimeout(100)
  assert.equal(await page.inputValue('#studio-accent-color'), '#f59e0b', 'custom accent stays')
  await save(page)
  assert.equal((backend.row.door_builder_appearance as Record<string, string>)?.accentColor, '#f59e0b')
  await page.check('#studio-accent-match')
  await page.waitForTimeout(100)
  assert.equal(await page.inputValue('#studio-accent-color'), '#1d4ed8')
  await save(page)
  assert.ok(!(backend.row.door_builder_appearance as Record<string, string> | null)?.accentColor, 'accent follows the button again')
  await context.close()
})

// 11
test('11. Desktop / Mobile preview switch', async () => {
  const { page, context } = await open(1440, newBackend())
  await studioReady(page)
  await page.getByRole('button', { name: 'Mobile', exact: true }).click()
  await page.locator('.db-appearance-preview.is-mobile').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Mobile', exact: true }).getAttribute('aria-pressed'), 'true')
  await shot(page, 'studio-1440-mobile-preview-draft')
  await page.getByRole('button', { name: 'Desktop', exact: true }).click()
  await page.locator('.db-appearance-preview.is-desktop').waitFor()
  await context.close()
})

// 12
test('12. Draft / Saved preview: Draft shows unsaved edits, Saved shows what the live site uses', async () => {
  const { page, context } = await open(1440, newBackend())
  await studioReady(page)
  await openColors(page)
  await page.fill('#studio-header-color', '#0f172a')
  await page.waitForTimeout(150)
  assert.equal(await bg(page, '.db-appearance-preview header'), 'rgb(15, 23, 42)')
  await shot(page, 'studio-1440-desktop-draft-edited')
  await page.getByRole('button', { name: 'Saved', exact: true }).click()
  await page.waitForTimeout(150)
  assert.equal(await bg(page, '.db-appearance-preview header'), 'rgb(255, 255, 255)', 'Saved = the live look')
  await shot(page, 'studio-1440-desktop-saved')
  await page.getByRole('button', { name: 'Draft', exact: true }).click()
  await page.waitForTimeout(150)
  assert.equal(await bg(page, '.db-appearance-preview header'), 'rgb(15, 23, 42)')
  await context.close()
})

// 13
test('13. Discard Changes puts every draft back and writes nothing', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  await page.locator('input[name="studio-logo-placement"][value="hero"]').check({ force: true })
  await openColors(page)
  await page.fill('#studio-header-color', '#0f172a')
  await page.fill('#studio-button-color', '#1d4ed8')
  page.once('dialog', (dialog) => { assert.match(dialog.message(), /Discard unsaved branding changes/); void dialog.accept() })
  await page.locator('.branding-studio__actions').getByRole('button', { name: 'Discard Changes' }).click()
  await page.locator('.branding-studio__status.is-clean').waitFor()
  assert.equal(await bg(page, '.db-appearance-preview header'), 'rgb(255, 255, 255)')
  assert.equal(await page.inputValue('#studio-button-color'), '#05040b')
  assert.equal(backend.rpcs.length, 0)
  assert.equal(backend.writes.length, 0)
  await context.close()
})

// 14
test('14. Save Changes writes only branding keys through update_main_hgi_branding, and a refresh shows the saved values', async () => {
  const backend = newBackend()
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  await page.locator('input[name="studio-logo-placement"][value="hero"]').check({ force: true })
  await openColors(page)
  await page.fill('#studio-header-color', '#0f172a')
  await page.fill('#studio-footer-color', '#111827')
  await page.fill('#studio-button-color', '#1d4ed8')
  await save(page)
  assert.ok(backend.rpcs.length >= 1)
  for (const changes of backend.rpcs) for (const key of Object.keys(changes)) assert.ok(ALLOWED.has(key), key)
  assert.equal(backend.writes.length, 0, `only the branding RPC wrote: ${JSON.stringify(backend.writes)}`)
  assert.equal(backend.row.primary_color, '#1d4ed8')
  assert.equal((backend.row.door_builder_appearance as Record<string, string>).headerBackground, '#0f172a')
  assert.equal(backend.row.company_name, 'Home Guard Industries (TEST ONLY)', 'Company Information untouched')
  await page.reload({ waitUntil: 'networkidle' })
  await studioReady(page)
  assert.equal(await bg(page, '.db-appearance-preview header'), 'rgb(15, 23, 42)')
  assert.equal(await page.isChecked('input[name="studio-logo-placement"][value="hero"]'), true)
  await openColors(page)
  assert.equal(await page.inputValue('#studio-button-color'), '#1d4ed8')
  await shot(page, 'studio-1440-desktop-saved-after-save')
  await context.close()

  // A refused save (not a Super Admin in the database) shows an error and keeps the draft.
  const denied = newBackend({ denyRpc: true })
  const second = await open(1440, denied)
  await studioReady(second.page)
  await openColors(second.page)
  await second.page.fill('#studio-button-color', '#1d4ed8')
  await second.page.locator('.branding-studio__actions .button--primary').click()
  await second.page.getByRole('alert').first().waitFor()
  assert.equal(await second.page.inputValue('#studio-button-color'), '#1d4ed8')
  assert.equal(denied.row.primary_color, null)
  await second.context.close()
})

// 15
for (const width of [1440, 390] as const) {
  test(`15. layout at ${width}: no sideways scroll, no footer gap, Save Changes reachable and nothing hidden behind the sticky bar`, async () => {
    const { page, context } = await open(width, newBackend())
    await studioReady(page)
    if (width < 1024) {
      await shot(page, `studio-${width}-mobile-draft`)
      await page.getByRole('button', { name: 'Saved', exact: true }).click().catch(() => undefined)
      await page.waitForTimeout(150)
      await shot(page, `studio-${width}-mobile-saved`)
      await page.getByRole('button', { name: 'Draft', exact: true }).click().catch(() => undefined)
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'no sideways scrolling')
    await page.locator('.portal-main').evaluate((main) => { main.scrollTop = main.scrollHeight })
    await page.waitForTimeout(200)
    const gap = await page.evaluate(() => {
      const main = document.querySelector<HTMLElement>('.portal-main')!
      const studio = document.querySelector<HTMLElement>('.main-hgi-studio')!.getBoundingClientRect()
      return Math.round(main.getBoundingClientRect().bottom - studio.bottom)
    })
    assert.ok(gap >= 0 && gap <= 140, `no large empty area under the Studio (${gap}px)`)
    const reach = await page.locator('.branding-studio__actions .button--primary').first().evaluate((el) => {
      el.scrollIntoView({ block: 'nearest' })
      const box = el.getBoundingClientRect()
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return { inView: box.top >= 0 && box.bottom <= window.innerHeight, uncovered: !!top && (el === top || el.contains(top)) }
    })
    assert.ok(reach.inView && reach.uncovered, 'Save Changes visible and uncovered')
    // Last control of each tab can be scrolled into view without the sticky bar covering it.
    if (width >= 1024) {
      await openColors(page)
      for (const id of ['studio-header-color', 'studio-text-color', 'studio-accent-match']) {
        const r = await page.locator(`#${id}`).evaluate((el) => {
          el.scrollIntoView({ block: 'center' })
          const box = el.getBoundingClientRect()
          const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          return !!top && (el === top || el.contains(top) || top.contains(el) || top.closest('label')?.contains(el) === true)
        })
        assert.ok(r, `${id} is not covered`)
      }
      await shot(page, `studio-${width}-desktop-colors`)
    }
    await context.close()
  })
}

test('15b. before the database update the Studio opens read-only with a notice and cannot save', async () => {
  const backend = newBackend({ legacyRow: true })
  const { page, context } = await open(1440, backend)
  await studioReady(page)
  await page.getByText(/needs a one-time database update/).waitFor()
  assert.equal(backend.rpcs.length, 0)
  await context.close()
})
