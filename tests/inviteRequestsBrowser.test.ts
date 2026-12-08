import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Browser, type BrowserContext, type Page, type Route } from 'playwright-core'
import { createInviteLinkRequestsHandler } from '../api/_lib/inviteLinkRequests.ts'
import { INVITE_REQUEST_COPY as COPY } from '../src/features/invite-requests/inviteRequestCopy.ts'
import { teamResponse } from './support/dealerTeamBackend.ts'
import { createInviteRequestsBackend, fakeDelegates, inviteDeps, inviteRequest } from './support/inviteRequestsBackend.ts'

// Bell notifications and the request panel, through the real App (sign-in included). Supabase is a local
// mock that applies the same visibility rules as the proposed row-level security, and /api/invite-link-requests
// is the REAL server handler running on an in-memory fake. The existing resend endpoints are fakes that
// record what they were asked. Synthetic people only; no email is sent and nothing real is touched.

const port = Number(process.env.INVITE_REQUESTS_TEST_PORT ?? 6912)
const origin = `http://127.0.0.1:${port}`
const supabaseOrigin = 'https://example.supabase.co'
const shots = process.env.INVITE_REQUESTS_SHOTS ?? join(tmpdir(), 'invite-request-shots')
const password = 'Northwind-demo-1'
const A = '22222222-2222-4222-8222-222222222222'
const B = '33333333-3333-4333-8333-333333333333'
const SUPER = '11111111-1111-4111-8111-1111111111a0'
const ADMIN_A = '11111111-1111-4111-8111-1111111111a1'
const MEMBER_A = '11111111-1111-4111-8111-1111111111a2'
const BILLING = '11111111-1111-4111-8111-1111111111d0'
const REP = '11111111-1111-4111-8111-1111111111e0'
const sizes = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } }
let server: ChildProcess | undefined
let browser: Browser | undefined

const dealerRecord = (id: string, name: string) => ({
  id, company_name: name, slug: name.toLowerCase().replace(/\W+/g, '-'), logo_url: '/appearance-preview/hgi-logo-black.webp',
  logo_light_url: null, logo_generated_light_url: null, logo_generated_light_usable: true, logo_placement: 'header', logo_display: 'single',
  primary_contact_name: 'Casey Sample', email: 'office@northwind.example', phone: '555-0100', website: 'https://northwind.example',
  address: '10 Example Street', city: 'Sample City', state: 'WA', zip: '98101', primary_color: '#0d666c', secondary_color: '#05040b',
  is_active: true, created_at: '2026-01-01T00:00:00.000Z', requested_slug: null, slug_request_status: null, slug_requested_at: null,
  heading_font_family: null, heading_font_weight: null, heading_font_size: null, body_font_family: null, body_font_weight: null, body_font_size: null,
  custom_heading_font_url: null, custom_heading_font_name: null, custom_heading_font_weight: null, custom_body_font_url: null, custom_body_font_name: null, custom_body_font_weight: null,
})
const dealers: Record<string, ReturnType<typeof dealerRecord>> = { [A]: dealerRecord(A, 'Northwind Doors (TEST ONLY)'), [B]: dealerRecord(B, 'Southwind Doors (TEST ONLY)') }

type Who = 'super' | 'admin' | 'member' | 'billing' | 'rep'
const people: Record<Who, { id: string; email: string }> = {
  super: { id: SUPER, email: 'super.admin@synthetic.test' },
  admin: { id: ADMIN_A, email: 'casey.admin@northwind.example' },
  member: { id: MEMBER_A, email: 'riley.member@northwind.example' },
  billing: { id: BILLING, email: 'billing.admin@synthetic.test' },
  rep: { id: REP, email: 'hgi.rep@synthetic.test' },
}
const internal = (who: Who) => who === 'super' || who === 'billing' || who === 'rep'

