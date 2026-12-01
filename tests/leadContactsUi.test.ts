// Drives the real Portal (dealer and HGI admin) against mocked Supabase responses built
// from synthetic TEST ONLY leads. Nothing reaches a real database or Portal API.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Browser, type Page, type Route } from 'playwright-core'
import { alexLatestId, dealerA, dealerB, syntheticDealers, syntheticLeads } from './fixtures/syntheticLeadContacts.ts'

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

async function installSupabase(page: Page, role: 'dealer_admin' | 'hgi') {
  const writes: string[] = []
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
      const rows = role === 'hgi' ? [{ id: 'admin-1' }] : []
      return fulfill(route, 200, wantsObject ? rows[0] ?? null : rows)
    }
    if (url.pathname === '/rest/v1/rpc/my_dealer_portal_status') return fulfill(route, 200, 'active')
    if (url.pathname.startsWith('/rest/v1/rpc/')) return fulfill(route, 200, role === 'hgi' ? false : [])
    if (url.pathname.startsWith('/rest/v1/dealer_users')) return fulfill(route, 200, role === 'hgi' ? [] : [{ dealer_id: dealerA, role }])
    if (url.pathname.startsWith('/rest/v1/dealers')) {
      const requested = url.searchParams.get('id')?.replace(/^eq\./, '')
      const rows = requested ? dealers.filter((dealer) => dealer.id === requested) : role === 'hgi' ? dealers : dealers.filter((dealer) => dealer.id === dealerA)
      return fulfill(route, 200, wantsObject ? rows[0] ?? null : rows)
    }
    if (url.pathname.startsWith('/rest/v1/leads')) {
      const visible = role === 'hgi' ? syntheticLeads : syntheticLeads.filter((lead) => lead.dealer_id === dealerA)
      const requested = url.searchParams.get('dealer_id')?.replace(/^eq\./, '')
      const rows = requested ? visible.filter((lead) => lead.dealer_id === requested) : visible
      return fulfill(route, 200, [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at)))
    }
    if (url.pathname.startsWith('/rest/v1/')) return fulfill(route, 200, wantsObject ? null : [])
    return fulfill(route, 404, { message: 'not mocked' })
  })
  return { writes }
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
  assert.equal((await alexRow.locator('td[data-label="Submissions"]').innerText()).trim(), '3')
  assert.equal(await page.getByText('Frankie Prairie').count(), 0)
  assert.equal(await page.getByText('Gale Direct').count(), 0)
  assert.equal(await rows(page).filter({ hasText: 'Eli Unknown' }).count(), 2)
  assert.equal((await rows(page).filter({ hasText: 'Casey NoEmail' }).locator('td[data-label="Submissions"]').innerText()).trim(), '2')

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
  assert.match(await rows(page).filter({ hasText: 'Alex Sample' }).locator('td[data-label="Submissions"]').innerText(), /3\s*1 matching/)
  const filteredCsv = await csvRows(page, 'Export Leads')
  assert.equal(filteredCsv.length, 1 + 2)
  await page.getByLabel('Status').selectOption('All')

  // Exports: one row per submission (old format + contact columns) and one row per contact.
  const submissionsCsv = await csvRows(page, 'Export Leads')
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
  const adminCsv = await csvRows(page, 'Export Leads')
  assert.equal(adminCsv.length, 1 + 3)
  assert.match(adminCsv[0], /^"Lead Owner","First Name"/)
  assert.ok(adminCsv.slice(1).every((line) => line.startsWith('"Prairie Sample Windows (TEST)"')))
  await page.getByLabel('Dealer', { exact: true }).selectOption('all')
  assert.equal((await csvRows(page, 'Export Contacts')).length, 1 + 33)

  await page.setViewportSize({ width: 390, height: 844 })
  await rows(page).filter({ hasText: 'Northwind Doors (TEST)' }).filter({ hasText: 'Alex Sample' }).getByRole('button', { name: /View lead history/ }).click()
  await page.getByRole('dialog').getByRole('heading', { name: 'Alex Sample' }).waitFor()
  await page.getByRole('dialog').locator('.lead-submission__toggle').nth(1).click()
  assert.deepEqual(supabase.writes, [], 'the admin Leads page never writes')
  await page.close()
})

test('dealer dashboard counts contacts and submissions, and Recent Submissions open that submission', async () => {
  const page = await browser!.newPage({ viewport: { width: 1440, height: 1000 } })
  const supabase = await installSupabase(page, 'dealer_admin')
  await signIn(page, /\/dashboard/)
  await page.getByRole('heading', { name: 'Recent Submissions' }).waitFor()
  assert.deepEqual(await metricValues(page), {
    'Total Contacts': '30',
    'New Contacts This Month': '6',
    'New Contacts Last 30 Days': '8',
    'Total Submissions': '33',
  })
  await page.getByText('First submission this month · 9 submissions this month').waitFor()
  await page.getByText('First submission in the last 30 days · 11 submissions in 30 days').waitFor()
  await page.getByText('Every Door Builder submission · 30 with status New').waitFor()
  assert.equal(await page.getByText(/Older submissions are not included/).count(), 0)
  const recent = page.locator('.recent-lead')
  assert.equal(await recent.count(), 5)
  assert.match(await recent.nth(0).innerText(), /Alex Sample[\s\S]*3 submissions from this contact/)

  // The older of Casey's two submissions: the link opens Casey with THAT submission expanded.
  const caseyFirst = syntheticLeads.find((lead) => lead.first_name === 'Casey' && lead.created_at.startsWith('2026-11-15'))!
  await page.locator(`a.recent-lead[href="/leads/${caseyFirst.id}"]`).click()
  await page.waitForURL(`${origin}/leads/${caseyFirst.id}`)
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
  assert.deepEqual(await metricValues(page), {
    'Total Dealers': '2',
    'Active Dealers': '2',
    'Pending URL Requests': '0',
    'Total Contacts': '33',
    'New Contacts Last 30 Days': '11',
    'Total Submissions': '38',
  })
  await page.getByText('First submission in the last 30 days · 9 this month').waitFor()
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
