import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Browser, type BrowserContext, type Page, type Route } from 'playwright-core'

// Dealer Admin vs Dealer Member access, end to end through the real App (sign-in included).
// Synthetic TEST ONLY accounts; every Supabase request is answered here, so nothing reaches a real
// project, no real account is used and no email is sent.

const port = 5268
const origin = `http://127.0.0.1:${port}`
const supabaseOrigin = 'https://example.supabase.co'
const dealerId = '22222222-2222-4222-8222-222222222222'
const otherDealerId = '33333333-3333-4333-8333-333333333333'
const userId = '11111111-1111-4111-8111-111111111111'
const email = 'casey.sample@northwind.example'
const password = 'Northwind-demo-1'
let server: ChildProcess | undefined
let browser: Browser | undefined

const dealer = {
  id: dealerId, company_name: 'Northwind Doors (TEST ONLY)', slug: 'northwind-doors', logo_url: '/appearance-preview/hgi-logo-black.webp',
  logo_light_url: null, logo_generated_light_url: null, logo_generated_light_usable: true, logo_placement: 'header', logo_display: 'single',
  primary_contact_name: 'Casey Sample', email: 'office@northwind.example', phone: '555-0100', website: 'https://northwind.example',
  address: '10 Example Street', city: 'Sample City', state: 'WA', zip: '98101', primary_color: '#0d666c', secondary_color: '#05040b',
  is_active: true, created_at: '2026-01-01T00:00:00.000Z', requested_slug: null, slug_request_status: null, slug_requested_at: null,
  heading_font_family: null, heading_font_weight: null, heading_font_size: null, body_font_family: null, body_font_weight: null, body_font_size: null,
  custom_heading_font_url: null, custom_heading_font_name: null, custom_heading_font_weight: null, custom_body_font_url: null, custom_body_font_name: null, custom_body_font_weight: null,
}

function lead(id: string, dealer: string, first: string, last: string, mail: string, createdAt: string) {
  return {
    id, submission_id: `sub-${id.slice(0, 4)}`, dealer_id: dealer, first_name: first, last_name: last, email: mail, phone: '555-0101',
    address: '1 Example Way', city: 'Sample City', state: 'WA', zip: '98101', preferred_contact_method: 'email', project_timeline: 'this month',
    comments: 'Synthetic inquiry', status: 'new', source: 'door-builder', visualizer_url: 'https://example.test/northwind-doors',
    utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null, door_configuration: null, created_at: createdAt, updated_at: createdAt,
  }
}

// The third row belongs to another dealership. RLS never returns it; the mock returns it anyway to prove the UI still hides it.
const leads = [
  lead('55555555-5555-4555-8555-555555555551', dealerId, 'Jordan', 'Sample', 'jordan.sample@example.test', '2026-11-20T15:00:00.000Z'),
  lead('55555555-5555-4555-8555-555555555552', dealerId, 'Jordan', 'Sample', 'jordan.sample@example.test', '2026-11-21T15:00:00.000Z'),
  lead('66666666-6666-4666-8666-666666666666', otherDealerId, 'Other', 'Dealership', 'other.lead@example.test', '2026-11-22T15:00:00.000Z'),
]

type Role = 'dealer_admin' | 'member' | 'hgi_admin'
type Mock = { requests: string[]; writes: string[]; recoverBodies: string[] }

function fulfill(route: Route, status: number, body: unknown) {
  return route.fulfill({
    status, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' },
    body: JSON.stringify(body),
  })
}

async function newContext(width = 1440, height = 900): Promise<BrowserContext> {
  return browser!.newContext({ viewport: { width, height }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] })
}

