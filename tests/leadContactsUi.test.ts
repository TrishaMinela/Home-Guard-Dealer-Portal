// Drives the real Portal (dealer and HGI admin) against mocked Supabase responses built
// from synthetic TEST ONLY leads. Nothing reaches a real database or Portal API.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Browser, type Page, type Route } from 'playwright-core'
import type { Lead } from '../src/types/lead.ts'
import { groupLeadsByContact, leadContactMetrics } from '../src/utils/leadContacts.ts'
import { applyPostgrestQuery } from './fixtures/postgrestPages.ts'
import { alexLatestId, bulkSyntheticLeads, dealerA, dealerB, syntheticDealers, syntheticLeads } from './fixtures/syntheticLeadContacts.ts'

const port = 5227
const origin = `http://127.0.0.1:${port}`
const supabaseOrigin = 'https://example.supabase.co'
const shots = process.env.LEAD_CONTACT_SHOTS ?? ''
const assetRoot = process.env.LEAD_CONTACT_ASSETS ?? ''
const userId = '11111111-1111-4111-8111-111111111111'
const email = 'alex.admin@northwind.example'
const password = 'Northwind-demo-1'
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
let server: ChildProcess | undefined
let browser: Browser | undefined

const baseDealer = {
  logo_url: '/appearance-preview/hgi-logo-black.webp', logo_light_url: null, logo_generated_light_url: null,
  logo_generated_light_usable: true, logo_placement: 'header', logo_display: 'single', primary_contact_name: 'Sample Owner',
  email: 'office@northwind.example', phone: '555-0100', website: 'https://northwind.example', address: '10 Example Street',
  city: 'Sample City', state: 'IN', zip: '46201', primary_color: '#0d666c', secondary_color: '#05040b', is_active: true,
  created_at: '2026-01-01T00:00:00.000Z', requested_slug: null, slug_request_status: null, slug_requested_at: null,
  heading_font_family: null, heading_font_weight: null, heading_font_size: null, body_font_family: null, body_font_weight: null,
  body_font_size: null, custom_heading_font_url: null, custom_heading_font_name: null, custom_heading_font_weight: null,
  custom_body_font_url: null, custom_body_font_name: null, custom_body_font_weight: null,
}
const dealers = syntheticDealers.map((dealer) => ({ ...baseDealer, ...dealer }))

async function startServer() {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabaseOrigin, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key', VITE_DOOR_BUILDER_BASE_URL: 'https://www.hgidoorbuilder.com' },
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

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
}

