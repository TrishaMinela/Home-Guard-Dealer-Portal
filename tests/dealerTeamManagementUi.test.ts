import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Browser, type BrowserContext, type Page, type Route } from 'playwright-core'
import { createDealerTeamHandler } from '../api/_lib/dealerTeamManagement.ts'
import { createDealerTeamBackend, teamDepsFor, teamRequest, teamResponse } from './support/dealerTeamBackend.ts'

// Company Profile > Team Management end to end through the real App (sign-in included).
// Every Supabase request is answered here, and /api/dealer-team is answered by the REAL server handler
// running against an in-memory fake with synthetic people. Nothing reaches a real project and no email is sent.

const port = 5323
const origin = `http://127.0.0.1:${port}`
const supabaseOrigin = 'https://example.supabase.co'
const dealerId = '22222222-2222-4222-8222-222222222222'
const otherDealerId = '33333333-3333-4333-8333-333333333333'
const adminId = '11111111-1111-4111-8111-111111111111'
const memberId = '11111111-1111-4111-8111-111111111112'
const password = 'Northwind-demo-1'
const shotsDir = process.env.TEAM_SHOTS_DIR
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

type Who = 'admin' | 'member'
const people = { admin: { id: adminId, email: 'casey.admin@northwind.example', role: 'dealer_admin' }, member: { id: memberId, email: 'riley.member@northwind.example', role: 'dealer_member' } }

function newBackend(soleAdmin = false) {
  return createDealerTeamBackend([
    { id: adminId, email: people.admin.email, name: 'Casey Sample', dealer: dealerId, role: 'dealer_admin' },
    ...(soleAdmin ? [] : [{ id: '11111111-1111-4111-8111-111111111113', email: 'jordan.admin@northwind.example', name: 'Jordan Example', dealer: dealerId, role: 'dealer_admin' }]),
    { id: memberId, email: people.member.email, name: 'Riley Member', dealer: dealerId, role: 'dealer_member' },
    { id: '11111111-1111-4111-8111-111111111114', email: 'new.hire@northwind.example', confirmed: false, lastSignIn: null, dealer: dealerId, role: 'dealer_member' },
    { id: '44444444-4444-4444-8444-444444444441', email: 'other.admin@southwind.example', dealer: otherDealerId, role: 'dealer_admin' },
  ], [{ id: dealerId, company_name: dealer.company_name }, { id: otherDealerId, company_name: 'Southwind Doors (TEST ONLY)' }])
}

function fulfill(route: Route, status: number, body: unknown) {
  return route.fulfill({
    status, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' },
    body: JSON.stringify(body),
  })
}

type Mock = { teamRequests: Array<{ method: string; url: string; body: string }>; writes: string[] }