async function installSupabase(context: BrowserContext, role: Role): Promise<Mock> {
  const mock: Mock = { requests: [], writes: [], recoverBodies: [] }
  const user = { id: userId, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: '2026-01-02T00:00:00.000Z', app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Casey Sample' }, created_at: '2026-01-01T00:00:00.000Z' }
  await context.route(`${supabaseOrigin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' } })
    mock.requests.push(`${request.method()} ${url.pathname}`)
    const isAuth = url.pathname.startsWith('/auth/v1/')
    const isReadRpc = /\/rpc\/(is_billing_access_manager|my_dealer_portal_status|list_billing_client_accounts)$/.test(url.pathname)
    if (!isAuth && !isReadRpc && request.method() !== 'GET' && request.method() !== 'HEAD') mock.writes.push(`${request.method()} ${url.pathname}`)
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const body = JSON.parse(request.postData() || '{}') as { email?: string; password?: string }
      if (body.email !== email || body.password !== password) return fulfill(route, 400, { code: 'invalid_credentials', error_code: 'invalid_credentials', message: 'Invalid login credentials' })
      return fulfill(route, 200, { access_token: 'synthetic-access-token', refresh_token: 'synthetic-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user })
    }
    if (url.pathname === '/auth/v1/user') return fulfill(route, 200, user)
    if (url.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' })
    if (url.pathname === '/auth/v1/recover') { mock.recoverBodies.push(request.postData() ?? ''); return fulfill(route, 200, {}) }
    if (url.pathname.startsWith('/rest/v1/home_guard_admins')) return fulfill(route, 200, role === 'hgi_admin' ? [{ id: 'hgi-1', user_id: userId }] : [])
    if (url.pathname.startsWith('/rest/v1/rpc/')) return fulfill(route, 200, [])
    if (url.pathname.startsWith('/rest/v1/billing_')) return fulfill(route, 200, [])
    if (url.pathname.startsWith('/rest/v1/dealer_users')) return fulfill(route, 200, role === 'hgi_admin' ? [] : [{ dealer_id: dealerId, role }])
    if (url.pathname.startsWith('/rest/v1/dealers')) {
      const wantsObject = (request.headers().accept || '').includes('application/vnd.pgrst.object+json')
      return fulfill(route, 200, wantsObject ? dealer : [dealer])
    }
    if (url.pathname.startsWith('/rest/v1/leads')) return fulfill(route, 200, leads)
    if (url.pathname.startsWith('/rest/v1/')) return fulfill(route, 200, [])
    if (url.pathname.startsWith('/storage/v1/')) return fulfill(route, 400, { message: 'not available in tests' })
    return fulfill(route, 404, { message: 'not mocked' })
  })
  return mock
}

async function signIn(page: Page, landing: RegExp = /Welcome, Northwind Doors/) {
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await page.getByRole('heading', { name: landing }).first().waitFor()
}

async function sidebarItems(page: Page) {
  const open = page.getByRole('button', { name: 'Open navigation' })
  if (await open.isVisible()) { await open.click(); await page.locator('.sidebar.is-open').waitFor() }
  return (await page.getByRole('navigation', { name: 'Portal navigation' }).getByRole('link').allInnerTexts()).map((text) => text.trim())
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test.before(async () => {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabaseOrigin, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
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
  if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') } }
})

test('1. a Dealer Admin keeps every existing page: Dashboard, Leads, Marketing Tools, Company Profile, Branding Studio and Settings', async () => {
  const context = await newContext()
  await installSupabase(context, 'dealer_admin')
  const page = await context.newPage()
  await signIn(page)
  assert.deepEqual(await sidebarItems(page), ['Dashboard', 'Leads', 'Marketing Tools', 'Company Profile', 'Media Library', 'Settings'])
  await page.getByRole('link', { name: 'Company Profile' }).click()
  await page.getByRole('heading', { name: 'Company Profile' }).waitFor()
  assert.equal(await page.getByLabel('Company Name *').isDisabled(), false)
  await page.getByRole('link', { name: 'Customize Door Builder' }).click()
  await page.getByRole('heading', { name: 'Website Branding Studio', level: 1 }).waitFor()
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('heading', { name: 'Password' }).waitFor()
  await page.getByLabel('Current password').waitFor()
  assert.equal(await page.getByText('This page is for Dealer Admins').count(), 0)
  await context.close()
})

test('2 and 7. a Dealer Member sees only Dashboard, Leads and Marketing Tools at every screen size', async () => {
  for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [390, 844], [375, 812]]) {
    const context = await newContext(width, height)
    await installSupabase(context, 'member')
    const page = await context.newPage()
    await signIn(page)
    assert.deepEqual(await sidebarItems(page), ['Dashboard', 'Leads', 'Marketing Tools'], `${width}px`)
    for (const hidden of ['Company Profile', 'Settings', 'Website Branding Studio', 'Branding Studio', 'Media Library']) {
      assert.equal(await page.getByRole('link', { name: hidden, exact: true }).count(), 0, `${width}px ${hidden}`)
    }
    assert.ok(await overflow(page) <= 1, `${width}px horizontal overflow`)
    await context.close()
  }
})

for (const [number, path, label] of [['3', '/company', 'Company Profile'], ['4', '/company/branding', 'Branding Studio'], ['5', '/settings', 'Settings']] as const) {
  test(`${number}. a Dealer Member cannot open ${label} by URL, and nothing for it is fetched`, async () => {
    const context = await newContext()
    const mock = await installSupabase(context, 'member')
    const page = await context.newPage()
    await signIn(page)
    // Baseline: everything a member's Dashboard loads on a fresh visit.
    mock.requests.length = 0
    await page.goto(`${origin}/dashboard`, { waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: /Welcome, Northwind Doors/ }).waitFor()
    const baseline = new Set(mock.requests)
    mock.requests.length = 0
    await page.goto(`${origin}${path}`, { waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: 'This page is for Dealer Admins' }).waitFor()
    await page.getByText('Access denied').first().waitFor()
    assert.deepEqual(mock.requests.filter((request) => !baseline.has(request)), [], `${path} requested something the Dashboard does not`)
    assert.equal(await page.locator('input, select, textarea').count(), 0, `${path} renders no form controls`)
    assert.equal(await page.getByRole('button', { name: /Save|Upload|Remove|Generate|Change password/i }).count(), 0)
    assert.deepEqual(mock.writes, [])
    await page.getByRole('link', { name: 'Go to Dashboard' }).click()
    await page.getByRole('heading', { name: /Welcome, Northwind Doors/ }).waitFor()
    await context.close()
  })
}

test('6 (UI). the member Portal never sends a write while browsing every page and restricted URL', async () => {
  const context = await newContext()
  const mock = await installSupabase(context, 'member')
  const page = await context.newPage()
  await signIn(page)
  for (const path of ['/dashboard', '/leads', '/marketing', '/company', '/company/branding', '/settings', '/company/edit', '/admin', '/billing']) {
    await page.goto(`${origin}${path}`, { waitUntil: 'networkidle' })
  }
  assert.deepEqual(mock.writes, [])
  assert.equal(mock.requests.some((request) => /dealer_crm|door_builder_webhook|dealer_onboarding|dealer_user_access|home_guard_settings/.test(request)), false)
  await context.close()
})

test('7. a Dealer Member can view, search, filter and export leads, open contacts, and use Marketing Tools', async () => {
  const context = await newContext()
  const mock = await installSupabase(context, 'member')
  const page = await context.newPage()
  await signIn(page)
  await page.getByRole('link', { name: 'Leads' }).click()
  await page.getByRole('heading', { name: 'Leads', level: 1 }).waitFor()
  await page.getByRole('button', { name: 'View lead history for Jordan Sample' }).waitFor()
  await page.getByPlaceholder('Name, email, phone, or ZIP').fill('jordan')
  await page.getByRole('button', { name: 'View lead history for Jordan Sample' }).click()
  const history = page.getByRole('dialog', { name: 'Jordan Sample' })
  await history.waitFor()
  assert.equal((await history.locator('.lead-contact__summary dd').first().innerText()).trim(), '2', 'both submissions in the contact history')
  await page.getByRole('button', { name: 'Close lead details' }).click()
  await page.getByLabel('Status').selectOption({ index: 1 })
  await page.getByLabel('Status').selectOption('All')
  await page.goto(`${origin}/leads`, { waitUntil: 'networkidle' })
  for (const button of ['Export Submissions', 'Export Contacts']) {
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: button, exact: true }).click()
    const file = readFileSync((await (await download).path())!, 'utf8')
    assert.match(file, /Jordan/)
    assert.doesNotMatch(file, /Other|other\.lead/, `${button} contains only this dealership`)
  }

  await page.getByRole('link', { name: 'Marketing Tools' }).click()
  await page.getByRole('heading', { name: 'Marketing Tools', level: 1 }).waitFor()
  await page.getByRole('button', { name: 'Copy Door Builder Link' }).click()
  await page.getByText('Door Builder link copied.').waitFor()
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /northwind-doors/)
  await page.getByRole('button', { name: 'Copy Embed Code' }).click()
  await page.getByText('Embed code copied.').waitFor()
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /<a href="[^"]*northwind-doors[^"]*">/)
  await page.waitForFunction(() => !document.body.textContent?.includes('Rendering preview'))
  for (const [button, extension] of [['Download PNG', /\.png$/], ['Download JPG', /\.jpe?g$/]] as const) {
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: button }).first().click()
    assert.match((await download).suggestedFilename(), extension)
  }
  await page.getByRole('button', { name: /^Customize / }).first().click()
  await page.getByRole('dialog').waitFor()
  await page.getByText('Rendering preview…').waitFor({ state: 'hidden' })
  assert.equal(await page.getByRole('dialog').getByRole('link', { name: /Company Profile/ }).count(), 0, 'no link to the admin-only logo workflow')
  await page.keyboard.press('Escape')
  // The Visualizer URL is shown, not editable.
  assert.equal(await page.locator('.portal-main input[type="text"], .portal-main input:not([type])').count(), 0)
  assert.deepEqual(mock.writes, [])
  await context.close()
})

test('8. a Dealer Member sees only their own dealership, even if a response contained another dealer\'s lead', async () => {
  const context = await newContext()
  const mock = await installSupabase(context, 'member')
  const page = await context.newPage()
  await signIn(page)
  assert.ok(mock.requests.some((request) => request.startsWith('GET /rest/v1/leads')))
  await page.getByText('Northwind Doors (TEST ONLY)').first().waitFor()
  assert.equal(await page.getByText(/Other Dealership|other\.lead@/).count(), 0, 'dashboard')
  await page.getByRole('button', { name: /notification/i }).first().click().catch(() => undefined)
  assert.equal(await page.getByText(/Other Dealership/).count(), 0, 'notifications')
  await page.goto(`${origin}/leads`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'View lead history for Jordan Sample' }).waitFor()
  assert.equal(await page.getByText(/Other Dealership|other\.lead@/).count(), 0, 'leads')
  await page.goto(`${origin}/leads/66666666-6666-4666-8666-666666666666`, { waitUntil: 'networkidle' })
  await page.getByText('This lead could not be found, or you do not have access to it.').waitFor()
  await context.close()
})

test('9. Forgot password works from the sign-in page (mocked; no email is sent)', async () => {
  for (const width of [1440, 390]) {
    const context = await newContext(width, 900)
    const mock = await installSupabase(context, 'member')
    const page = await context.newPage()
    await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
    const forgot = page.getByRole('link', { name: 'Forgot password?' })
    assert.equal(await forgot.isVisible(), true)
    await forgot.click()
    await page.getByRole('heading', { name: 'Forgot your password?' }).waitFor()
    await page.getByLabel('Email address').fill(email)
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await page.getByText('If an account exists for that email, a password reset link has been sent.').waitFor()
    assert.equal(mock.recoverBodies.length, 1, 'one mocked reset request, answered locally')
    assert.match(mock.recoverBodies[0], /casey\.sample@northwind\.example/)
    await page.getByRole('link', { name: 'Back to sign in' }).click()
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
    await context.close()
  }
})

test('10. sign-in works on desktop and mobile: no eyebrow, password toggle, clear errors, no sideways scroll', async () => {
  for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [390, 844], [375, 812]]) {
    const context = await newContext(width, height)
    await installSupabase(context, 'dealer_admin')
    const page = await context.newPage()
    await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
    assert.equal(await page.getByText('Portal access', { exact: true }).count(), 0, 'the PORTAL ACCESS eyebrow is gone')
    await page.getByText('Home Guard Industries', { exact: true }).waitFor()
    await page.getByText('Dealer Portal', { exact: true }).waitFor()
    assert.equal(await page.getByRole('link', { name: 'Forgot password?' }).isVisible(), true)
    assert.ok(await overflow(page) <= 1, `${width}px overflow`)
    const button = await page.getByRole('button', { name: 'Sign In' }).boundingBox()
    assert.ok(button && button.height >= 44 && button.x >= 0 && button.x + button.width <= width, `${width}px Sign In button size`)

    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password', { exact: true }).fill('wrong-password')
    await page.getByRole('button', { name: 'Show password' }).click()
    assert.equal(await page.getByLabel('Password', { exact: true }).getAttribute('type'), 'text')
    await page.getByRole('button', { name: 'Hide password' }).click()
    assert.equal(await page.getByLabel('Password', { exact: true }).getAttribute('type'), 'password')
    await page.getByRole('button', { name: 'Sign In' }).click()
    await page.getByRole('alert').getByText('The email or password is incorrect.').waitFor()
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Sign In' }).click()
    await page.getByRole('heading', { name: /Welcome, Northwind Doors/ }).waitFor()
    await context.close()
  }
})

test('11. Home Guard staff keep the full admin Portal', async () => {
  const context = await newContext()
  await installSupabase(context, 'hgi_admin')
  const page = await context.newPage()
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  const nav = page.getByRole('navigation').first()
  await nav.getByRole('link', { name: 'Dealers' }).waitFor()
  for (const item of ['Dashboard', 'Dealers', 'All Leads', 'Inventory', 'Settings']) {
    assert.equal(await nav.getByRole('link', { name: item, exact: true }).count(), 1, item)
  }
  assert.equal(await page.getByText('This page is for Dealer Admins').count(), 0)
  await context.close()
})

test('the member rules live in one place and fail closed', async () => {
  const { dealerNavigation, dealerPathAllowed } = await import('../src/utils/dealerPortalNavigation.ts')
  assert.deepEqual(dealerNavigation('member').map((item) => item.label), ['Dashboard', 'Leads', 'Marketing Tools'])
  assert.deepEqual(dealerNavigation('dealer_member').map((item) => item.label), ['Dashboard', 'Leads', 'Marketing Tools'])
  assert.deepEqual(dealerNavigation(undefined).map((item) => item.label), ['Dashboard', 'Leads', 'Marketing Tools'])
  assert.deepEqual(dealerNavigation('dealer_admin').map((item) => item.label), ['Dashboard', 'Leads', 'Marketing Tools', 'Company Profile', 'Media Library', 'Settings'])
  for (const path of ['/company', '/company/', '/company/branding', '/company/branding/x', '/media', '/media/', '/settings', '/settings/']) {
    assert.equal(dealerPathAllowed('member', path), false, path)
    assert.equal(dealerPathAllowed('dealer_admin', path), true, path)
  }
  for (const path of ['/dashboard', '/leads', '/leads/abc', '/marketing', '/companyx']) assert.equal(dealerPathAllowed('member', path), true, path)
})

test('a Dealer Member without a logo is told to ask a Dealer Admin, with no link into the admin-only logo workflow', async () => {
  const context = await newContext()
  await context.route(`${supabaseOrigin}/**`, (route) => fulfill(route, 200, []))
  const page = await context.newPage()
  await page.goto(`${origin}/?role=member&fixture=empty&path=${encodeURIComponent('/marketing')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Marketing Tools', level: 1 }).waitFor()
  await page.getByRole('button', { name: /^Customize / }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Ask a Dealer Admin at your dealership to add a logo.').waitFor()
  assert.equal(await dialog.getByRole('link').count(), 0)
  await context.close()
})