function fulfill(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: 'application/json', headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

function userRecord() {
  return {
    id: userId, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: '2026-01-02T00:00:00.000Z',
    app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Sample Admin' }, created_at: '2026-01-01T00:00:00.000Z',
  }
}

// role 'dealer_admin' = a Northwind dealer user; 'hgi' = an HGI admin. Lead reads follow the
// live row-level security: a dealer user only ever receives their own dealership's leads.
// The reporting periods are measured from this fixed "now": month start Nov 1, and the
// 30-day window from Oct 29 (see tests/leadContacts.test.ts for the expected counts).
const reportingNow = new Date('2026-11-28T20:00:00.000Z')

type Receipt = { id: string; user_id: string; notification_type: string; source_id: string; source_version: string }
type MockOptions = { leads?: Lead[]; receipts?: Receipt[]; maxRows?: number }

// Lead and receipt reads go through the PostgREST stand-in, which applies the request's
// filters, order, limit and keyset cursor, and cuts every response at `maxRows` (the
// Data API's silent per-request cap), so a loader that stopped at one request would fail.
// 'member' is a Dealer Member; 'super_admin' is an HGI admin who is also a billing access
// manager (plain 'hgi' is an HGI Representative).
type MockRole = 'dealer_admin' | 'member' | 'hgi' | 'super_admin'

async function installSupabase(page: Page, role: MockRole, options: MockOptions = {}) {
  const isHgi = role === 'hgi' || role === 'super_admin'
  const writes: string[] = []
  const leadRequests: URLSearchParams[] = []
  const receiptWrites: Array<Record<string, unknown>> = []
  const allLeads = options.leads ?? syntheticLeads
  const receipts = options.receipts ?? []
  const maxRows = options.maxRows ?? 1000
  await page.clock.setFixedTime(reportingNow)
  await page.route(`${origin}/api/**`, (route) => fulfill(route, 404, { message: 'not mocked' }))
  await page.route('https://www.hgidoorbuilder.com/assets/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname)
    const file = assetRoot ? `${assetRoot}${path.replace(/^\/assets/, '')}` : ''
    if (file && existsSync(file)) {
      const type = file.endsWith('.webp') ? 'image/webp' : file.endsWith('.svg') ? 'image/svg+xml' : 'image/png'
      return route.fulfill({ status: 200, contentType: type, body: readFileSync(file) })
    }
    return route.fulfill({ status: 200, contentType: 'image/png', body: pixel })
  })
  await page.route(`${supabaseOrigin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (url.pathname.startsWith('/rest/v1/') && request.method() !== 'GET' && !url.pathname.startsWith('/rest/v1/rpc/')) {
      writes.push(`${request.method()} ${url.pathname}`)
    }
    if (url.pathname === '/auth/v1/token') {
      return fulfill(route, 200, {
        access_token: 'test-access-token', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600, user: userRecord(),
      })
    }
    if (url.pathname === '/auth/v1/user') return fulfill(route, 200, userRecord())
    if (url.pathname.startsWith('/auth/v1/')) return fulfill(route, 200, {})
    const wantsObject = (request.headers().accept || '').includes('application/vnd.pgrst.object+json')
    if (url.pathname.startsWith('/rest/v1/home_guard_admins')) {
      const rows = isHgi ? [{ id: 'admin-1' }] : []
      return fulfill(route, 200, wantsObject ? rows[0] ?? null : rows)
    }
    if (url.pathname.startsWith('/rest/v1/billing_internal_admins')) {
      const rows = role === 'super_admin' ? [{ id: 'billing-admin-1' }] : []
      return fulfill(route, 200, wantsObject ? rows[0] ?? null : rows)
    }
    if (url.pathname === '/rest/v1/rpc/is_billing_access_manager') return fulfill(route, 200, role === 'super_admin')
    if (url.pathname === '/rest/v1/rpc/my_dealer_portal_status') return fulfill(route, 200, 'active')
    if (url.pathname.startsWith('/rest/v1/rpc/')) return fulfill(route, 200, isHgi ? false : [])
    if (url.pathname.startsWith('/rest/v1/dealer_users')) return fulfill(route, 200, isHgi ? [] : [{ dealer_id: dealerA, role }])
    if (url.pathname.startsWith('/rest/v1/dealers')) {
      const requested = url.searchParams.get('id')?.replace(/^eq\./, '')
      const rows = requested ? dealers.filter((dealer) => dealer.id === requested) : isHgi ? dealers : dealers.filter((dealer) => dealer.id === dealerA)
      return fulfill(route, 200, wantsObject ? rows[0] ?? null : rows)
    }
    if (url.pathname.startsWith('/rest/v1/leads')) {
      if (request.method() !== 'GET') return fulfill(route, 403, { message: 'leads are read-only here' })
      leadRequests.push(url.searchParams)
      const visible = isHgi ? allLeads : allLeads.filter((lead) => lead.dealer_id === dealerA)
      return fulfill(route, 200, applyPostgrestQuery(visible, url.searchParams, maxRows))
    }
    if (url.pathname.startsWith('/rest/v1/notification_reads')) {
      if (request.method() === 'POST') {
        const body = request.postDataJSON() as Record<string, unknown>
        receiptWrites.push(body)
        receipts.push({ id: `ffffffff-ffff-4fff-8fff-${String(receipts.length).padStart(12, '0')}`, user_id: userId, notification_type: String(body.notification_type), source_id: String(body.source_id), source_version: String(body.source_version ?? '') })
        return fulfill(route, 201, [])
      }
      return fulfill(route, 200, isHgi ? applyPostgrestQuery(receipts, url.searchParams, maxRows) : [])
    }
    if (url.pathname.startsWith('/rest/v1/')) return fulfill(route, 200, wantsObject ? null : [])
    return fulfill(route, 404, { message: 'not mocked' })
  })
  return { writes, leadRequests, receiptWrites }
}

async function signIn(page: Page, landing: RegExp) {
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await page.waitForURL(landing)
}

async function shot(page: Page, name: string) {
  if (!shots) return
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${shots}/${name}.png` })
}

async function metricValues(page: Page) {
  const cards = page.locator('.metric-card')
  await cards.first().waitFor()
  // The em dash is the loading placeholder. The Recent Contacts heading is on the page before counts finish.
  await page.waitForFunction(() => {
    const nodes = [...document.querySelectorAll('.metric-card strong')]
    return nodes.length > 0 && nodes.every((node) => node.textContent?.trim() !== '—')
  })
  const values: Record<string, string> = {}
  for (let index = 0; index < await cards.count(); index += 1) {
    values[(await cards.nth(index).locator('p').innerText()).trim()] = (await cards.nth(index).locator('strong').innerText()).trim()
  }
  return values
}

async function csvRows(page: Page, button: string) {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: button, exact: true }).click()
  const file = await (await download).path()
  return readFileSync(file!, 'utf8').replace(/^\uFEFF/, '').split('\r\n')
}

const rows = (page: Page) => page.locator('.lead-contacts-table tbody tr')

