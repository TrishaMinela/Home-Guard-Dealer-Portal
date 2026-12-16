// Page tutorials: the ⓘ Tutorial button beside every page title, its per-page, per-role content, and the popup behavior.
// Synthetic TEST ONLY users and dealers. Every Supabase request is answered locally; nothing reaches a real project,
// and no invitation or reset email is sent.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import playwright, { type Browser, type BrowserContext, type Page, type Route } from 'playwright-core'
import {
  PAGE_TUTORIALS,
  pageKeyFor,
  pageTutorialFor,
  type PageKey,
} from '../src/features/welcome-tutorial/pageTutorials.ts'
import type { TutorialRole } from '../src/features/welcome-tutorial/tutorial.ts'

const port = 6411
const origin = `http://127.0.0.1:${port}`
const supabaseOrigin = 'https://example.supabase.co'
const shots = process.env.PAGE_TUTORIALS_SHOTS ?? ''
let server: ChildProcess | undefined
let browser: Browser | undefined

async function startServer() {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabaseOrigin, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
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

const ROLES: readonly TutorialRole[] = ['super_admin', 'billing_admin', 'hgi_representative', 'dealer_admin', 'member']
const HGI = ['super_admin', 'billing_admin', 'hgi_representative'] as const
const BILLING = ['super_admin', 'billing_admin'] as const

// ---------- What each role can open (the same guards the layouts use) ----------
const DEALER_ID_PATH = '99999999-0000-4000-8000-000000000073'
// roles: who gets a walkthrough. reach: who can open it with this test's mocked account, when that is narrower
// (a Super Admin only reaches /admin/billing when they are also an internal billing admin).
const ROUTES: Array<{ path: string; key: PageKey; roles: readonly TutorialRole[]; reach?: readonly TutorialRole[] }> = [
  { path: '/leads', key: 'dealer_leads', roles: ['dealer_admin', 'member'] },
  { path: '/marketing', key: 'dealer_marketing', roles: ['dealer_admin', 'member'] },
  { path: '/company', key: 'dealer_company', roles: ['dealer_admin'] },
  { path: '/company/branding', key: 'dealer_branding', roles: ['dealer_admin'] },
  { path: '/company/team', key: 'dealer_team', roles: ['dealer_admin'] },
  { path: '/admin/dealers', key: 'admin_dealers', roles: HGI },
  { path: '/admin/dealers/new', key: 'admin_dealer_add', roles: HGI },
  { path: `/admin/dealers/${DEALER_ID_PATH}`, key: 'admin_dealer_overview', roles: HGI },
  { path: `/admin/dealers/${DEALER_ID_PATH}/company`, key: 'admin_dealer_company', roles: HGI },
  { path: `/admin/dealers/${DEALER_ID_PATH}/branding`, key: 'admin_dealer_branding', roles: HGI },
  { path: `/admin/dealers/${DEALER_ID_PATH}/leads`, key: 'admin_dealer_leads', roles: HGI },
  { path: `/admin/dealers/${DEALER_ID_PATH}/visualizer`, key: 'admin_dealer_visualizer', roles: HGI },
  { path: `/admin/dealers/${DEALER_ID_PATH}/marketing`, key: 'admin_dealer_marketing', roles: ['super_admin'] },
  { path: `/admin/dealers/${DEALER_ID_PATH}/crm`, key: 'admin_dealer_crm', roles: ['super_admin'] },
  { path: `/admin/dealers/${DEALER_ID_PATH}/access`, key: 'admin_dealer_access', roles: BILLING },
  { path: '/admin/leads', key: 'admin_leads', roles: HGI },
  { path: '/admin/marketing-banners', key: 'admin_marketing_banners', roles: HGI },
  { path: '/admin/ai-usage', key: 'admin_ai_usage', roles: HGI },
  { path: '/admin/billing', key: 'admin_billing', roles: BILLING, reach: ['billing_admin'] },
  { path: '/admin/billing/access', key: 'admin_billing_access', roles: BILLING },
  { path: '/admin/inventory', key: 'admin_inventory', roles: HGI },
  { path: '/admin/inventory/review', key: 'admin_inventory_review', roles: HGI },
  { path: '/admin/inventory/door-styles', key: 'admin_door_styles', roles: HGI },
  { path: '/admin/inventory/finishes', key: 'admin_inventory_category', roles: HGI },
  { path: '/admin/users', key: 'admin_users', roles: ['super_admin'] },
]

// ---------- Content: pure checks over the registry ----------

test('every page URL resolves to its page, and the Dashboards (welcome tour) and unknown URLs resolve to nothing', () => {
  for (const route of ROUTES) assert.equal(pageKeyFor(route.path), route.key, route.path)
  assert.equal(pageKeyFor('/leads/abc-123'), 'dealer_leads')
  assert.equal(pageKeyFor('/admin/leads/abc-123'), 'admin_leads')
  assert.equal(pageKeyFor('/admin/dealers/x/company/edit'), 'admin_dealer_company')
  assert.equal(pageKeyFor('/admin/inventory/door-styles/style-1'), 'admin_door_style')
  assert.equal(pageKeyFor('/dashboard'), null)
  assert.equal(pageKeyFor('/admin'), null)
  assert.equal(pageKeyFor('/settings'), null)
  assert.equal(pageKeyFor('/admin/settings'), null)
  assert.equal(pageKeyFor('/nope'), null)
  const registered = new Set(ROUTES.map((route) => route.key))
  for (const key of Object.keys(PAGE_TUTORIALS) as PageKey[]) {
    if (!registered.has(key)) assert.ok(['admin_door_style'].includes(key), `${key} has no route in the matrix`)
  }
})

test('every page has a walkthrough for each role that can open it, and none for a role that cannot', () => {
  for (const route of ROUTES) {
    for (const role of ROLES) {
      const content = pageTutorialFor(role, route.path)
      if (route.roles.includes(role)) {
        assert.ok(content && content.steps.length >= 1, `${role} ${route.path}`)
        assert.equal(content!.key, route.key)
        assert.ok(content!.intro.length > 10 && content!.page.length > 2)
        for (const step of content!.steps) assert.ok(step.title.length > 2 && step.text.length > 15, `${route.key} ${step.title}`)
      } else {
        assert.equal(pageTutorialFor(role, route.path), null, `${role} must not get a walkthrough for ${route.path}`)
      }
    }
  }
})

test('walkthroughs are concise: at most five steps and short text', () => {
  for (const [key, entry] of Object.entries(PAGE_TUTORIALS)) {
    assert.ok(entry.steps.length <= 5, `${key} has ${entry.steps.length} steps`)
    for (const step of entry.steps) assert.ok(step.text.length <= 230, `${key} / ${step.title} is ${step.text.length} characters`)
  }
})

// Words that name a feature a role must never be told about.
const FORBIDDEN: Record<TutorialRole, RegExp> = {
  member: /company details|branding studio|team management|save changes|password|settings|dealer admins manage|invite|billing|home guard admin/i,
  dealer_admin: /billing|home guard admin|crm|all leads|super admin|hgi representative/i,
  hgi_representative: /billing|invite user|crm|set a password|portal administrator|users and permissions|dealer user|team management|super admin/i,
  billing_admin: /invite user|crm|set a password|portal administrator|team management|super admin|manage users/i,
  super_admin: /team management|dealer member|dealer admin/i,
}

test('role filtering: no walkthrough mentions a feature that role cannot use', () => {
  for (const route of ROUTES) {
    for (const role of route.roles) {
      const content = pageTutorialFor(role, route.path, '', '', { hasTeamTab: true })!
      const words = `${content.intro} ${content.steps.map((step) => `${step.title} ${step.text}`).join(' ')}`
      // The Member's note about who adds logos names Dealer Admins on purpose, and that is the one allowed mention.
      const text = role === 'member' ? words.replace(/A Dealer Admin at your dealership adds or changes logos\./, '') : words
      assert.doesNotMatch(text, FORBIDDEN[role], `${role} on ${route.path}`)
    }
  }
})

test('Dealer Members get a walkthrough only on the pages they can open, and their Marketing text sends logo changes to a Dealer Admin', () => {
  assert.deepEqual(ROUTES.filter((route) => pageTutorialFor('member', route.path)).map((route) => route.path), ['/leads', '/marketing'])
  const member = pageTutorialFor('member', '/marketing')!
  const admin = pageTutorialFor('dealer_admin', '/marketing')!
  assert.ok(member.steps.some((step) => step.title === 'Need a logo added?'))
  assert.ok(!admin.steps.some((step) => step.title === 'Need a logo added?'))
  assert.ok(admin.steps.some((step) => step.title === 'Your logos'))
})

test('billing and access pages describe only what each internal role can do', () => {
  const titles = (role: TutorialRole, path: string) => pageTutorialFor(role, path)!.steps.map((step) => step.title)
  assert.ok(titles('super_admin', '/admin/billing/access').includes('Portal administrators'))
  assert.ok(!titles('billing_admin', '/admin/billing/access').includes('Portal administrators'))
  assert.ok(titles('super_admin', `/admin/dealers/x/access`).includes('Set a password'))
  assert.ok(!titles('billing_admin', `/admin/dealers/x/access`).includes('Set a password'))
  assert.equal(pageTutorialFor('hgi_representative', '/admin/dealers/x/access'), null)
  assert.equal(pageTutorialFor('hgi_representative', '/admin/billing/access'), null)
  assert.ok(pageTutorialFor('billing_admin', '/admin/ai-usage')!.steps.some((step) => step.title === 'Provider activity and cost'))
  assert.ok(!pageTutorialFor('hgi_representative', '/admin/ai-usage')!.steps.some((step) => step.title === 'Provider activity and cost'))
})

test('Leads walkthroughs explain contacts vs submissions and name both export buttons exactly as the pages label them', () => {
  for (const [role, path, source] of [['dealer_admin', '/leads', 'src/pages/LeadsPage.tsx'], ['member', '/leads', 'src/pages/LeadsPage.tsx'], ['super_admin', '/admin/leads', 'src/pages/AdminLeadsPage.tsx'], ['hgi_representative', '/admin/leads', 'src/pages/AdminLeadsPage.tsx']] as const) {
    const steps = pageTutorialFor(role, path)!.steps
    const text = steps.map((step) => `${step.title} ${step.text}`).join(' ')
    assert.match(text, /contact/i)
    assert.match(text, /submission/i)
    assert.match(text, /Export Submissions/)
    assert.match(text, /Export Contacts/)
    const page = readFileSync(source, 'utf8')
    assert.match(page, /Export Submissions\n/)
    assert.match(page, /Export Contacts\n/)
    assert.doesNotMatch(text, /Export Leads/)
  }
})

test('Company Profile covers Company Details, Website Branding Studio and Website Address; Team Management joins when its tab exists', () => {
  const without = pageTutorialFor('dealer_admin', '/company')!.steps.map((step) => step.title)
  assert.deepEqual(without, ['Company Details', 'Website Branding Studio', 'Website Address', 'Installation code'])
  const withTab = pageTutorialFor('dealer_admin', '/company', '', '', { hasTeamTab: true })!.steps.map((step) => step.title)
  assert.deepEqual(withTab, ['Company Details', 'Website Branding Studio', 'Website Address', 'Installation code', 'Team Management'])
  assert.equal(pageTutorialFor('member', '/company'), null)
  // The Team Management tab itself, however it is routed.
  for (const [path, search, hash] of [['/company/team', '', ''], ['/company/team-management', '', ''], ['/company', '?tab=team', ''], ['/company', '', '#team-management']] as const) {
    assert.equal(pageTutorialFor('dealer_admin', path, search, hash)!.key, 'dealer_team', `${path}${search}${hash}`)
    assert.equal(pageTutorialFor('member', path, search, hash), null)
  }
  assert.equal(pageTutorialFor('dealer_admin', '/company', '', '', { hasTeamTab: true, teamTabActive: true })!.key, 'dealer_team')
})

test('the Team Management walkthrough names the controls the real tab has, and the last-admin rule it enforces', () => {
  const page = readFileSync('src/pages/DealerTeamPage.tsx', 'utf8')
  const modal = readFileSync('src/features/dealer-team/InviteTeamMemberModal.tsx', 'utf8')
  const steps = pageTutorialFor('dealer_admin', '/company/team')!.steps
  const text = steps.map((step) => `${step.title} ${step.text}`).join(' ')
  for (const label of ['Resend', 'Cancel Invite', 'Remove']) assert.ok(page.includes(`>${label}</button>`) || page.includes(`'${label}'`), label)
  for (const label of ['Make Admin', 'Make Member']) assert.ok(page.includes(`'${label}'`), label)
  assert.ok(page.includes('>Invite User</button>') || page.includes('Invite User'))
  assert.ok(modal.includes('Send Invitation'))
  for (const phrase of ['Invite User', 'Dealer Admin', 'Dealer Member', 'Send Invitation', 'Resend', 'Cancel Invite', 'Make Admin', 'Make Member', 'Remove', 'last Dealer Admin']) {
    assert.ok(text.toLowerCase().includes(phrase.toLowerCase()), phrase)
  }
  assert.match(text, /can’t be removed or made a Dealer Member/)
  assert.deepEqual(steps.map((step) => step.title), ['Your team', 'Invite User', 'Resend or Cancel Invite', 'Make Admin, Make Member or Remove', 'The last Dealer Admin'])
})

test('the code that decides this stays out of other teams’ files: no page imports the tutorial registry, and nothing here reads Team Management code', () => {
  const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? sources(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [])
  for (const file of sources('src/pages')) assert.doesNotMatch(readFileSync(file, 'utf8'), /pageTutorials/, file)
  assert.doesNotMatch(readFileSync('src/components/PageTutorial.tsx', 'utf8'), /DealerTeam|TeamManagement(Page|Tab)|from '\.\.\/pages\//)
})

test('every page heading is inside the shared title row (PageHeader), so the button sits beside it', () => {
  // Headings that are not page titles: error states and the dashboards, which keep the welcome-tour button.
  const allowed: Record<string, number> = { 'BillingClientPage.tsx': 1, 'PlaceholderPage.tsx': 1, 'BrandingStudioPage.tsx': 2, 'DashboardPage.tsx': 1, 'EditDealerPage.tsx': 1, 'DealerDetailPage.tsx': 1 }
  const bare: string[] = []
  for (const file of readdirSync('src/pages').filter((name) => name.endsWith('.tsx'))) {
    const source = readFileSync(join('src/pages', file), 'utf8')
    const headings = source.match(/<h1[ >]/g)?.length ?? 0
    const wrapped = source.match(/<PageTitleRow>\s*<h1[ >]/g)?.length ?? 0
    if (headings - wrapped > (allowed[file] ?? 0)) bare.push(`${file}: ${headings - wrapped}`)
  }
  assert.deepEqual(bare, [])
})

// ---------- The real app (mocked Supabase) ----------

const userId = '77777777-0000-4000-8000-000000000073'
const email = 'new.admin@sampledoors.example'
const dealerId = '99999999-0000-4000-8000-000000000073'
const dealer = {
  id: dealerId, company_name: 'Tutorial Sample Doors (TEST ONLY)', slug: 'tutorial-sample-test', logo_url: null, logo_light_url: null,
  logo_generated_light_url: null, logo_placement: 'header', primary_contact_name: 'Sample Owner', email: 'office@sampledoors.example',
  phone: '555-0100', website: 'https://sampledoors.example', address: '1 Example Way', city: 'Sample City', state: 'IN', zip: '46000',
  primary_color: '#0d666c', secondary_color: '#05040b', is_active: true, created_at: '2026-01-01T00:00:00.000Z', requested_slug: null,
  slug_request_status: null, slug_requested_at: null,
}
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' }

type Account = { password: string; metadata: Record<string, unknown>; userUpdates: Array<Record<string, unknown>>; dataWrites: string[] }

function fulfill(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: 'application/json', headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

// One synthetic account shared by every browser context, like the real Auth server: user_metadata updates merge keys.
function newAccount(metadata: Record<string, unknown> = { full_name: 'Sample Admin' }): Account {
  return { password: 'Sample-start-1', metadata, userUpdates: [], dataWrites: [] }
}

async function installSupabase(context: BrowserContext, account: Account, role: TutorialRole = 'dealer_admin') {
  const hgi = role === 'hgi_representative' || role === 'billing_admin' || role === 'super_admin'
  const user = () => ({ id: userId, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: '2026-12-01T00:00:00.000Z', app_metadata: { provider: 'email' }, user_metadata: { ...account.metadata }, created_at: '2026-12-01T00:00:00.000Z' })
  const session = () => ({ access_token: 'test-access-token', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: user() })
  await context.route(`${supabaseOrigin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (url.pathname.startsWith('/rest/v1/') && !url.pathname.startsWith('/rest/v1/rpc/') && request.method() !== 'GET' && request.method() !== 'HEAD') account.dataWrites.push(`${request.method()} ${url.pathname}`)
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const body = JSON.parse(request.postData() || '{}') as { email?: string; password?: string }
      if (body.email !== email || body.password !== account.password) return fulfill(route, 400, { code: 'invalid_credentials', error_code: 'invalid_credentials', message: 'Invalid login credentials' })
      return fulfill(route, 200, session())
    }
    if (url.pathname === '/auth/v1/token') return fulfill(route, 200, session())
    if (url.pathname === '/auth/v1/user' && request.method() === 'GET') return fulfill(route, 200, user())
    if (url.pathname === '/auth/v1/user' && request.method() === 'PUT') {
      const body = JSON.parse(request.postData() || '{}') as { password?: string; data?: Record<string, unknown> }
      account.userUpdates.push(Object.fromEntries(Object.entries(body).filter(([key]) => key === 'password' || key === 'data')))
      if (body.password) account.password = body.password
      if (body.data) account.metadata = { ...account.metadata, ...body.data }
      return fulfill(route, 200, user())
    }
    if (url.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: cors, body: '' })
    if (url.pathname.startsWith('/auth/v1/')) return fulfill(route, 404, { message: `unexpected auth call ${url.pathname}` })
    const wantsObject = (request.headers().accept || '').includes('application/vnd.pgrst.object+json')
    if (url.pathname.startsWith('/rest/v1/home_guard_admins')) return fulfill(route, 200, hgi ? (wantsObject ? { id: 'sample-admin-row' } : [{ id: 'sample-admin-row' }]) : wantsObject ? null : [])
    if (url.pathname.startsWith('/rest/v1/billing_internal_admins')) return fulfill(route, 200, role === 'billing_admin' ? (wantsObject ? { id: 'sample-billing-row' } : [{ id: 'sample-billing-row' }]) : wantsObject ? null : [])
    if (url.pathname === '/rest/v1/rpc/is_billing_access_manager') return fulfill(route, 200, role === 'super_admin')
    if (url.pathname === '/rest/v1/rpc/my_dealer_portal_status') return fulfill(route, 200, [{ dealer_id: dealerId, is_active: true }])
    if (url.pathname.startsWith('/rest/v1/rpc/')) return fulfill(route, 200, [])
    if (url.pathname.startsWith('/rest/v1/dealer_users')) return fulfill(route, 200, wantsObject ? { dealer_id: dealerId, role } : [{ dealer_id: dealerId, role }])
    if (url.pathname.startsWith('/rest/v1/dealers')) return fulfill(route, 200, wantsObject ? dealer : [dealer])
    if (url.pathname.startsWith('/rest/v1/')) return fulfill(route, 200, wantsObject ? null : [])
    return fulfill(route, 404, { message: 'not mocked' })
  })
}

const dialogOf = (page: Page) => page.getByRole('dialog', { name: /Welcome to Your Dealer Portal/ })

async function signIn(page: Page, password: string) {
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  assert.equal(await dialogOf(page).count(), 0, 'never on the sign-in page')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await page.getByRole('heading', { name: `Welcome, ${dealer.company_name}` }).waitFor()
}



async function signInAdmin(page: Page, password: string) {
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await page.getByRole('heading', { name: 'Home Guard Admin Dashboard' }).waitFor()
}

const COMPLETED = { hgi_welcome_tutorial: { version: 1, status: 'completed', updated_at: '2026-12-02T15:00:00.000Z' } }
const isHgi = (role: TutorialRole) => (HGI as readonly string[]).includes(role)

async function openApp(role: TutorialRole, width: number, height = 900, metadata: Record<string, unknown> = COMPLETED) {
  const account = newAccount(metadata)
  const context = await browser!.newContext({ viewport: { width, height } })
  await installSupabase(context, account, role)
  // The Home Guard Settings page needs its one settings row to show its heading (registered last, so it answers first).
  await context.route('**/rest/v1/home_guard_settings*', (route) => fulfill(route, 200, {
    id: 'settings-1', company_name: 'Home Guard Industries (TEST ONLY)', logo_url: null, logo_light_url: null, email: 'info@example.test',
    phone: '555-0100', website: 'https://example.test', address: '1 Example Way', city: 'Sample City', state: 'IN', zip: '46000',
    primary_color: '#0d666c', secondary_color: '#05040b', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
  }))
  const page = await context.newPage()
  if (isHgi(role)) await signInAdmin(page, 'Sample-start-1')
  else await signIn(page, 'Sample-start-1')
  await page.waitForTimeout(300)
  return { page, context, account }
}

async function visit(page: Page, path: string) {
  await page.goto(`${origin}${path}`, { waitUntil: 'load' })
}

const pageButton = (page: Page) => page.locator('main .tutorial-help--page')
const popup = (page: Page) => page.locator('dialog.page-tutorial[open]')

async function stepTitlesOf(page: Page) {
  const titles: string[] = []
  const dialog = popup(page)
  for (let index = 0; index < 8; index += 1) {
    titles.push((await dialog.locator('h3').innerText()).trim())
    const next = dialog.getByRole('button', { name: 'Next', exact: true })
    if (await next.count() === 0) break
    await next.click()
  }
  return titles
}

for (const role of ROLES) {
  test(`${role}: the Tutorial button is on every page they can open, opens that page’s walkthrough, and only the role’s steps`, async () => {
    const { page, context } = await openApp(role, 1440)
    for (const route of ROUTES.filter((item) => (item.reach ?? item.roles).includes(role))) {
      await visit(page, route.path)
      await pageButton(page).first().waitFor({ timeout: 15000 }).catch((error) => { throw new Error(`${role} ${route.path}: no Tutorial button (${page.url()})\n${error.message}`) })
      assert.equal(await pageButton(page).count(), 1, `${role} ${route.path}: exactly one Tutorial button`)
      // Beside the title: same row as the heading.
      const sameRow = await page.evaluate(() => {
        const button = document.querySelector('main .tutorial-help--page')!
        const heading = document.querySelector('main h1')!
        return button.parentElement === heading.parentElement
      })
      assert.equal(sameRow, true, `${role} ${route.path}: button beside the title`)
      // Company Profile now has its real Team Management tab, so a Dealer Admin's walkthrough includes that step.
      const expected = pageTutorialFor(role, route.path, '', '', { hasTeamTab: route.key === 'dealer_company' })!
      await pageButton(page).click()
      await popup(page).waitFor()
      assert.equal(await popup(page).getByRole('heading', { level: 2 }).innerText(), expected.page, `${role} ${route.path} title`)
      assert.deepEqual(await stepTitlesOf(page), expected.steps.map((step) => step.title), `${role} ${route.path} steps`)
      await page.keyboard.press('Escape')
      await popup(page).waitFor({ state: 'detached' })
    }
    await context.close()
  })
}

test('a role that cannot open a page gets no page Tutorial button there', async () => {
  for (const role of ['hgi_representative', 'billing_admin', 'member'] as const) {
    const { page, context } = await openApp(role, 1440)
    const blocked = ROUTES.filter((route) => !route.roles.includes(role) && (isHgi(role) ? route.path.startsWith('/admin') : !route.path.startsWith('/admin')))
    for (const route of blocked.slice(0, 6)) {
      await visit(page, route.path)
      await page.waitForTimeout(500)
      assert.equal(await pageButton(page).count(), 0, `${role} ${route.path}`)
    }
    await context.close()
  }
})

test('the Dashboards keep the welcome-tour button (first-login onboarding is unchanged)', async () => {
  for (const [role, path, name] of [['dealer_admin', '/dashboard', 'Open the Dealer Portal tutorial'], ['member', '/dashboard', 'Open the Dealer Portal tutorial']] as const) {
    const { page, context } = await openApp(role, 1440)
    await visit(page, path)
    await page.getByRole('button', { name }).click()
    await page.getByRole('dialog', { name: /Welcome to Your Dealer Portal/ }).waitFor()
    assert.equal(await pageButton(page).count(), 0, 'the Dashboard header has the one welcome button')
    await context.close()
  }
  const { page, context } = await openApp('super_admin', 1440)
  await page.getByRole('button', { name: 'Open the Admin Portal tutorial' }).click()
  await page.getByRole('dialog', { name: 'Welcome to the Home Guard Admin Portal!' }).waitFor()
  await context.close()
})

test('onboarding is preserved: a first sign-in still opens the welcome once; page tutorials never start by themselves, on navigation or after, and save nothing', async () => {
  const pending = { hgi_welcome_tutorial: { version: 1, status: 'pending', updated_at: '2026-12-02T15:00:00.000Z' } }
  const account = newAccount(pending)
  const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
  await installSupabase(context, account, 'dealer_admin')
  const page = await context.newPage()
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('Sample-start-1')
  await page.getByRole('button', { name: 'Sign In' }).click()
  const welcome = page.getByRole('dialog', { name: /Welcome to Your Dealer Portal/ })
  await welcome.waitFor()
  assert.equal(await popup(page).count(), 0, 'only the welcome tutorial is open')
  await welcome.getByRole('button', { name: 'Skip Tutorial' }).click()
  await welcome.waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
  const writes = account.userUpdates.length
  // Move around the Portal with the menu: nothing opens by itself.
  for (const name of ['Leads', 'Marketing Tools', 'Company Profile', 'Dashboard']) {
    await page.getByRole('link', { name, exact: true }).first().click()
    await page.waitForTimeout(500)
    assert.equal(await page.locator('dialog[open]').count(), 0, `nothing opens on ${name}`)
  }
  // Opening and closing a page tutorial saves nothing and does not touch the welcome tutorial's state.
  await page.getByRole('link', { name: 'Leads', exact: true }).first().click()
  await pageButton(page).click()
  await popup(page).waitFor()
  await page.keyboard.press('Escape')
  await popup(page).waitFor({ state: 'detached' })
  assert.equal(account.userUpdates.length, writes, 'no account write')
  assert.equal(account.dataWrites.length, 0, 'no data write')
  assert.equal((account.metadata.hgi_welcome_tutorial as { status: string }).status, 'skipped')
  await context.close()
})

test('an open page tutorial does not follow the user to the next page', async () => {
  const { page, context } = await openApp('dealer_admin', 1440)
  await visit(page, '/leads')
  await pageButton(page).click()
  await popup(page).waitFor()
  await page.goBack()
  await page.waitForTimeout(400)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await context.close()
})

test('the real Team Management tab: Company Profile lists its step, and /company/team has its own walkthrough with the button', async () => {
  const { page, context } = await openApp('dealer_admin', 1440)
  await visit(page, '/company')
  await pageButton(page).waitFor({ timeout: 15000 })
  await pageButton(page).click()
  await popup(page).waitFor()
  assert.deepEqual(await stepTitlesOf(page), ['Company Details', 'Website Branding Studio', 'Website Address', 'Installation code', 'Team Management'])
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Team Management' }).first().click()
  await page.waitForURL('**/company/team')
  await pageButton(page).waitFor({ timeout: 15000 })
  assert.equal(await pageButton(page).count(), 1)
  await pageButton(page).click()
  await popup(page).waitFor()
  assert.equal(await popup(page).getByRole('heading', { level: 2 }).innerText(), 'Team Management')
  assert.deepEqual(await stepTitlesOf(page), ['Your team', 'Invite User', 'Resend or Cancel Invite', 'Make Admin, Make Member or Remove', 'The last Dealer Admin'])
  await context.close()
  const member = await openApp('member', 1440)
  await visit(member.page, '/company/team')
  await member.page.waitForTimeout(600)
  assert.equal(await pageButton(member.page).count(), 0, 'Dealer Members are denied the page and get no walkthrough')
  await member.context.close()
})

// ---------- Popup behavior: desktop and phone ----------

async function metrics(page: Page) {
  return page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('dialog.page-tutorial[open]')!
    const box = dialog.getBoundingClientRect()
    const close = dialog.querySelector<HTMLElement>('.welcome-tutorial__close')!.getBoundingClientRect()
    const body = dialog.querySelector<HTMLElement>('.welcome-tutorial__body')!
    return {
      box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom },
      close: { left: close.left, right: close.right, top: close.top, bottom: close.bottom, width: close.width, height: close.height },
      bodyScrolls: body.scrollHeight > body.clientHeight + 1,
      dialogScrollsItself: dialog.scrollHeight > dialog.clientHeight + 1 || dialog.scrollWidth > dialog.clientWidth + 1,
      pageOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      locked: document.body.classList.contains('has-dialog'),
    }
  })
}

for (const [label, width, height] of [['desktop', 1440, 900], ['phone', 390, 844], ['short phone', 375, 380]] as const) {
  test(`popup on ${label} (${width}x${height}): fits, visible X, scrolls inside itself, Escape and an outside click close it`, async () => {
    const { page, context } = await openApp('super_admin', width, height)
    await visit(page, '/admin/users')
    await pageButton(page).waitFor({ timeout: 15000 })
    await pageButton(page).click()
    await popup(page).waitFor()
    await page.waitForTimeout(500)
    const data = await metrics(page)
    assert.ok(data.box.top >= -0.5 && data.box.left >= -0.5 && data.box.bottom <= data.viewport.height + 0.5 && data.box.right <= data.viewport.width + 0.5, `${label} fits the window`)
    assert.ok(data.close.top >= data.box.top && data.close.right <= data.box.right + 0.5 && data.close.bottom <= data.viewport.height, `${label} X is visible, top right`)
    assert.ok(data.close.width >= (width < 641 ? 44 : 30) - 0.5, `${label} X is a usable target (${data.close.width}px)`)
    assert.equal(data.dialogScrollsItself || data.pageOverflowX, false, `${label} the scrollbar belongs to the popup body, not the dialog or page`)
    assert.equal(data.locked, true, 'the page behind is locked')
    if (height < 500) assert.equal(data.bodyScrolls, true, 'a short window scrolls inside the popup')
    if (shots) await page.screenshot({ path: join(shots, `popup-${label.replace(' ', '-')}-${width}.png`) })
    // Scroll the body: the X stays where it was.
    await page.locator('dialog.page-tutorial .welcome-tutorial__body').evaluate((element) => { element.scrollTop = element.scrollHeight })
    const after = await metrics(page)
    assert.deepEqual([after.close.top, after.close.right], [data.close.top, data.close.right], 'X stays fixed while the body scrolls')
    // Outside click closes.
    await page.mouse.click(3, 3)
    await popup(page).waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.className.includes('tutorial-help--page')), true, 'focus returns to the button')
    // The X closes.
    await pageButton(page).click()
    await popup(page).waitFor()
    await popup(page).getByRole('button', { name: 'Close tutorial' }).click()
    await popup(page).waitFor({ state: 'detached' })
    // Escape closes.
    await pageButton(page).click()
    await popup(page).waitFor()
    await page.keyboard.press('Escape')
    await popup(page).waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.body.classList.contains('has-dialog')), false, 'page unlocked')
    await context.close()
  })
}

test('Settings has no page tutorial and no ⓘ button for any role, and the title has no empty gap', async () => {
  assert.equal(pageKeyFor('/settings'), null)
  assert.equal(pageKeyFor('/admin/settings'), null)
  for (const role of ROLES) {
    assert.equal(pageTutorialFor(role, '/settings'), null, role)
    assert.equal(pageTutorialFor(role, '/admin/settings'), null, role)
  }
  for (const [role, path] of [['dealer_admin', '/settings'], ['super_admin', '/admin/settings'], ['billing_admin', '/admin/settings'], ['hgi_representative', '/admin/settings']] as const) {
    for (const width of [1440, 390]) {
      const { page, context } = await openApp(role, width)
      await visit(page, path)
      await page.locator('main h1').first().waitFor({ timeout: 15000 })
      assert.equal(await pageButton(page).count(), 0, `${role} ${path} @${width}`)
      const gap = await page.evaluate(() => {
        const row = document.querySelector('main .ui-page-header__title-row')
        const heading = document.querySelector('main h1')
        if (!row || !heading) return { ok: false, reason: 'missing' }
        const kids = [...row.children]
        const rowBox = row.getBoundingClientRect()
        const headBox = heading.getBoundingClientRect()
        return {
          // The title row is full width; with no button, the heading sits at the start and is the only child (no reserved slot or leftover gap).
          ok: kids.length === 1 && kids[0] === heading && Math.abs(rowBox.left - headBox.left) < 2,
          kids: kids.length,
          rowLeft: rowBox.left,
          headingLeft: headBox.left,
        }
      })
      assert.equal(gap.ok, true, `${role} ${path} @${width} gap ${JSON.stringify(gap)}`)
      await context.close()
    }
  }
  const member = await openApp('member', 1440)
  await visit(member.page, '/settings')
  await member.page.waitForTimeout(600)
  assert.equal(await pageButton(member.page).count(), 0, 'Dealer Members are denied Settings and get no button')
  await member.context.close()
})

test('the page Tutorial button stays visible beside the title at phone and desktop widths', async () => {
  for (const width of [1440, 768, 390, 375]) {
    const { page, context } = await openApp('dealer_admin', width)
    for (const path of ['/leads', '/marketing', '/company']) {
      await visit(page, path)
      await pageButton(page).waitFor({ timeout: 15000 })
      const box = await pageButton(page).boundingBox()
      const heading = await page.locator('main h1').first().boundingBox()
      assert.ok(box && heading && box.x >= 0 && box.x + box.width <= width + 0.5, `${width} ${path} inside the window`)
      assert.ok(Math.abs((box.y + box.height / 2) - (heading.y + heading.height / 2)) < 40, `${width} ${path} next to the title`)
      if (shots && path === '/leads' && (width === 1440 || width === 390)) await page.screenshot({ path: join(shots, `button-leads-${width}.png`) })
    }
    await context.close()
  }
})
