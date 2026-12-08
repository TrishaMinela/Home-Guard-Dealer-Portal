import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Browser } from 'playwright-core'

const origin = 'http://127.0.0.1:6931'
const supabaseOrigin = 'https://example.supabase.co'
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS' }
let server: ChildProcess
let browser: Browser

test.before(async () => {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '6931', '--strictPort'], { env: { ...process.env, VITE_SUPABASE_URL: supabaseOrigin, VITE_SUPABASE_PUBLISHABLE_KEY: 'synthetic-key' }, detached: true, stdio: 'ignore' })
  const deadline = Date.now() + 15000
  while (true) { try { if ((await fetch(origin)).ok) break } catch { /* starting */ } if (Date.now() > deadline) throw new Error('Server did not start'); await new Promise(resolve => setTimeout(resolve, 100)) }
  browser = await playwright.chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})
test.after(async () => { await browser?.close(); if (server?.pid) try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') } })

for (const width of [390, 1440]) test(`scanner landing does not verify; click verifies only once at width ${width}`, async () => {
  const page = await browser.newPage({ viewport: { width, height: 844 } })
  const calls: string[] = []
  let verificationCount = 0
  await page.route(`${supabaseOrigin}/**`, async route => {
    const request = route.request(); calls.push(`${request.method()} ${new URL(request.url()).pathname}`)
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (new URL(request.url()).pathname === '/auth/v1/verify') {
      verificationCount++
      assert.equal(request.postDataJSON().token_hash, 'synthetic-token')
      assert.equal(request.postDataJSON().type, 'invite')
      await new Promise(resolve => setTimeout(resolve, 100))
      return route.fulfill({ status: 403, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 'otp_expired', message: 'Token has expired or is invalid' }) })
    }
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '[]' })
  })
  await page.goto(`${origin}/auth/invite/continue#token_hash=synthetic-token`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Continue to Set Up Your Account' }).waitFor()
  assert.equal(verificationCount, 0)
  assert.deepEqual(calls, [], 'landing must not initialize or refresh a Supabase session')
  assert.equal(new URL(page.url()).hash, '')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await page.getByRole('button', { name: 'Continue to Set Up Your Account' }).click()
  await page.getByRole('heading', { name: 'Your invitation has expired' }).waitFor()
  assert.equal(verificationCount, 1)
  await page.close()
})

test('a deliberately accepted invitation opens password setup for its synthetic dealer member', async () => {
  const page = await browser.newPage()
  const user = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'invite@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  const requests: string[] = []
  await page.route(`${supabaseOrigin}/**`, async route => {
    const req = route.request(); const path = new URL(req.url()).pathname
    requests.push(`${req.method()} ${path}`)
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    let body: unknown = []
    if (path === '/auth/v1/verify') body = { access_token: 'synthetic-access', refresh_token: 'synthetic-refresh', token_type: 'bearer', expires_in: 3600, user }
    else if (path === '/auth/v1/user') body = req.method() === 'PUT' ? { user } : user
    else if (path === '/rest/v1/home_guard_admins') body = null
    else if (path === '/rest/v1/dealer_users') body = { dealer_id: '22222222-2222-4222-8222-222222222222' }
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto(`${origin}/auth/invite/continue#token_hash=synthetic-token`, { waitUntil: 'networkidle' })
  assert.equal(requests.some(request => request.includes('/auth/v1/verify')), false)
  await page.getByRole('button', { name: 'Continue to Set Up Your Account' }).click()
  await page.getByRole('heading', { name: 'Welcome to Home Guard Industries' }).waitFor()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('heading', { name: 'Create your password' }).waitFor()
  await page.getByLabel('New password', { exact: true }).fill('Synthetic-password-123')
  await page.getByLabel('Confirm password', { exact: true }).fill('Synthetic-password-123')
  await page.getByRole('button', { name: 'Complete Account Setup' }).click()
  await page.getByRole('heading', { name: 'Your account is ready' }).waitFor()
  assert.ok(requests.includes('PUT /auth/v1/user'))
  assert.equal(requests.filter(request => request === 'POST /auth/v1/verify').length, 1)
  await page.close()
})