test('dealer Leads shows one row per contact at this dealership, with full history in View Lead', async () => {
  const page = await browser!.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
  const supabase = await installSupabase(page, 'dealer_admin')
  await signIn(page, /\/dashboard/)
  await page.goto(`${origin}/leads`, { waitUntil: 'networkidle' })
  await page.getByText('Showing 1–25 of 30 contacts (33 submissions)').waitFor()
  assert.equal(await rows(page).count(), 25)
  const alexRow = rows(page).filter({ hasText: 'Alex Sample' })
  assert.equal(await alexRow.count(), 1)
  assert.equal((await alexRow.locator('td[data-label="Submissions"]').innerText()).trim(), '3 submissions')
  assert.equal(await page.getByText('Frankie Prairie').count(), 0)
  assert.equal(await page.getByText('Gale Direct').count(), 0)
  assert.equal(await rows(page).filter({ hasText: 'Eli Unknown' }).count(), 2)
  assert.equal((await rows(page).filter({ hasText: 'Casey NoEmail' }).locator('td[data-label="Submissions"]').innerText()).trim(), '2 submissions')

  await alexRow.getByRole('button', { name: /View lead history/ }).click()
  await page.waitForURL(`${origin}/leads/${alexLatestId}`)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'Alex Sample' }).waitFor()
  const toggles = dialog.locator('.lead-submission__toggle')
  assert.equal(await toggles.count(), 3)
  assert.match(await toggles.nth(0).innerText(), /Submission 3 of 3[\s\S]*Nov 28, 2026/)
  assert.match(await toggles.nth(2).innerText(), /Submission 1 of 3[\s\S]*Nov 2, 2026/)
  assert.equal(await toggles.nth(0).getAttribute('aria-expanded'), 'true')
  assert.equal(await toggles.nth(1).getAttribute('aria-expanded'), 'false')
  await dialog.getByText('Final pick, please call after 5pm.').waitFor()
  await dialog.getByRole('link', { name: 'Open visualization' }).waitFor()
  assert.equal(await dialog.locator('.lead-submission__dealer').count(), 0)
  await toggles.nth(1).click()
  await dialog.getByText('Second version with a wider opening.').waitFor()
  await dialog.getByText('French Door').first().waitFor()
  await dialog.locator('.lead-option-images img').first().waitFor()
  await page.keyboard.press('Escape')
  await page.waitForURL(`${origin}/leads`)

  // A link to an older submission opens the same contact with that submission open.
  await page.goto(`${origin}/leads/aaaaaaaa-1111-4000-8000-000000000001`, { waitUntil: 'networkidle' })
  await page.getByRole('dialog').getByText('First idea: single door, dark stain.').waitFor()
  await page.keyboard.press('Escape')
  // Another dealership's submission cannot be opened.
  const otherDealerLead = syntheticLeads.find((lead) => lead.dealer_id === dealerB)!
  await page.goto(`${origin}/leads/${otherDealerLead.id}`, { waitUntil: 'networkidle' })
  await page.getByText('This lead could not be found, or you do not have access to it.').first().waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  await page.goto(`${origin}/leads`, { waitUntil: 'networkidle' })

  // Search with different capitals finds the one contact.
  await page.getByLabel('Search leads').fill('ALEX.SAMPLE@northwind')
  await page.getByText('Showing 1–1 of 1 contact (3 matching submissions)').waitFor()
  await page.getByLabel('Search leads').fill('')
  // Status filters single submissions; the row says how many matched.
  await page.getByLabel('Status').selectOption('Contacted')
  await page.getByText('Showing 1–2 of 2 contacts (2 matching submissions)').waitFor()
  assert.match(await rows(page).filter({ hasText: 'Alex Sample' }).locator('td[data-label="Submissions"]').innerText(), /3 submissions\s*1 matching/)
  const filteredCsv = await csvRows(page, 'Export Submissions')
  assert.equal(filteredCsv.length, 1 + 2)
  await page.getByLabel('Status').selectOption('All')

  // Exports: one row per submission (old format + contact columns) and one row per contact.
  const submissionsCsv = await csvRows(page, 'Export Submissions')
  assert.equal(submissionsCsv.length, 1 + 33)
  assert.match(submissionsCsv[0], /^"First Name","Last Name","Email",.*"Visualizer URL","Submission ID","Contact ID","Contact Submissions"$/)
  assert.equal(submissionsCsv.filter((line) => line.includes('frankie@prairie.example')).length, 0)
  const contactsCsv = await csvRows(page, 'Export Contacts')
  assert.equal(contactsCsv.length, 1 + 30)

  // Sorting and the second page.
  await page.getByLabel('Sort').selectOption('submissions')
  assert.match(await rows(page).first().innerText(), /Alex Sample/)
  await page.getByLabel('Sort').selectOption('latest')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByText('Showing 26–30 of 30 contacts (33 submissions)').waitFor()
  assert.equal(await rows(page).count(), 5)
  await page.getByRole('button', { name: 'Previous' }).click()

  await page.setViewportSize({ width: 390, height: 844 })
  await rows(page).filter({ hasText: 'Alex Sample' }).getByRole('button', { name: /View lead history/ }).click()
  await page.getByRole('dialog').getByRole('heading', { name: 'Alex Sample' }).waitFor()
  await page.getByRole('dialog').locator('.lead-submission__toggle').nth(1).click()
  assert.deepEqual(supabase.writes, [], 'the Leads page never writes')
  await page.close()
})