async function seed() {
  const backend = createInviteRequestsBackend([
    { id: SUPER, email: people.super.email, confirmed: true, internalRole: 'super_admin' },
    { id: ADMIN_A, email: people.admin.email, confirmed: true, dealer: A, dealerRole: 'dealer_admin' },
    { id: MEMBER_A, email: people.member.email, confirmed: true, dealer: A, dealerRole: 'dealer_member' },
    { id: '11111111-1111-4111-8111-1111111111a3', email: 'new.hire@northwind.example', dealer: A, dealerRole: 'dealer_member' },
    { id: '11111111-1111-4111-8111-1111111111b3', email: 'new.hire@southwind.example', dealer: B, dealerRole: 'dealer_admin' },
    { id: BILLING, email: people.billing.email, confirmed: true, internalRole: 'billing_admin' },
    { id: REP, email: people.rep.email, confirmed: true, internalRole: 'hgi_representative' },
    { id: '11111111-1111-4111-8111-1111111111c3', email: 'new.staff@synthetic.test', internalRole: 'hgi_representative' },
    { id: '11111111-1111-4111-8111-1111111111f3', email: 'new.client@synthetic.test', billingClient: true },
  ], [{ id: A }, { id: B }])
  let n = 0
  for (const email of ['new.client@synthetic.test', 'new.hire@southwind.example', 'new.staff@synthetic.test', 'new.hire@northwind.example', 'new.hire@northwind.example']) {
    n += 1
    await backend.admin.rpc('submit_invite_link_request', { p_email: email, p_ip_key: `ip:seed-0000${n}`, p_email_key: `email:seed-${email}` })
  }
  return backend
}

type Backend = Awaited<ReturnType<typeof seed>>
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' }
const fulfill = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) })

function visible(backend: Backend, who: Who) {
  // Same rule as can_view_invite_link_request: Super Admins all; Billing Admins billing-client requests;
  // Dealer Admins their dealership's dealer requests; everyone else none.
  return backend.state.requests.filter((row) => who === 'super' || (who === 'billing' && row.scope === 'billing_client')
    || (who === 'admin' && row.scope === 'dealer' && row.dealer_id === A))
}
function restRow(row: Record<string, any>, index: number) {
  const at = new Date(Date.UTC(2026, 11, 4, 14 + index, 5)).toISOString()
  return {
    id: row.id, scope: row.scope, dealer_id: row.dealer_id, target_email: row.target_email, target_role: row.target_role, status: row.status,
    request_count: row.request_count, first_requested_at: at, last_requested_at: at, last_attempt_at: null, last_error: row.last_error,
    resolved_at: row.status === 'open' ? null : at, resolved_by_email: row.resolved_by_email ?? null, dealer: row.dealer_id ? { company_name: dealers[row.dealer_id as string].company_name } : null,
  }
}

type Mock = { requestQueries: number; reads: Set<string>; apiBodies: Array<Record<string, unknown>> }

