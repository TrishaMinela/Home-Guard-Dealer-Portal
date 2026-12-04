import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Browser, type Page, type Route } from 'playwright-core'
import { INVITE_REQUEST_COPY } from '../src/features/invite-requests/inviteRequestCopy.ts'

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

const GENERIC = INVITE_REQUEST_COPY.confirmation

// /api/invite-link-requests is answered here exactly as the real server does: always the one generic message.
async function mockRequestApi(page: Page) {
  const bodies: Array<Record<string, unknown>> = []
  await page.route(`${origin}/api/invite-link-requests`, async (route) => {
    bodies.push(JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>)
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: GENERIC }) })
  })
  return bodies
}

for (const size of ['desktop', 'mobile'] as const) {
  test(`expired invitation page at ${size}: request copy, one Request New Invitation Link button, no other actions`, async () => {
    const { page } = await open(`${origin}/auth/invite${expiredHash}`, size)
    const bodies = await mockRequestApi(page)
    await page.getByRole('heading', { name: INVITE_REQUEST_COPY.expiredTitle }).waitFor()
    await page.getByText(INVITE_REQUEST_COPY.expiredBody, { exact: true }).waitFor()
    await page.getByText(INVITE_REQUEST_COPY.expiredPrompt).waitFor()
    // Trisha's exact wording (t296u).
    assert.equal(await page.locator('h1').innerText(), 'Your invitation has expired')
    const paragraphs = await page.locator('.invite-state > p').allInnerTexts()
    assert.deepEqual(paragraphs.slice(1), [
      'Your invitation link is no longer valid.',
      'You can request a new invitation below. An authorized Home Guard or dealer administrator will review your request and send you a new link.',
      'Your invitation is still pending. You do not need to create another account.',
    ])
    await page.getByText('Home Guard Industries').first().waitFor()
    // The 24-hour sentence stays hidden until the switch is turned on.
    assert.equal(await page.getByText('24 hours').count(), 0)
    assert.equal(await page.getByRole('button').count(), 1)
    await page.getByRole('button', { name: 'Request New Invitation Link' }).waitFor()
    assert.equal(await page.getByRole('link', { name: 'Contact Your HGI Representative' }).count(), 0)
    assert.equal(await page.getByRole('link', { name: 'Return to Portal Sign In' }).count(), 0)
    assert.equal(await page.locator('a[href*="forgot-password"]').count(), 0)
    assert.equal(await page.locator('a[href^="mailto:"]').count(), 0)
    assert.equal(await page.getByRole('link', { name: /sign in|forgot|password/i }).count(), 0, 'no Sign In or Forgot Password link')
    assert.equal(await page.getByRole('button', { name: /sign in|forgot|password|contact/i }).count(), 0, 'no Sign In, Forgot Password or Contact button')
    // The error hash is gone from the address bar and nothing redirects to password reset.
    await page.waitForTimeout(800)
    const now = new URL(page.url())
    assert.equal(now.pathname, '/auth/invite')
    assert.equal(now.hash, '')
    assert.equal(now.search, '?invite_status=expired')
    await noSideScroll(page)
    await page.screenshot({ path: `${shots}/expired-${size}.png`, fullPage: true })

    await page.getByRole('button', { name: 'Request New Invitation Link' }).click()
    await page.getByText(INVITE_REQUEST_COPY.emailInvalid).waitFor()
    assert.equal(bodies.length, 0, 'an empty email is not sent')
    await page.getByLabel(INVITE_REQUEST_COPY.emailLabel).fill('new.person@northwind.example')
    await page.getByRole('button', { name: 'Request New Invitation Link' }).click()
    await page.getByText(GENERIC).waitFor()
    assert.deepEqual(bodies, [{ action: 'submit', email: 'new.person@northwind.example' }])
    assert.equal(await page.getByRole('button', { name: 'Request New Invitation Link' }).count(), 0)
    await noSideScroll(page)
    await page.screenshot({ path: `${shots}/expired-requested-${size}.png`, fullPage: true })
    await page.close()
  })

  test(`used and invalid invitation pages at ${size}`, async () => {
    const used = await open(`${origin}/auth/invite#error=access_denied&error_description=This+link+was+already+used`, size)
    await used.page.getByRole('heading', { name: 'This invitation link has already been used' }).waitFor()
    await used.page.getByRole('link', { name: 'Return to Portal Sign In' }).waitFor()
    assert.equal(await used.page.locator('a[href*="forgot-password"]').count(), 0)
    assert.equal(await used.page.getByRole('button', { name: 'Request New Invitation Link' }).count(), 0)
    await noSideScroll(used.page)
    await used.page.screenshot({ path: `${shots}/used-${size}.png`, fullPage: true })
    await used.page.close()

    const invalid = await open(`${origin}/auth/invite`, size)
    await invalid.page.getByRole('heading', { name: 'This invitation link is not valid' }).waitFor()
    await invalid.page.getByRole('button', { name: 'Request New Invitation Link' }).waitFor()
    await invalid.page.getByRole('link', { name: 'Return to Portal Sign In' }).waitFor()
    assert.equal(await invalid.page.locator('a[href*="forgot-password"]').count(), 0)
    await noSideScroll(invalid.page)
    await invalid.page.screenshot({ path: `${shots}/invalid-${size}.png`, fullPage: true })
    await invalid.page.close()
  })
}