test('HGI admin Leads groups per dealership and labels each submission with its dealer', async () => {
  const page = await browser!.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
  const supabase = await installSupabase(page, 'hgi')
  await signIn(page, /\/admin/)
  await page.goto(`${origin}/admin/leads`, { waitUntil: 'networkidle' })
  await page.getByText('Showing 1–25 of 33 contacts (38 submissions)').waitFor()
  const alexRows = rows(page).filter({ hasText: 'Alex Sample' })
  assert.equal(await alexRows.count(), 2)
  assert.deepEqual((await alexRows.locator('td[data-label="Dealer"]').allInnerTexts()).sort(), ['Northwind Doors (TEST)', 'Prairie Sample Windows (TEST)'])
  assert.equal((await rows(page).filter({ hasText: 'Gale Direct' }).locator('td[data-label="Dealer"]').innerText()).trim(), 'HGI')

  await alexRows.filter({ hasText: 'Northwind Doors (TEST)' }).getByRole('button', { name: /View lead history/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'Alex Sample' }).waitFor()
  assert.equal(await dialog.locator('.lead-submission__toggle').count(), 3)
  assert.deepEqual([...new Set(await dialog.locator('.lead-submission__dealer').allInnerTexts())], ['Northwind Doors (TEST)'])
  await dialog.getByText('Same email at other dealerships').waitFor()
  await dialog.locator('.lead-submission__toggle').nth(1).click()
  await dialog.getByRole('button', { name: /Prairie Sample Windows \(TEST\) \(2 submissions\)/ }).click()
  const prairieAlexLatest = syntheticLeads.filter((lead) => lead.dealer_id === dealerB && lead.first_name === 'Alex').sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  await page.waitForURL(`${origin}/admin/leads/${prairieAlexLatest.id}`)
  await page.getByRole('dialog').locator('.lead-submission__dealer', { hasText: 'Prairie Sample Windows (TEST)' }).first().waitFor({ timeout: 5000 })
  assert.deepEqual([...new Set(await page.getByRole('dialog').locator('.lead-submission__dealer').allInnerTexts())], ['Prairie Sample Windows (TEST)'])
  assert.equal(await page.getByRole('dialog').locator('.lead-submission__toggle').count(), 2)
  await page.keyboard.press('Escape')

  await page.getByLabel('Dealer', { exact: true }).selectOption(dealerB)
  await page.getByText('Showing 1–2 of 2 contacts (3 matching submissions)').waitFor()
  const adminCsv = await csvRows(page, 'Export Submissions')
  assert.equal(adminCsv.length, 1 + 3)
  assert.match(adminCsv[0], /^"Lead Owner","First Name"/)
  assert.ok(adminCsv.slice(1).every((line) => line.startsWith('"Prairie Sample Windows (TEST)"')))
  await page.getByLabel('Dealer', { exact: true }).selectOption('all')
  assert.equal((await csvRows(page, 'Export Contacts')).length, 1 + 33)

  await page.setViewportSize({ width: 390, height: 844 })
  await rows(page).filter({ hasText: 'Northwind Doors (TEST)' }).filter({ hasText: 'Alex Sample' }).getByRole('button', { name: /View lead history/ }).click()
  await page.getByRole('dialog').getByRole('heading', { name: 'Alex Sample' }).waitFor()
  await page.getByRole('dialog').locator('.lead-submission__toggle').nth(1).click()
  // Viewing submissions only records read receipts for their notifications; leads are never written.
  assert.ok(supabase.writes.every((write) => write === 'POST /rest/v1/notification_reads'), 'the admin Leads page never writes leads')
  const deadline = Date.now() + 15000
  while (!supabase.receiptWrites.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
  assert.ok(supabase.receiptWrites.length >= 1, 'viewing a submission records its read receipt')
  await page.close()
})

test('dealer dashboard counts contacts and submissions, and Recent Contacts lists each person once', async () => {
  const page = await browser!.newPage({ viewport: { width: 1440, height: 1000 } })
  const supabase = await installSupabase(page, 'dealer_admin')
  await signIn(page, /\/dashboard/)
  await page.getByRole('heading', { name: 'Recent Contacts' }).waitFor()
  assert.deepEqual(await metricValues(page), {
    'Total Contacts': '30',
    'New Contacts This Month': '6',
    'New Contacts Last 30 Days': '8',
    'Total Submissions': '33',
  })
  await page.getByText('First submission this month · 9 submissions this month').waitFor()
  await page.getByText('First submission in the last 30 days · 11 submissions in 30 days').waitFor()
  await page.getByText('Every Door Builder submission · 30 with status New').waitFor()
  assert.equal(await page.getByText(/Not every submission could be loaded/).count(), 0)
  // One row per contact: Casey's two submissions (typed "Casey NoEmail" and "casey noemail")
  // used to be two rows here; now Casey is one row with "2 submissions", newest activity first.
  const recent = page.locator('.recent-lead')
  assert.equal(await recent.count(), 5)
  const recentText = (await recent.locator('.ui-person__text strong').allInnerTexts()).map((text) => text.trim().toLowerCase())
  assert.deepEqual(recentText, ['alex sample', 'casey noemail', 'blair single', 'drew other', 'eli unknown'])
  assert.match(await recent.nth(0).innerText(), /Alex Sample[\s\S]*3 submissions/)
  assert.match(await recent.nth(1).innerText(), /2 submissions/)
  assert.match(await recent.nth(2).innerText(), /1 submission$/m)
  const caseyLatest = syntheticLeads.find((lead) => lead.first_name === 'casey' && lead.created_at.startsWith('2026-11-25'))!
  assert.equal(await recent.nth(1).getAttribute('href'), `/leads/${caseyLatest.id}`)
  // The row shows the contact's latest ZIP, status and date.
  const caseyRow = page.locator('.ui-table--recent tbody tr').nth(1)
  assert.match(await caseyRow.innerText(), /46201[\s\S]*Contacted[\s\S]*Nov 25, 2026/)
  // Leads by status counts each contact once, by its latest submission (sums to Total Contacts).
  const statusPanel = page.locator('.ui-panel', { has: page.getByRole('heading', { name: 'Leads by status' }) })
  await statusPanel.getByText('30 contacts, by latest submission').waitFor()
  assert.deepEqual(await statusPanel.locator('.ui-bars__value').allInnerTexts(), ['28', '1', '1'])

  // An older submission's link (a bookmark or notification) still opens Casey with THAT submission expanded.
  const caseyFirst = syntheticLeads.find((lead) => lead.first_name === 'Casey' && lead.created_at.startsWith('2026-11-15'))!
  await page.goto(`${origin}/leads/${caseyFirst.id}`, { waitUntil: 'networkidle' })
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'casey noemail' }).waitFor()
  assert.equal(await dialog.locator(`#lead-submission-${caseyFirst.id} .lead-submission__toggle`).getAttribute('aria-expanded'), 'true')
  assert.equal(await dialog.locator('.lead-submission__toggle[aria-expanded="true"]').count(), 1)
  assert.match(await dialog.locator(`#lead-submission-${caseyFirst.id}`).innerText(), /Submission 1 of 2/)
  await page.keyboard.press('Escape')

  // The newest submission opens Alex with submission 3 of 3 expanded.
  await page.goto(`${origin}/dashboard`, { waitUntil: 'networkidle' })
  await recent.nth(0).click()
  await page.waitForURL(`${origin}/leads/${alexLatestId}`)
  assert.equal(await page.getByRole('dialog').locator(`#lead-submission-${alexLatestId} .lead-submission__toggle`).getAttribute('aria-expanded'), 'true')
  assert.deepEqual(supabase.writes, [])
  await page.close()
})