async function install(context: BrowserContext, who: Who, backend: Backend, failFirstResend = false, resendDelayMs = 0): Promise<{ mock: Mock; resends: ReturnType<typeof fakeDelegates> }> {
  const mock: Mock = { requestQueries: 0, reads: new Set(), apiBodies: [] }
  const person = people[who]
  const user = { id: person.id, aud: 'authenticated', role: 'authenticated', email: person.email, email_confirmed_at: '2026-01-02T00:00:00.000Z', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00.000Z' }
  let failuresLeft = failFirstResend ? 1 : 0
  const resends = fakeDelegates(async () => {
    if (resendDelayMs) await new Promise((resolve) => setTimeout(resolve, resendDelayMs))
    return failuresLeft-- > 0
      ? { status: 502, body: { error: 'The email service is busy. Try again shortly.' } }
      : { status: 200, body: { notice: 'sent' } }
  })
  await context.route(`${supabaseOrigin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (path === '/auth/v1/token') {
      const body = JSON.parse(request.postData() || '{}') as { email?: string; password?: string }
      if (body.email !== person.email || body.password !== password) return fulfill(route, 400, { code: 'invalid_credentials', message: 'Invalid login credentials' })
      return fulfill(route, 200, { access_token: `synthetic-${who}`, refresh_token: 'synthetic-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user })
    }
    if (path === '/auth/v1/user') return fulfill(route, 200, user)
    if (path.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: cors, body: '' })
    const one = (request.headers().accept || '').includes('vnd.pgrst.object')
    if (path === '/rest/v1/home_guard_admins') return fulfill(route, 200, internal(who) ? (one ? { id: 'hga-1' } : [{ id: 'hga-1' }]) : (one ? null : []))
    if (path === '/rest/v1/billing_internal_admins') return fulfill(route, 200, who === 'super' || who === 'billing' ? (one ? { id: 'bia-1' } : [{ id: 'bia-1' }]) : (one ? null : []))
    if (path === '/rest/v1/rpc/is_billing_access_manager') return fulfill(route, 200, who === 'super')
    if (path.startsWith('/rest/v1/rpc/')) return fulfill(route, 200, [])
    if (path === '/rest/v1/dealer_users') return fulfill(route, 200, internal(who) ? [] : [{ dealer_id: A, role: who === 'admin' ? 'dealer_admin' : 'dealer_member' }])
    if (path === '/rest/v1/dealers') return fulfill(route, 200, internal(who) ? Object.values(dealers) : one ? dealers[A] : [dealers[A]])
    if (path === '/rest/v1/invite_link_requests') {
      mock.requestQueries += 1
      const rows = visible(backend, who).map(restRow).reverse()
      const id = url.searchParams.get('id')?.replace(/^eq\./, '')
      const picked = id ? rows.filter((row) => row.id === id) : rows
      return fulfill(route, 200, one ? (picked[0] ?? null) : picked)
    }
    if (path === '/rest/v1/invite_link_request_events') {
      const id = url.searchParams.get('request_id')?.replace(/^eq\./, '')
      const allowed = visible(backend, who).some((row) => row.id === id)
      return fulfill(route, 200, allowed ? backend.state.events.filter((event) => event.request_id === id).map((event, index) => ({ id: `${id}-${index}`, request_id: id, action: event.action, actor_email: event.actor_email ?? null, detail: event.detail ?? null, created_at: new Date(Date.UTC(2026, 11, 4, 15, index)).toISOString() })) : [])
    }
    if (path === '/rest/v1/invite_link_request_reads') {
      if (request.method() === 'POST') {
        const body = JSON.parse(request.postData() || '{}') as { request_id: string } | Array<{ request_id: string }>
        for (const entry of Array.isArray(body) ? body : [body]) if (visible(backend, who).some((row) => row.id === entry.request_id)) mock.reads.add(entry.request_id)
        return route.fulfill({ status: 201, headers: cors, body: '' })
      }
      return fulfill(route, 200, [...mock.reads].map((request_id) => ({ request_id })))
    }
    if (path.startsWith('/rest/v1/')) return fulfill(route, 200, one ? null : [])
    if (path.startsWith('/storage/v1/')) return fulfill(route, 400, { message: 'not available in tests' })
    return fulfill(route, 404, { message: 'not mocked' })
  })
  await context.route(`${origin}/api/invite-link-requests`, async (route) => {
    const request = route.request()
    const body = JSON.parse(request.postData() || '{}') as Record<string, unknown>
    mock.apiBodies.push(body)
    const token = request.headers().authorization ?? ''
    const actor = (Object.keys(people) as Who[]).map((key) => token === `Bearer synthetic-${key}` ? people[key].id : null).find(Boolean) ?? null
    const handler = createInviteLinkRequestsHandler(inviteDeps(backend, actor, resends.delegates))
    const out = teamResponse()
    await handler(inviteRequest(body, token ? { authorization: token } : {}), out.response)
    return route.fulfill({ status: out.captured.status, contentType: 'application/json', body: out.captured.body })
  })
  await context.route(`${origin}/api/dealer-team**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ members: [], canChange: true, dealerName: 'Northwind Doors (TEST ONLY)' }) }))
  await context.route(`${origin}/api/internal-users**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ users: [], summary: { total: 0, active: 0, pending: 0, disabled: 0 }, canChange: true }) }))
  await context.route(`${origin}/api/dealer-user-access**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ users: [] }) }))
  return { mock, resends }
}