async function install(context: BrowserContext, who: Who, backend: ReturnType<typeof newBackend>): Promise<Mock> {
  const mock: Mock = { teamRequests: [], writes: [] }
  const person = people[who]
  const user = { id: person.id, aud: 'authenticated', role: 'authenticated', email: person.email, email_confirmed_at: '2026-01-02T00:00:00.000Z', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00.000Z' }
  await context.route(`${supabaseOrigin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' } })
    const isAuth = url.pathname.startsWith('/auth/v1/')
    if (!isAuth && !url.pathname.startsWith('/rest/v1/rpc/') && request.method() !== 'GET' && request.method() !== 'HEAD') mock.writes.push(`${request.method()} ${url.pathname}`)
    if (url.pathname === '/auth/v1/token') {
      const body = JSON.parse(request.postData() || '{}') as { email?: string; password?: string }
      if (body.email !== person.email || body.password !== password) return fulfill(route, 400, { code: 'invalid_credentials', message: 'Invalid login credentials' })
      return fulfill(route, 200, { access_token: `synthetic-${who}`, refresh_token: 'synthetic-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user })
    }
    if (url.pathname === '/auth/v1/user') return fulfill(route, 200, user)
    if (url.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' })
    if (url.pathname.startsWith('/rest/v1/home_guard_admins')) return fulfill(route, 200, [])
    if (url.pathname.startsWith('/rest/v1/rpc/')) return fulfill(route, 200, [])
    if (url.pathname.startsWith('/rest/v1/billing_')) return fulfill(route, 200, [])
    if (url.pathname.startsWith('/rest/v1/dealer_users')) return fulfill(route, 200, [{ dealer_id: dealerId, role: person.role }])
    if (url.pathname.startsWith('/rest/v1/dealers')) {
      const wantsObject = (request.headers().accept || '').includes('application/vnd.pgrst.object+json')
      return fulfill(route, 200, wantsObject ? dealer : [dealer])
    }
    if (url.pathname.startsWith('/rest/v1/')) return fulfill(route, 200, [])
    if (url.pathname.startsWith('/storage/v1/')) return fulfill(route, 400, { message: 'not available in tests' })
    return fulfill(route, 404, { message: 'not mocked' })
  })
  // The real Team Management handler. The "signed-in user" is whoever this browser signed in as.
  await context.route(`${origin}/api/dealer-team**`, async (route) => {
    const request = route.request()
    mock.teamRequests.push({ method: request.method(), url: request.url(), body: request.postData() ?? '' })
    const token = request.headers().authorization ?? ''
    const actor = token === 'Bearer synthetic-admin' ? adminId : token === 'Bearer synthetic-member' ? memberId : null
    const handler = createDealerTeamHandler(teamDepsFor(backend, actor))
    const out = teamResponse()
    const path = new URL(request.url())
    const body = request.postData()
    await handler(teamRequest(request.method(), body ? JSON.parse(body) : undefined, `/api/dealer-user-access?resource=team${path.search ? `&${path.search.slice(1)}` : ''}`), out.response)
    return route.fulfill({ status: out.captured.status, contentType: 'application/json', body: out.captured.body })
  })
  return mock
}

async function signIn(page: Page, who: Who) {
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(people[who].email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await page.getByRole('heading', { name: /Welcome, Northwind Doors/ }).first().waitFor()
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const row = (page: Page, email: string) => page.locator('.team-table tbody tr').filter({ hasText: email })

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

test('Company Profile has four tabs for a Dealer Admin, and Team Management lists the team', async () => {
  const backend = newBackend()
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const mock = await install(context, 'admin', backend)
  const page = await context.newPage()
  await signIn(page, 'admin')
  await page.getByRole('link', { name: 'Company Profile' }).click()
  await page.getByRole('heading', { name: 'Company Profile' }).waitFor()
  const tabs = (await page.getByRole('navigation', { name: 'Company profile sections' }).getByRole('link').allInnerTexts()).map((text) => text.trim())
  assert.deepEqual(tabs, ['Company Details', 'Website Branding Studio', 'Website Address', 'Team Management'])
  assert.equal(mock.teamRequests.length, 0, 'Company Profile itself does not load the team')
  await page.getByRole('link', { name: 'Team Management' }).click()
  await page.getByRole('heading', { name: 'Team Management' }).waitFor()
  await row(page, 'riley.member@northwind.example').waitFor()
  for (const header of ['Name', 'Role', 'Status', 'Invited', 'Last active']) assert.equal(await page.getByRole('columnheader', { name: header, exact: true }).count(), 1, header)
  assert.match(await row(page, 'casey.admin@northwind.example').innerText(), /Casey Sample[\s\S]*You[\s\S]*Dealer Admin[\s\S]*Active/)
  assert.match(await row(page, 'new.hire@northwind.example').innerText(), /Dealer Member[\s\S]*Pending[\s\S]*Never[\s\S]*Resend[\s\S]*Cancel Invite/)
  assert.equal(await page.getByText('Southwind', { exact: false }).count(), 0)
  assert.equal(await page.getByText('other.admin@southwind.example').count(), 0)
  for (const request of mock.teamRequests) {
    assert.doesNotMatch(new URL(request.url).search, /dealer/i)
    assert.doesNotMatch(request.body, /dealer_?id/i)
  }
  if (shotsDir) await page.screenshot({ path: `${shotsDir}/team-1440.png`, fullPage: true })
  await context.close()
})

test('the invite dialog offers only Dealer Admin or Dealer Member, defaults to Dealer Member, and invites into this dealership', async () => {
  const backend = newBackend()
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const mock = await install(context, 'admin', backend)
  const page = await context.newPage()
  await signIn(page, 'admin')
  await page.goto(`${origin}/company/team`, { waitUntil: 'networkidle' })
  await row(page, 'riley.member@northwind.example').waitFor()
  await page.getByRole('button', { name: 'Invite User' }).click()
  const dialog = page.getByRole('dialog', { name: 'Invite team member' })
  await dialog.waitFor()
  const radios = dialog.getByRole('radio')
  assert.equal(await radios.count(), 2)
  assert.equal(await dialog.getByRole('radio', { name: /Dealer Member/ }).isChecked(), true)
  assert.equal(await dialog.getByRole('radio', { name: /Dealer Admin/ }).isChecked(), false)
  assert.doesNotMatch(await dialog.innerText(), /Super Admin|Billing Admin|HGI Representative/)
  if (shotsDir) await page.screenshot({ path: `${shotsDir}/team-invite-1440.png` })
  await dialog.getByLabel('Email address').fill('bad')
  await dialog.getByRole('button', { name: 'Send Invitation' }).click()
  await dialog.getByText('Enter a valid email address.').waitFor()
  await dialog.getByLabel('Email address').fill('New.Admin@Northwind.Example')
  await dialog.getByRole('radio', { name: /Dealer Admin/ }).check()
  await dialog.getByRole('button', { name: 'Send Invitation' }).click()
  await page.getByText(/Invitation sent to new\.admin@northwind\.example/).waitFor()
  assert.match(await row(page, 'new.admin@northwind.example').innerText(), /Dealer Admin[\s\S]*Pending/)
  assert.deepEqual(backend.state.emails, ['new.admin@northwind.example'])
  const created = backend.state.users.find((user) => user.email === 'new.admin@northwind.example')!
  assert.deepEqual(backend.state.tables.dealer_users.filter((entry) => entry.user_id === created.id).map((entry) => [entry.dealer_id, entry.role]), [[dealerId, 'dealer_admin']])
  const post = mock.teamRequests.find((request) => request.method === 'POST')!
  assert.deepEqual(JSON.parse(post.body), { action: 'invite', email: 'new.admin@northwind.example', role: 'dealer_admin' })
  assert.deepEqual(mock.writes, [], 'the browser never writes Supabase tables directly')
  await context.close()
})

test('role changes and removal ask for confirmation, then persist after a reload', async () => {
  const backend = newBackend()
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  await install(context, 'admin', backend)
  const page = await context.newPage()
  await signIn(page, 'admin')
  await page.goto(`${origin}/company/team`, { waitUntil: 'networkidle' })
  await row(page, 'riley.member@northwind.example').getByRole('button', { name: /Make Riley Member a Dealer Admin/ }).click()
  const confirm = page.getByRole('alertdialog')
  await confirm.waitFor()
  assert.match(await confirm.innerText(), /Make this person a Dealer Admin\?[\s\S]*riley\.member@northwind\.example/)
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  assert.equal(backend.state.tables.dealer_users.find((entry) => entry.user_id === memberId)!.role, 'dealer_member', 'Cancel changes nothing')
  await row(page, 'riley.member@northwind.example').getByRole('button', { name: /Make Riley Member a Dealer Admin/ }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Make Dealer Admin' }).click()
  await page.getByText('riley.member@northwind.example is now a Dealer Admin.').waitFor()

  await row(page, 'jordan.admin@northwind.example').getByRole('button', { name: /Remove Jordan Example/ }).click()
  if (shotsDir) await page.screenshot({ path: `${shotsDir}/team-confirm-remove-1440.png` })
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove Access' }).click()
  await page.getByText(/jordan\.admin@northwind\.example no longer has access/).waitFor()

  await row(page, 'new.hire@northwind.example').getByRole('button', { name: 'Resend' }).click()
  await page.getByText('A new invitation was sent to new.hire@northwind.example.').waitFor()
  await row(page, 'new.hire@northwind.example').getByRole('button', { name: /Cancel invitation/ }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel Invitation' }).click()
  await page.getByText('The invitation for new.hire@northwind.example was canceled.').waitFor()

  await page.reload({ waitUntil: 'networkidle' })
  await row(page, 'riley.member@northwind.example').waitFor()
  assert.match(await row(page, 'riley.member@northwind.example').innerText(), /Dealer Admin/)
  assert.equal(await row(page, 'jordan.admin@northwind.example').count(), 0)
  assert.equal(await row(page, 'new.hire@northwind.example').count(), 0)
  assert.deepEqual(backend.state.emails, ['new.hire@northwind.example'])
  await context.close()
})

test('the last active Dealer Admin cannot be demoted or removed from the page', async () => {
  const backend = newBackend(true)
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  await install(context, 'admin', backend)
  const page = await context.newPage()
  await signIn(page, 'admin')
  await page.goto(`${origin}/company/team`, { waitUntil: 'networkidle' })
  const me = row(page, 'casey.admin@northwind.example')
  await me.waitFor()
  assert.equal(await me.getByRole('button', { name: /Make Casey Sample a Dealer Member/ }).isDisabled(), true)
  assert.equal(await me.getByRole('button', { name: /Remove Casey Sample/ }).isDisabled(), true)
  await page.getByText(/at least one active Dealer Admin/).first().waitFor()
  await context.close()
})

test('a Dealer Member never sees Team Management, gets Access denied by URL, and the team is never requested', async () => {
  const backend = newBackend()
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
  const mock = await install(context, 'member', backend)
  const page = await context.newPage()
  await signIn(page, 'member')
  assert.equal(await page.getByRole('link', { name: 'Team Management' }).count(), 0)
  await page.goto(`${origin}/company/team`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'This page is for Dealer Admins' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Invite User' }).count(), 0)
  assert.deepEqual(mock.teamRequests, [])
  assert.deepEqual(mock.writes, [])
  await context.close()
})

test('desktop and phone layouts: no sideways scrolling, and the tabs and actions stay reachable', async () => {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [375, 812]]) {
    const backend = newBackend()
    const context = await browser!.newContext({ viewport: { width, height } })
    await install(context, 'admin', backend)
    const page = await context.newPage()
    await signIn(page, 'admin')
    await page.goto(`${origin}/company/team`, { waitUntil: 'networkidle' })
    await row(page, 'riley.member@northwind.example').waitFor()
    assert.ok(await overflow(page) <= 1, `${width}px horizontal overflow`)
    const tab = page.getByRole('navigation', { name: 'Company profile sections' }).getByRole('link', { name: 'Team Management' })
    const box = await tab.boundingBox()
    assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `${width}px Team Management tab is in view`)
    const remove = row(page, 'riley.member@northwind.example').getByRole('button', { name: /Remove Riley Member/ })
    const removeBox = await remove.boundingBox()
    assert.ok(removeBox && removeBox.x + removeBox.width <= width + 1, `${width}px Remove is reachable`)
    if (shotsDir && width === 390) {
      await page.screenshot({ path: `${shotsDir}/team-390.png`, fullPage: true })
      await page.getByRole('button', { name: 'Invite User' }).click()
      await page.getByRole('dialog', { name: 'Invite team member' }).waitFor()
      await page.screenshot({ path: `${shotsDir}/team-invite-390.png` })
    }
    await context.close()
  }
})

test('static guarantees: admin-only route, no service keys or direct role writes in the browser, existing tabs kept', () => {
  const layout = readFileSync('src/components/PortalLayout.tsx', 'utf8')
  assert.match(layout, /<Route path="\/company\/team" element=\{isAdmin \? <DealerTeamPage dealerName=\{dealer\.company_name\} \/> : <DealerAccessDenied \/>\} \/>/)
  const profile = readFileSync('src/pages/DealerCompanyProfilePage.tsx', 'utf8')
  assert.match(profile, /<a href="#company-details">Company Details<\/a>\s*<Link to="\/company\/branding">Website Branding Studio<\/Link>\s*<a href="#website-address">Website Address<\/a>\s*\{canEditProfile && <Link to="\/company\/team">Team Management<\/Link>\}/)
  for (const file of ['src/pages/DealerTeamPage.tsx', 'src/features/dealer-team/dealerTeamApi.ts', 'src/features/dealer-team/InviteTeamMemberModal.tsx', 'src/features/dealer-team/dealerTeam.ts']) {
    const source = readFileSync(file, 'utf8')
    assert.doesNotMatch(source, /service[_ -]?role|SUPABASE_SERVICE/i, file)
    assert.doesNotMatch(source, /from\('dealer_users'\)|\.rpc\(/, file)
    assert.doesNotMatch(source, /dealerId|dealer_id(?!_not_allowed)/, file)
    assert.doesNotMatch(source, /window\.(confirm|alert)/, file)
  }
  const invite = readFileSync('src/features/dealer-team/InviteTeamMemberModal.tsx', 'utf8')
  assert.match(invite, /useState<TeamRole>\(DEFAULT_TEAM_ROLE\)/)
  assert.doesNotMatch(invite, /super_admin|billing_admin|hgi_representative/)
})