test('admin dashboard counts contacts per dealership and submissions, and lead notifications open that submission', async () => {
  const page = await browser!.newPage({ viewport: { width: 1440, height: 1000 } })
  const supabase = await installSupabase(page, 'hgi')
  await signIn(page, /\/admin/)
  await page.getByRole('heading', { name: 'Home Guard Admin Dashboard' }).waitFor()
  await page.getByText('Every Door Builder submission · 34 with status New').waitFor()
  const adminMetrics = leadContactMetrics(groupLeadsByContact(syntheticLeads), reportingNow)
  assert.deepEqual(await metricValues(page), {
    'Total Dealers': '2',
    'Active Dealers': '2',
    'Pending URL Requests': '0',
    'Total Contacts': '33',
    'New Contacts This Month': String(adminMetrics.newContactsThisMonth),
    'New Contacts Last 30 Days': '11',
    'Total Submissions': '38',
  })
  assert.equal(adminMetrics.newContactsThisMonth, 9)
  await page.getByText(`${adminMetrics.submissionsThisMonth} submissions this month`, { exact: true }).waitFor()
  await page.getByText(`${adminMetrics.submissionsLast30Days} submissions in 30 days`, { exact: true }).waitFor()

  // Recent contacts: one row per person per dealership. Alex at Prairie (2 submissions) and
  // Gale (HGI direct, 2 submissions) each used to fill two rows of "Recent submissions".
  const recentRows = page.locator('tr.recent-contact')
  assert.equal(await recentRows.count(), 8)
  const recentNames = (await recentRows.locator('.ui-person__text strong').allInnerTexts()).map((name) => name.toLowerCase())
  assert.deepEqual(recentNames, ['alex sample', 'alex sample', 'casey noemail', 'gale direct', 'frankie prairie', 'blair single', 'drew other', 'eli unknown'])
  assert.deepEqual(await recentRows.evaluateAll((rows) => rows.slice(0, 2).map((row) => row.children[1].textContent)), ['Northwind Doors (TEST)', 'Prairie Sample Windows (TEST)'])
  assert.match(await recentRows.nth(1).innerText(), /2 submissions[\s\S]*Sold/)
  assert.match(await recentRows.nth(3).innerText(), /Gale Direct[\s\S]*2 submissions[\s\S]*HGI direct/)
  const statusPanel = page.locator('.ui-panel', { has: page.getByRole('heading', { name: 'Leads by status' }) })
  await statusPanel.getByText('33 contacts, by latest submission').waitFor()
  assert.deepEqual(await statusPanel.locator('.ui-bars__value').allInnerTexts(), ['30', '1', '1', '1'])
  const notification = page.locator('.notification-item', { hasText: 'Alex Sample' }).first()
  await notification.waitFor()
  await notification.click()
  await page.waitForURL(/\/admin\/leads\//)
  const leadId = page.url().split('/').pop()!
  await page.getByRole('dialog').locator(`#lead-submission-${leadId} .lead-submission__toggle[aria-expanded="true"]`).waitFor()
  // Opening a notification records it as read (existing behavior); nothing writes to leads.
  assert.deepEqual(supabase.writes.filter((write) => !write.endsWith('/rest/v1/notification_reads')), [])
  await page.close()
})

// More than 1,000 submissions: every one is loaded (several requests of 1,000), so the
// dashboard, the Leads table, exports and old deep links all see the full history.
const bulkA = bulkSyntheticLeads(1234, dealerA, 'bbbbbbbb')
const bulkB = bulkSyntheticLeads(1100, dealerB, 'cccccccc')
const bulkHgi = bulkSyntheticLeads(900, null, 'dddddddd')

function expectedCounts(leads: Lead[]) {
  const metrics = leadContactMetrics(groupLeadsByContact(leads), reportingNow)
  const format = (value: number) => String(value)
  return { metrics, format }
}

test('dealer: more than 1,000 submissions all load, with matching dashboard, table, export and old links', async () => {
  const leads = [...syntheticLeads, ...bulkA, ...bulkB]
  const dealerLeads = leads.filter((lead) => lead.dealer_id === dealerA)
  const { metrics, format } = expectedCounts(dealerLeads)
  assert.ok(dealerLeads.length > 1000)
  const page = await browser!.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
  const supabase = await installSupabase(page, 'dealer_admin', { leads })
  await signIn(page, /\/dashboard/)
  await page.getByRole('heading', { name: 'Recent Contacts' }).waitFor()
  await page.locator('.metric-card strong', { hasText: String(metrics.totalSubmissions) }).waitFor({ timeout: 90000 })
  assert.deepEqual(await metricValues(page), {
    'Total Contacts': String(metrics.totalContacts),
    'New Contacts This Month': String(metrics.newContactsThisMonth),
    'New Contacts Last 30 Days': String(metrics.newContactsLast30Days),
    'Total Submissions': String(metrics.totalSubmissions),
  })
  assert.equal(metrics.totalSubmissions, 33 + 1234)
  // Several pages, each capped at 1,000, newest first with the id tie-break, scoped to this dealer.
  assert.ok(supabase.leadRequests.length >= 3)
  assert.ok(supabase.leadRequests.every((params) => params.get('limit') === '1000' && params.get('order') === 'created_at.desc,id.desc' && params.get('dealer_id') === `eq.${dealerA}`))
  assert.equal(await page.getByText(/Not every submission could be loaded/).count(), 0)

  // The notification drawer shows a page at a time.
  await page.getByRole('button', { name: /Open notifications/ }).click()
  const drawer = page.locator('.notification-drawer')
  assert.equal(await drawer.locator('.notification-drawer__item').count(), 25)
  const newCount = dealerLeads.filter((lead) => lead.status === 'new').length
  await drawer.getByRole('button', { name: `Show older notifications (${newCount - 25} more)` }).click()
  assert.equal(await drawer.locator('.notification-drawer__item').count(), 50)
  await page.getByRole('button', { name: 'Close notifications' }).first().click()

  await page.goto(`${origin}/leads`, { waitUntil: 'networkidle' })
  await page.getByText(`Showing 1–25 of ${format(metrics.totalContacts)} contacts (${format(metrics.totalSubmissions)} submissions)`).waitFor()
  const submissionsCsv = await csvRows(page, 'Export Submissions')
  assert.equal(submissionsCsv.length, 1 + metrics.totalSubmissions)
  const contactsCsv = await csvRows(page, 'Export Contacts')
  assert.equal(contactsCsv.length, 1 + metrics.totalContacts)
  // Search finds a contact whose submissions are all older than the newest 1,000.
  const oldest = [...bulkA].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))[0]
  await page.getByLabel('Search leads').fill(oldest.email)
  await page.getByText(/Showing 1–1 of 1 contact/).waitFor()
  // An old deep link still opens that submission expanded.
  await page.goto(`${origin}/leads/${oldest.id}`, { waitUntil: 'networkidle' })
  await page.getByRole('dialog').locator(`#lead-submission-${oldest.id} .lead-submission__toggle[aria-expanded="true"]`).waitFor()
  assert.deepEqual(supabase.writes, [])
  await page.close()
})