async function signIn(page: Page, who: Who) {
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(people[who].email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await page.locator('.notification-bell').waitFor()
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test.before(async () => {
  mkdirSync(shots, { recursive: true })
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabaseOrigin, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
  })
  const deadline = Date.now() + 30000
  for (;;) {
    try { if ((await fetch(`${origin}/`)).ok) break } catch { /* starting */ }
    if (Date.now() > deadline) throw new Error('Portal dev server did not start')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  browser = await playwright.chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') } }
})

const SENT = 'A new invitation has been sent successfully.'
const openBell = async (page: Page) => { await page.locator('.notification-bell').click(); return page.locator('.notification-drawer') }
const requestEntry = (page: Page, email: string) => page.locator('.notification-drawer__item').filter({ hasText: COPY.notificationTitle }).filter({ hasText: email })

for (const width of [1440, 390] as const) {
  test(`Dealer Admin at ${width}: own dealership only; Resend Invitation inside the bell fails, is retried, and resolves in place`, async () => {
    const backend = await seed()
    const context = await browser!.newContext({ viewport: sizes[width] })
    const { mock, resends } = await install(context, 'admin', backend, true)
    const page = await context.newPage()
    await signIn(page, 'admin')
    await page.waitForFunction(() => document.querySelector('.notification-bell')?.getAttribute('aria-label')?.includes('1 new'))
    const drawer = await openBell(page)
    const entries = drawer.locator('.notification-drawer__item').filter({ hasText: COPY.notificationTitle })
    assert.equal(await entries.count(), 1, 'two requests from one person are one notification')
    const entry = requestEntry(page, 'new.hire@northwind.example')
    const text = await entry.innerText()
    assert.match(text, /New Invitation Link Requested[\s\S]*A pending user has requested a new Dealer Portal invitation\./)
    assert.match(text, /User email\s*new\.hire@northwind\.example[\s\S]*Requested role\s*Dealer Member[\s\S]*Dealer \/ company\s*Northwind Doors \(TEST ONLY\)[\s\S]*Requested\s*\w{3} \d+, 2026[\s\S]*Request status\s*Pending review/)
    assert.doesNotMatch(text, /token|password/i)
    assert.deepEqual(await entry.getByRole('button').allInnerTexts(), ['Resend Invitation', 'View User', 'Dismiss'])
    assert.equal(await drawer.getByText('southwind').count(), 0, 'no other dealership')
    assert.equal(await drawer.getByText('new.staff@synthetic.test').count(), 0, 'no internal request')
    assert.equal(await drawer.getByText('new.client@synthetic.test').count(), 0, 'no billing request')
    assert.ok(await overflow(page) <= 0)
    await page.screenshot({ path: `${shots}/dealer-bell-${width}.png` })

    const before = page.url()
    await entry.getByRole('button', { name: 'Resend Invitation' }).click()
    await entry.getByText(COPY.resendFailed('The email service is busy. Try again shortly.')).waitFor()
    await entry.getByRole('button', { name: 'Resend Invitation' }).waitFor()
    assert.match(await entry.innerText(), /Pending review/, 'a failure does not resolve the request')
    await page.screenshot({ path: `${shots}/dealer-bell-failed-${width}.png` })
    await entry.getByRole('button', { name: 'Resend Invitation' }).click()
    await entry.getByText(SENT, { exact: true }).waitFor()
    await entry.getByText(COPY.statusResolved, { exact: true }).waitFor()
    assert.equal(await entry.getByRole('button', { name: 'Resend Invitation' }).count(), 0)
    assert.equal(await entry.getByRole('button', { name: 'Dismiss' }).count(), 0)
    assert.match(await entry.innerText(), /Handled by\s*casey\.admin@northwind\.example/)
    assert.equal(page.url(), before, 'no navigation')
    await page.screenshot({ path: `${shots}/dealer-bell-resolved-${width}.png` })
    assert.deepEqual(resends.calls.map((call) => [call.name, call.body]), [
      ['dealerTeam', { action: 'resend', email: 'new.hire@northwind.example' }],
      ['dealerTeam', { action: 'resend', email: 'new.hire@northwind.example' }],
    ])

    // View User opens the Team Management record with the request history and who resent it.
    await entry.getByRole('button', { name: 'View User' }).click()
    const panel = page.getByTestId('invite-request-panel')
    await panel.getByText('new.hire@northwind.example').waitFor()
    assert.equal(new URL(page.url()).pathname, '/company/team')
    assert.match(await panel.innerText(), /Requested a new link[\s\S]*Requested again[\s\S]*Resend failed[\s\S]*by casey\.admin@northwind\.example[\s\S]*New invitation sent[\s\S]*by casey\.admin@northwind\.example/)
    assert.ok(mock.reads.size === 1, 'opening it marks it read for this admin')
    assert.ok(await overflow(page) <= 0)
    await page.screenshot({ path: `${shots}/dealer-panel-resolved-${width}.png`, fullPage: true })
    await context.close()
  })
}

test('double click on Resend Invitation in the bell sends one invitation (client guard + server lock)', async () => {
  const backend = await seed()
  const context = await browser!.newContext({ viewport: sizes[1440] })
  const { mock, resends } = await install(context, 'admin', backend, false, 700)
  const page = await context.newPage()
  await signIn(page, 'admin')
  await openBell(page)
  const entry = requestEntry(page, 'new.hire@northwind.example')
  const button = entry.getByRole('button', { name: 'Resend Invitation' })
  await button.waitFor()
  await button.evaluate((element: HTMLButtonElement) => { element.click(); element.click(); element.click() })
  await entry.getByRole('button', { name: COPY.resending }).waitFor()
  assert.ok(await entry.getByRole('button', { name: COPY.resending }).isDisabled())
  // The server lock also refuses a second request made while the first is still sending.
  const own = backend.state.requests.find((row) => row.dealer_id === A)!
  const parallel = await page.evaluate(async (requestId) => {
    const response = await fetch('/api/invite-link-requests', { method: 'POST', headers: { Authorization: 'Bearer synthetic-admin', 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'resend', requestId }) })
    return { status: response.status, body: await response.json() as { code?: string } }
  }, own.id)
  assert.deepEqual([parallel.status, parallel.body.code], [409, 'in_progress'])
  await entry.getByText(SENT, { exact: true }).waitFor()
  const toast = page.locator('.notification-toast')
  await toast.getByText(SENT, { exact: true }).waitFor()
  assert.equal(await toast.getAttribute('role'), 'status')
  await page.locator('.notification-drawer__close').click()
  assert.equal(await toast.isVisible(), true)
  await toast.getByRole('button', { name: 'Dismiss notification' }).click()
  assert.equal(await toast.count(), 0)
  assert.equal(resends.calls.length, 1, 'one invitation')
  assert.equal(mock.apiBodies.filter((body) => body.action === 'resend').length, 2, 'the bell sent one; the extra one was the direct call')
  await context.close()
})

