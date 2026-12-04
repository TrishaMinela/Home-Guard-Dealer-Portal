import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Browser, type Page, type Route } from 'playwright-core'

// Expired / used / invalid invitation pages and the fresh-invitation setup, in a real browser.
// The Supabase API is a local mock with synthetic people. No email is sent and nothing real is touched.

const port = Number(process.env.EXPIRED_INVITE_TEST_PORT ?? 6811)
const origin = `http://127.0.0.1:${port}`
const supabaseOrigin = 'https://example.supabase.co'
const shots = process.env.EXPIRED_INVITE_SHOTS ?? '/workspace/invites24/shots'
const userId = '11111111-1111-4111-8111-111111111111'
const dealerId = '22222222-2222-4222-8222-222222222222'
const email = 'new.person@northwind.example'
const expiredHash = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
const freshHash = '#access_token=test-access-token&refresh_token=test-refresh-token&expires_in=3600&token_type=bearer&type=invite'
let server: ChildProcess | undefined
let browser: Browser | undefined
const sizes = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } }

test.before(async () => {
  mkdirSync(shots, { recursive: true })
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
  browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' }
function fulfill(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: 'application/json', headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}
const userRecord = () => ({
  id: userId, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: '2026-12-04T12:00:00.000Z',
  app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Sample Person' }, created_at: '2026-12-03T12:00:00.000Z',
})

async function mockSupabase(page: Page) {
  const calls: string[] = []
  await page.route(`${supabaseOrigin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    calls.push(`${request.method()} ${url.pathname}`)
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (url.pathname === '/auth/v1/user') return fulfill(route, 200, request.method() === 'GET' ? userRecord() : { user: userRecord() })
    if (url.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: cors, body: '' })
    if (url.pathname.startsWith('/rest/v1/dealer_users')) return fulfill(route, 200, [{ dealer_id: dealerId, role: 'dealer_member' }])
    if (url.pathname.startsWith('/rest/v1/')) return fulfill(route, 200, [])
    return fulfill(route, 404, { message: 'not mocked' })
  })
  return calls
}

async function open(url: string, size: keyof typeof sizes) {
  const page = await browser!.newPage({ viewport: sizes[size] })
  const calls = await mockSupabase(page)
  await page.goto(url, { waitUntil: 'networkidle' })
  return { page, calls }
}

async function noSideScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.ok(overflow <= 0, `page scrolls sideways by ${overflow}px`)
}

for (const size of ['desktop', 'mobile'] as const) {
  test(`expired invitation page at ${size}: exact copy, two actions, no Forgot Password`, async () => {
    const { page } = await open(`${origin}/auth/invite${expiredHash}`, size)
    await page.getByRole('heading', { name: 'Your invitation has expired' }).waitFor()
    await page.getByText('Your Home Guard Dealer Portal invitation is no longer valid. Invitation links expire 24 hours after they are sent.').waitFor()
    await page.getByText('Please contact the Home Guard representative or dealer administrator who invited you to request a new invitation.').waitFor()
    await page.getByText('Your invitation is still pending. Your administrator can send you a new link without creating another account.').waitFor()
    await page.getByText('Home Guard Industries').first().waitFor()
    const contact = page.getByRole('link', { name: 'Contact Your HGI Representative' })
    assert.match(String(await contact.getAttribute('href')), /^mailto:getintouch@homeguardindustries\.com\?subject=/)
    assert.equal(await page.getByRole('link', { name: 'Return to Portal Sign In' }).getAttribute('href'), '/')
    assert.equal(await page.locator('a[href*="forgot-password"]').count(), 0)
    assert.equal(await page.getByText('Request a new link').count(), 0)
    // The error hash is gone from the address bar and nothing redirects to password reset.
    await page.waitForTimeout(800)
    const now = new URL(page.url())
    assert.equal(now.pathname, '/auth/invite')
    assert.equal(now.hash, '')
    assert.equal(now.search, '?invite_status=expired')
    await noSideScroll(page)
    await page.screenshot({ path: `${shots}/expired-${size}.png`, fullPage: true })
    await page.close()
  })

  test(`used and invalid invitation pages at ${size}`, async () => {
    const used = await open(`${origin}/auth/invite#error=access_denied&error_description=This+link+was+already+used`, size)
    await used.page.getByRole('heading', { name: 'This invitation link has already been used' }).waitFor()
    await used.page.getByRole('link', { name: 'Contact Your HGI Representative' }).waitFor()
    await used.page.getByRole('link', { name: 'Return to Portal Sign In' }).waitFor()
    assert.equal(await used.page.locator('a[href*="forgot-password"]').count(), 0)
    await noSideScroll(used.page)
    await used.page.screenshot({ path: `${shots}/used-${size}.png`, fullPage: true })
    await used.page.close()

    const invalid = await open(`${origin}/auth/invite`, size)
    await invalid.page.getByRole('heading', { name: 'This invitation link is not valid' }).waitFor()
    await invalid.page.getByRole('link', { name: 'Contact Your HGI Representative' }).waitFor()
    assert.equal(await invalid.page.locator('a[href*="forgot-password"]').count(), 0)
    await noSideScroll(invalid.page)
    await invalid.page.screenshot({ path: `${shots}/invalid-${size}.png`, fullPage: true })
    await invalid.page.close()
  })
}

test('refreshing an expired page keeps the expired page, and the address carries no token', async () => {
  const { page } = await open(`${origin}/auth/invite${expiredHash}`, 'desktop')
  await page.getByRole('heading', { name: 'Your invitation has expired' }).waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Your invitation has expired' }).waitFor()
  assert.doesNotMatch(page.url(), /access_token|refresh_token/)
  await page.close()
})

test('expired page: Return to Portal Sign In opens sign-in, where Forgot password is still available', async () => {
  const { page } = await open(`${origin}/auth/invite${expiredHash}`, 'desktop')
  await page.getByRole('link', { name: 'Return to Portal Sign In' }).click()
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor()
  await page.getByRole('link', { name: 'Forgot password?' }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/')
  await page.close()
})

test('a fresh invitation opens account setup, takes a password and reaches the ready state; a used link then shows no setup', async () => {
  for (const size of ['desktop', 'mobile'] as const) {
    const { page, calls } = await open(`${origin}/auth/invite${freshHash}`, size)
    await page.getByRole('heading', { name: 'Welcome to Home Guard Industries' }).waitFor()
    await page.screenshot({ path: `${shots}/fresh-welcome-${size}.png`, fullPage: true })
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('heading', { name: 'Create your password' }).waitFor()
    await page.screenshot({ path: `${shots}/fresh-password-${size}.png`, fullPage: true })
    await page.getByLabel('New password').fill('Northwind-demo-2')
    await page.getByLabel('Confirm password').fill('Northwind-demo-2')
    await page.getByRole('button', { name: 'Complete Account Setup' }).click()
    await page.getByRole('heading', { name: 'Your account is ready' }).waitFor()
    await page.screenshot({ path: `${shots}/fresh-ready-${size}.png`, fullPage: true })
    assert.ok(calls.includes('PUT /auth/v1/user'), 'the password was saved through Supabase Auth')
    assert.equal(calls.filter((call) => call.startsWith('POST /auth/v1/admin')).length, 0, 'no account is created by the page')
    await page.close()
  }
  // A link that was already used: Supabase answers with the error again, and no setup form is offered.
  const again = await open(`${origin}/auth/invite${expiredHash}`, 'desktop')
  await again.page.getByRole('heading', { name: 'Your invitation has expired' }).waitFor()
  assert.equal(await again.page.getByLabel('New password').count(), 0)
  await again.page.close()
})

test('opening the page again while signed in shows the already-configured state, not an error', async () => {
  const { page } = await open(`${origin}/auth/invite${freshHash}`, 'desktop')
  await page.getByRole('heading', { name: 'Welcome to Home Guard Industries' }).waitFor()
  await page.goto(`${origin}/auth/invite`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Your Portal account is already configured' }).waitFor()
  await page.screenshot({ path: `${shots}/existing-desktop.png`, fullPage: true })
  await page.close()
})