test('admin: more than 1,000 submissions across dealerships all load, with matching dashboard, table and exports', async () => {
  const leads = [...syntheticLeads, ...bulkA, ...bulkB, ...bulkHgi]
  const { metrics, format } = expectedCounts(leads)
  const page = await browser!.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
  const supabase = await installSupabase(page, 'hgi', { leads })
  await signIn(page, /\/admin/)
  await page.getByRole('heading', { name: 'Home Guard Admin Dashboard' }).waitFor()
  await page.locator('.metric-card strong', { hasText: String(metrics.totalSubmissions) }).waitFor({ timeout: 90000 })
  const values = await metricValues(page)
  assert.equal(values['Total Contacts'], String(metrics.totalContacts))
  assert.equal(values['New Contacts Last 30 Days'], String(metrics.newContactsLast30Days))
  assert.equal(values['Total Submissions'], String(leads.length))
  assert.ok(supabase.leadRequests.length >= 4)
  await page.goto(`${origin}/admin/leads`, { waitUntil: 'networkidle' })
  await page.getByText(`Showing 1–25 of ${format(metrics.totalContacts)} contacts (${format(leads.length)} submissions)`).waitFor()
  assert.equal((await csvRows(page, 'Export Submissions')).length, 1 + leads.length)
  assert.equal((await csvRows(page, 'Export Contacts')).length, 1 + metrics.totalContacts)
  await page.getByLabel('Dealer', { exact: true }).selectOption(dealerB)
  const dealerBContacts = groupLeadsByContact(leads.filter((lead) => lead.dealer_id === dealerB)).length
  await page.getByText(new RegExp(`Showing 1–25 of ${format(dealerBContacts)} contacts`)).waitFor()
  assert.deepEqual(supabase.writes, [])
  await page.close()
})