test('Dealer Admin: Dismiss in the bell closes it without sending; another dealership’s request id shows nothing', async () => {
  const backend = await seed()
  const context = await browser!.newContext({ viewport: sizes[1440] })
  const { resends } = await install(context, 'admin', backend)
  const page = await context.newPage()
  await signIn(page, 'admin')
  await openBell(page)
  const entry = requestEntry(page, 'new.hire@northwind.example')
  await entry.getByRole('button', { name: 'Dismiss' }).click()
  await entry.getByText(COPY.dismissedNotice).waitFor()
  await entry.getByText(COPY.statusDismissed, { exact: true }).waitFor()
  assert.equal(resends.calls.length, 0)
  const own = backend.state.requests.find((row) => row.dealer_id === A)!
  assert.equal(own.status, 'dismissed')
  const other = backend.state.requests.find((row) => row.dealer_id === B)!
  await page.goto(`${origin}/company/team?inviteRequest=${other.id}`, { waitUntil: 'networkidle' })
  await page.getByTestId('invite-request-panel').getByText(COPY.notFound).waitFor()
  assert.equal(await page.getByText('new.hire@southwind.example').count(), 0)
  // Even a direct call for the other dealership's request is refused and sends nothing.
  const direct = await page.evaluate(async (requestId) => {
    const response = await fetch('/api/invite-link-requests', { method: 'POST', headers: { Authorization: 'Bearer synthetic-admin', 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'resend', requestId }) })
    return response.status
  }, other.id)
  assert.equal(direct, 404)
  assert.equal(resends.calls.length, 0)
  await context.close()
})