test('the request answer is the same generic confirmation even when the server fails, and a network error can be retried', async () => {
  const { page } = await open(`${origin}/auth/invite${expiredHash}`, 'desktop')
  let attempts = 0
  await page.route(`${origin}/api/invite-link-requests`, async (route) => {
    attempts += 1
    if (attempts === 1) return route.abort('failed')
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: GENERIC }) })
  })
  await page.getByLabel(INVITE_REQUEST_COPY.emailLabel).fill('nobody@synthetic.test')
  await page.getByRole('button', { name: 'Request New Invitation Link' }).click()
  await page.getByText(INVITE_REQUEST_COPY.networkError).waitFor()
  await page.getByRole('button', { name: 'Request New Invitation Link' }).click()
  await page.getByText(GENERIC).waitFor()
  assert.equal(attempts, 2)
  await page.close()
})

test('repeated clicks on Request New Invitation Link send one request', async () => {
  const { page } = await open(`${origin}/auth/invite${expiredHash}`, 'desktop')
  let attempts = 0
  await page.route(`${origin}/api/invite-link-requests`, async (route) => {
    attempts += 1
    await new Promise((resolve) => setTimeout(resolve, 600))
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: GENERIC }) })
  })
  await page.getByLabel(INVITE_REQUEST_COPY.emailLabel).fill('new.person@northwind.example')
  const button = page.getByRole('button', { name: 'Request New Invitation Link' })
  await button.click()
  await page.getByRole('button', { name: INVITE_REQUEST_COPY.requestSending }).click({ force: true, timeout: 2000 }).catch(() => undefined)
  await page.keyboard.press('Enter')
  await page.getByText(GENERIC).waitFor()
  assert.equal(attempts, 1)
  await page.close()
})

test('refreshing an expired page keeps the expired page, and the address carries no token', async () => {
  const { page } = await open(`${origin}/auth/invite${expiredHash}`, 'desktop')
  await page.getByRole('heading', { name: 'Your invitation has expired' }).waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Your invitation has expired' }).waitFor()
  assert.doesNotMatch(page.url(), /access_token|refresh_token/)
  await page.close()
})

test('expired page never signs anyone in: no session call, no password form', async () => {
  const { page, calls } = await open(`${origin}/auth/invite${expiredHash}`, 'desktop')
  await mockRequestApi(page)
  await page.getByLabel(INVITE_REQUEST_COPY.emailLabel).fill('new.person@northwind.example')
  await page.getByRole('button', { name: 'Request New Invitation Link' }).click()
  await page.getByText(GENERIC).waitFor()
  assert.equal(calls.filter((call) => call.includes('/auth/v1/token') || call.includes('/auth/v1/verify') || call.includes('/auth/v1/otp')).length, 0)
  assert.equal(await page.getByLabel('New password').count(), 0)
  await page.close()
})

test('invalid page: Return to Portal Sign In opens sign-in, where Forgot password is still available', async () => {
  const { page } = await open(`${origin}/auth/invite`, 'desktop')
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