test('admin notifications: unread first, read kept as history, older paged, and viewing a submission marks it read', async () => {
  // 1,040 older receipts plus 10 for the newest New leads, stored last by id, so a reader
  // that stopped at 1,000 receipts would show those 10 as unread again.
  const newLeads = syntheticLeads.filter((lead) => lead.status === 'new').sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
  const readIds = new Set(newLeads.slice(0, 10).map((lead) => lead.id))
  const receipts: Receipt[] = [
    ...Array.from({ length: 1040 }, (_, index) => ({ id: `eeeeeeee-0000-4000-8000-${String(index).padStart(12, '0')}`, user_id: userId, notification_type: 'lead', source_id: `99999999-0000-4000-8000-${String(index).padStart(12, '0')}`, source_version: '' })),
    ...[...readIds].map((sourceId, index) => ({ id: `fafafafa-0000-4000-8000-${String(index).padStart(12, '0')}`, user_id: userId, notification_type: 'lead', source_id: sourceId, source_version: '' })),
  ]
  const unread = newLeads.length - readIds.size
  const page = await browser!.newPage({ viewport: { width: 1440, height: 1000 } })
  const supabase = await installSupabase(page, 'hgi', { receipts })
  await signIn(page, /\/admin/)
  await page.getByRole('heading', { name: 'Home Guard Admin Dashboard' }).waitFor()
  const list = page.locator('.admin-notifications')
  await list.getByText(`${unread} unread`).waitFor()
  assert.equal(await page.locator('.notification-badge').innerText(), String(unread))
  assert.equal(await list.locator('.notification-item').count(), 25)
  // Unread first: the first `unread` rows have no Read tag; read ones follow as history.
  assert.equal(await list.locator('.notification-item').nth(unread - 1).locator('.notification-read-tag').count(), 0)
  assert.equal(await list.locator('.notification-item').nth(unread).locator('.notification-read-tag').count(), 1)
  await list.getByRole('button', { name: `Show older notifications (${newLeads.length - 25} more)` }).click()
  assert.equal(await list.locator('.notification-item').count(), newLeads.length)
  assert.equal(await list.locator('.notification-read-tag').count(), readIds.size)

  // Viewing an unread submission from All Leads (a deep link opens it expanded) marks only
  // that notification read. It writes a read receipt and never touches the lead itself.
  const viewed = newLeads[readIds.size]
  await page.goto(`${origin}/admin/leads/${viewed.id}`, { waitUntil: 'networkidle' })
  const dialog = page.getByRole('dialog')
  await dialog.locator(`#lead-submission-${viewed.id} .lead-submission__toggle[aria-expanded="true"]`).waitFor()
  await page.waitForFunction(() => document.querySelector('.notification-badge')?.textContent !== null)
  await page.locator('.notification-badge', { hasText: String(unread - 1) }).waitFor()
  assert.equal(supabase.receiptWrites.filter((body) => body.source_id === viewed.id).length, 1)
  assert.match(await dialog.locator(`#lead-submission-${viewed.id}`).innerText(), /New/)
  assert.ok(supabase.writes.every((write) => write === 'POST /rest/v1/notification_reads'))
  assert.ok(supabase.receiptWrites.every((body) => body.notification_type === 'lead' && Object.keys(body).sort().join() === 'notification_type,source_id,source_version'))
  await page.keyboard.press('Escape')

  // After a reload it is still read, and still listed as history.
  await page.goto(`${origin}/admin`, { waitUntil: 'networkidle' })
  await list.getByText(`${unread - 1} unread`).waitFor()
  await list.getByRole('button', { name: /Show older notifications/ }).click()
  assert.equal(await list.locator('.notification-read-tag').count(), readIds.size + 1)
  assert.equal(await list.locator('.notification-item').count(), newLeads.length)
  await page.close()
})