for (const who of ['member', 'rep'] as const) {
  test(`${who === 'member' ? 'Dealer Member' : 'HGI Representative'}: no invitation requests are loaded, the bell shows none, and direct resend is refused`, async () => {
    const backend = await seed()
    const context = await browser!.newContext({ viewport: sizes[1440] })
    const { mock, resends } = await install(context, who, backend)
    const page = await context.newPage()
    await signIn(page, who)
    await page.waitForTimeout(800)
    assert.equal(mock.requestQueries, 0)
    await page.locator('.notification-bell').click()
    assert.equal(await page.getByText(COPY.notificationTitle).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Resend Invitation' }).count(), 0)
    for (const row of backend.state.requests) {
      const status = await page.evaluate(async ({ requestId, token }) => (await fetch('/api/invite-link-requests', {
        method: 'POST', headers: { Authorization: token, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'resend', requestId }),
      })).status, { requestId: row.id, token: `Bearer synthetic-${who}` })
      assert.equal(status, 404)
    }
    assert.equal(resends.calls.length, 0)
    await context.close()
  })
}

test('Billing Admin: sees only the billing-client request and resends it from the bell; View User opens Billing Access', async () => {
  const backend = await seed()
  const context = await browser!.newContext({ viewport: sizes[1440] })
  const { resends } = await install(context, 'billing', backend)
  const page = await context.newPage()
  await signIn(page, 'billing')
  await page.waitForFunction(() => document.querySelector('.notification-bell')?.getAttribute('aria-label')?.includes('1 new'))
  const drawer = await openBell(page)
  assert.equal(await drawer.locator('.notification-drawer__item').filter({ hasText: COPY.notificationTitle }).count(), 1)
  const entry = requestEntry(page, 'new.client@synthetic.test')
  assert.match(await entry.innerText(), /Requested role\s*Billing Client/)
  assert.doesNotMatch(await entry.innerText(), /Dealer \/ company/)
  await page.screenshot({ path: `${shots}/billing-bell-1440.png` })
  await entry.getByRole('button', { name: 'Resend Invitation' }).click()
  await entry.getByText(SENT, { exact: true }).waitFor()
  assert.deepEqual([resends.calls.at(-1)!.name, resends.calls.at(-1)!.body], ['billingAccess', { action: 'resend_client', email: 'new.client@synthetic.test' }])
  await entry.getByRole('button', { name: 'View User' }).click()
  await page.getByTestId('invite-request-panel').getByText('new.client@synthetic.test').waitFor()
  assert.equal(new URL(page.url()).pathname, '/admin/billing/access')
  await context.close()
})