// Every role, desktop and phone: contact lists show each person once per dealership, the
// counts agree, nothing scrolls sideways, and nothing is written.
test('all four roles see each contact once, with matching counts, on desktop and mobile', async () => {
  const cases = [
    { role: 'super_admin', landing: /\/admin/, base: '/admin', contacts: 33, submissions: 38, recentRows: 'tr.recent-contact', recent: 8 },
    { role: 'hgi', landing: /\/admin/, base: '/admin', contacts: 33, submissions: 38, recentRows: 'tr.recent-contact', recent: 8 },
    { role: 'dealer_admin', landing: /\/dashboard/, base: '', contacts: 30, submissions: 33, recentRows: '.recent-lead', recent: 5 },
    { role: 'member', landing: /\/dashboard/, base: '', contacts: 30, submissions: 33, recentRows: '.recent-lead', recent: 5 },
  ] as const
  for (const item of cases) {
    for (const width of [1440, 390]) {
      const page = await browser!.newPage({ viewport: { width, height: 900 } })
      const supabase = await installSupabase(page, item.role)
      await signIn(page, item.landing)
      await page.locator('.metric-card strong', { hasText: String(item.submissions) }).waitFor()
      const values = await metricValues(page)
      assert.equal(values['Total Contacts'], String(item.contacts), `${item.role} ${width}`)
      assert.equal(values['Total Submissions'], String(item.submissions), `${item.role} ${width}`)
      assert.ok(values['New Contacts This Month'] && values['New Contacts Last 30 Days'], `${item.role} has both new-contact KPIs`)
      const recent = page.locator(item.recentRows)
      assert.equal(await recent.count(), item.recent)
      const keys = await recent.evaluateAll((elements) => elements.map((element) => {
        const row = element.closest('tr') ?? element
        return `${row.querySelector('.ui-person__text strong')?.textContent?.toLowerCase()}|${row.children[1]?.textContent ?? ''}`
      }))
      assert.equal(new Set(keys).size, keys.length, `${item.role} ${width}: nobody twice in Recent Contacts`)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${item.role} ${width}: no sideways scroll on the dashboard`)

      await page.goto(`${origin}${item.base}/leads`, { waitUntil: 'networkidle' })
      await page.getByText(`Showing 1–25 of ${item.contacts} contacts (${item.submissions} submissions)`).waitFor()
      const alexRows = rows(page).filter({ hasText: 'Alex Sample' })
      assert.equal(await alexRows.count(), item.base ? 2 : 1, 'Alex once per dealership')
      assert.match(await alexRows.first().locator('td[data-label="Submissions"]').innerText(), /^\s*\d submissions?/)
      assert.equal(await page.getByRole('button', { name: 'Export Submissions', exact: true }).count(), 1)
      assert.equal(await page.getByRole('button', { name: 'Export Contacts', exact: true }).count(), 1)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${item.role} ${width}: no sideways scroll on Leads`)
      if (!item.base) {
        // Dealer roles never receive another dealership's submissions.
        assert.ok(supabase.leadRequests.every((params) => params.get('dealer_id') === `eq.${dealerA}`))
        assert.equal(await page.getByText('Frankie Prairie').count(), 0)
      }
      assert.ok(supabase.writes.every((write) => write === 'POST /rest/v1/notification_reads'), 'no lead writes')
      await page.close()
    }
  }
})

const viewports = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'mobile', width: 390, height: 844 },
]

async function shootLeads(page: Page, prefix: string, basePath: string, viewport: typeof viewports[number], openRow: string) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.goto(`${origin}${basePath}/dashboard`.replace('/admin/dashboard', '/admin'), { waitUntil: 'networkidle' })
  await page.locator('.metric-card strong').first().waitFor()
  await page.setViewportSize({ width: viewport.width, height: viewport.name === 'mobile' ? 1700 : viewport.height + 300 })
  await shot(page, `${prefix}-dashboard-${viewport.name}`)
  await page.setViewportSize({ width: viewport.width, height: viewport.name === 'mobile' ? 2400 : 1500 })
  await page.goto(`${origin}${basePath}/leads`, { waitUntil: 'networkidle' })
  await page.locator('.lead-contacts-table tbody tr').first().waitFor()
  await shot(page, `${prefix}-leads-${viewport.name}`)
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.locator('.lead-contacts-table tbody tr').filter({ hasText: openRow }).filter({ hasText: 'Alex Sample' }).first().getByRole('button', { name: /View lead history/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('.lead-option-images img').first().waitFor()
  await shot(page, `${prefix}-history-${viewport.name}`)
  await dialog.locator('.lead-submission__toggle').nth(1).click()
  await dialog.locator('.lead-submission__toggle').nth(1).evaluate((toggle) => toggle.scrollIntoView({ block: 'start' }))
  await shot(page, `${prefix}-history-expanded-${viewport.name}`)
  await page.keyboard.press('Escape')
}

test('screenshots of the grouped Leads views and dashboards', { skip: !shots }, async () => {
  for (const [role, prefix, basePath, openRow] of [['dealer_admin', 'dealer', '', 'Alex Sample'], ['hgi', 'admin', '/admin', 'Northwind Doors (TEST)']] as const) {
    const page = await browser!.newPage({ viewport: { width: 1440, height: 1000 } })
    await installSupabase(page, role)
    await signIn(page, role === 'hgi' ? /\/admin/ : /\/dashboard/)
    for (const viewport of viewports) await shootLeads(page, prefix, basePath, viewport, openRow)
    await page.close()
  }
})