for (const width of [1440, 390] as const) {
  test(`Super Admin at ${width}: every request; one-click resend for internal in the bell; View User opens Dealer Details Access`, async () => {
    const backend = await seed()
    const context = await browser!.newContext({ viewport: sizes[width] })
    const { resends } = await install(context, 'super', backend)
    const page = await context.newPage()
    await signIn(page, 'super')
    await page.waitForFunction(() => document.querySelector('.notification-bell')?.getAttribute('aria-label')?.includes('4 new'))
    const drawer = await openBell(page)
    assert.equal(await drawer.locator('.notification-drawer__item').filter({ hasText: COPY.notificationTitle }).count(), 4)
    assert.ok(await overflow(page) <= 0)
    await page.screenshot({ path: `${shots}/admin-bell-${width}.png` })
    const staff = requestEntry(page, 'new.staff@synthetic.test')
    assert.match(await staff.innerText(), /Requested role\s*HGI Representative/)
    await staff.getByRole('button', { name: 'Resend Invitation' }).click()
    await staff.getByText(SENT, { exact: true }).waitFor()
    assert.equal(resends.calls.at(-1)!.name, 'internalUsers')
    await page.screenshot({ path: `${shots}/admin-bell-resolved-${width}.png` })

    await requestEntry(page, 'new.hire@southwind.example').getByRole('button', { name: 'View User' }).click()
    const panel = page.getByTestId('invite-request-panel')
    await panel.getByText('new.hire@southwind.example').waitFor()
    assert.equal(new URL(page.url()).pathname, `/admin/dealers/${B}/access`)
    assert.match(await panel.innerText(), /Dealer Admin[\s\S]*Southwind Doors \(TEST ONLY\)[\s\S]*Pending review/)
    assert.ok(await overflow(page) <= 0)
    await page.screenshot({ path: `${shots}/admin-panel-dealer-${width}.png`, fullPage: true })
    await panel.getByRole('button', { name: 'Resend Invitation' }).click()
    await panel.getByText(SENT, { exact: true }).waitFor()
    assert.deepEqual([resends.calls.at(-1)!.name, resends.calls.at(-1)!.body], ['dealerAccess', { action: 'resend', dealerId: B, email: 'new.hire@southwind.example' }])
    await context.close()
  })
}

test('Super Admin: a request for someone no longer pending closes itself as "No longer pending" on resend or view, with no email', async () => {
  const backend = await seed()
  const context = await browser!.newContext({ viewport: sizes[1440] })
  const { resends } = await install(context, 'super', backend)
  const page = await context.newPage()
  await signIn(page, 'super')
  // One finished setup after asking; another was removed from their dealership.
  backend.state.people.find((person) => person.email === 'new.staff@synthetic.test')!.confirmed = true
  backend.state.people.find((person) => person.email === 'new.hire@southwind.example')!.dealer = undefined
  await openBell(page)
  const staff = requestEntry(page, 'new.staff@synthetic.test')
  await staff.getByRole('button', { name: 'Resend Invitation' }).click()
  await staff.getByText(COPY.noLongerPendingNotice).waitFor()
  await staff.getByText(COPY.statusNoLongerPending, { exact: true }).waitFor()
  assert.equal(await staff.getByRole('button', { name: 'Resend Invitation' }).count(), 0)
  await page.screenshot({ path: `${shots}/admin-bell-no-longer-pending-1440.png` })
  await requestEntry(page, 'new.hire@southwind.example').getByRole('button', { name: 'View User' }).click()
  const panel = page.getByTestId('invite-request-panel')
  await panel.getByText(COPY.noLongerPendingNotice).waitFor()
  await panel.getByText(COPY.statusNoLongerPending).first().waitFor()
  assert.equal(await panel.getByRole('button', { name: 'Resend Invitation' }).count(), 0)
  assert.match(await panel.innerText(), /Closed: no longer pending[\s\S]*Invited access was removed\./)
  await page.screenshot({ path: `${shots}/admin-panel-no-longer-pending-1440.png`, fullPage: true })
  assert.equal(resends.calls.length, 0, 'no email for people who are no longer pending')
  assert.deepEqual(backend.state.requests.filter((row) => row.status === 'no_longer_pending').map((row) => row.target_email).sort(), ['new.hire@southwind.example', 'new.staff@synthetic.test'])
  await context.close()
})
