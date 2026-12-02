// Dealer Portal welcome tutorial: content, when it opens by itself, how completion is saved, and the modal's
// keyboard, focus and layout behavior. Synthetic TEST ONLY users and dealers. Every Supabase request is answered
// locally; nothing reaches a real project, and no invitation or reset email is sent.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import playwright, { type Browser, type BrowserContext, type Page, type Route } from 'playwright-core'
import {
  TUTORIAL_METADATA_KEY,
  WELCOME_DESCRIPTION,
  WELCOME_TITLE,
  shouldAutoOpenTutorial,
  tutorialMetadata,
  tutorialStatusFromMetadata,
  tutorialSteps,
} from '../src/features/welcome-tutorial/tutorial.ts'

const port = 5273
const origin = `http://127.0.0.1:${port}`
const supabaseOrigin = 'https://example.supabase.co'
const shots = process.env.WELCOME_TUTORIAL_SHOTS ?? ''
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

const ADMIN_TITLES = ['Your Dashboard', 'Company Information', 'Website Branding Studio', 'Leads', 'Marketing Tools']
const MEMBER_TITLES = ['Your Dashboard', 'Leads', 'Marketing Tools']

// ---------- Content and rules (no browser) ----------

test('Dealer Admins get five steps and Dealer Members get three, built on the real features', () => {
  assert.deepEqual(tutorialSteps('dealer_admin').map((step) => step.title), ADMIN_TITLES)
  assert.deepEqual(tutorialSteps('member').map((step) => step.title), MEMBER_TITLES)
  assert.equal(WELCOME_TITLE, 'Welcome to Your Dealer Portal!')
  assert.match(WELCOME_DESCRIPTION, /^Your Dealer Portal is where you can manage your company information, customize your Door Builder, view customer leads, and access marketing materials\. Here's how to get started\.$/)

  const text = (role: 'dealer_admin' | 'member') => tutorialSteps(role).map((step) => [step.title, step.where, step.intro, ...step.points, step.note ?? ''].join(' ')).join(' ')
  // Members are never pointed at pages they cannot use (Company Profile, Branding Studio, Settings).
  assert.doesNotMatch(text('member'), /Company Profile|Branding|Company Information|Settings|Save Changes|Header|Hero|Colors/i)
  assert.deepEqual(tutorialSteps('member').map((step) => step.where), ['Dashboard', 'Leads', 'Marketing Tools'])

  const branding = tutorialSteps('dealer_admin')[2]
  for (const words of ['Logo 1', 'Logo 2', 'Header', 'Hero', 'Both', 'No Logo', 'Original', 'White', 'Black', 'width', 'Colors', 'Draft preview', 'Save Changes']) {
    assert.match([branding.intro, ...branding.points].join(' '), new RegExp(words), words)
  }
  assert.match(branding.note ?? '', /Logo files save right away/)
  assert.match(branding.note ?? '', /only when you choose Save Changes/)
  assert.match(tutorialSteps('dealer_admin')[3].points.join(' '), /one contact[\s\S]*each of their Door Builder submissions separately/)
  assert.match(tutorialSteps('dealer_admin')[4].points.join(' '), /Door Builder link[\s\S]*banner[\s\S]*PNG or JPG[\s\S]*embed code/)
  // Copy is short enough for a phone: no step longer than ~90 words.
  for (const step of tutorialSteps('dealer_admin')) assert.ok([step.intro, ...step.points, step.note ?? ''].join(' ').split(/\s+/).length < 90, step.title)
})

test('the tutorial names only controls that exist in the Portal', () => {
  const sources = ['src/pages/DashboardPage.tsx', 'src/pages/DealerCompanyProfilePage.tsx', 'src/pages/LeadsPage.tsx', 'src/pages/MarketingToolsPage.tsx', 'src/components/StudioLogoManager.tsx', 'src/components/marketing-banners/BannerLibraryDialogs.tsx', 'src/features/branding-studio/sections.ts', 'src/pages/BrandingStudioPage.tsx']
    .map((file) => readFileSync(file, 'utf8')).join('\n')
  for (const name of ['Recent Submissions', 'Save Company Details', 'Request New Visualizer URL', 'Copy Door Builder Link', 'Copy Embed Code', 'Customize Banner', 'Download PNG', 'Download JPG', 'Logo 1', 'Logo 2', 'Save Changes', 'Draft preview', 'Colors', 'Export']) {
    assert.ok(sources.includes(name), name)
  }
})

test('completion is read from the user, and only an invitation marks a user "pending"', () => {
  assert.equal(tutorialStatusFromMetadata(undefined), null)
  assert.equal(tutorialStatusFromMetadata({ full_name: 'Sample' }), null)
  assert.equal(tutorialStatusFromMetadata({ [TUTORIAL_METADATA_KEY]: 'pending' }), null)
  assert.equal(tutorialStatusFromMetadata({ [TUTORIAL_METADATA_KEY]: { status: 'bogus' } }), null)
  for (const status of ['pending', 'completed', 'skipped'] as const) {
    assert.equal(tutorialStatusFromMetadata(tutorialMetadata(status)), status)
  }
  assert.deepEqual(tutorialMetadata('completed', new Date('2026-12-02T15:00:00.000Z')), { hgi_welcome_tutorial: { version: 1, status: 'completed', updated_at: '2026-12-02T15:00:00.000Z' } })

  // Opens by itself only for "pending", and not after Finish or Skip on this device.
  assert.equal(shouldAutoOpenTutorial('pending', null), true)
  assert.equal(shouldAutoOpenTutorial('pending', 'completed'), false)
  assert.equal(shouldAutoOpenTutorial('pending', 'skipped'), false)
  for (const saved of [null, 'completed', 'skipped'] as const) assert.equal(shouldAutoOpenTutorial(saved, null), false)

  const invite = readFileSync('src/components/InviteSetupPage.tsx', 'utf8')
  const reset = readFileSync('src/components/ResetPasswordPage.tsx', 'utf8')
  const change = readFileSync('src/components/ChangePasswordForm.tsx', 'utf8')
  const app = readFileSync('src/App.tsx', 'utf8')
  // The invitation's password save is unchanged; the "pending" mark is a separate call after it succeeds.
  assert.match(invite, /supabase\.auth\.updateUser\(\{ password \}\)/)
  assert.match(invite, /if \(!updateError && !tutorialStatusFromMetadata\(session\.user\.user_metadata\)\)[\s\S]*updateUser\(\{ data: tutorialMetadata\('pending'\) \}\)\.catch/)
  // Password reset and change never touch it.
  assert.doesNotMatch(reset + change, /tutorial|updateUser\(\{ data/i)
  // The portal saves Finish/Skip on the user's own account; no browser-only storage is the source of truth.
  assert.match(app, /updateUser\(\{ data: tutorialMetadata\(status\) \}\)/)
  // No access rule reads user_metadata: dealer access still comes from dealer_users.
  assert.doesNotMatch(readFileSync('src/hooks/useAccountAccess.ts', 'utf8') + readFileSync('src/utils/authorizedDestination.ts', 'utf8'), /user_metadata/)
})

test('the 5-step banner is removed and nothing references it', () => {
  for (const file of ['src/pages/BrandingStudioPage.tsx', 'src/styles/brandingStudio.css', 'src/components/PortalLayout.tsx']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /BrandingStudioGuide|studio-guide|Set up your branding in 5 steps/, file)
  }
})

// ---------- Harness: the real PortalLayout with a synthetic dealer ----------

type HarnessOptions = { role?: 'admin' | 'member'; tutorial?: string; width?: number; height?: number; path?: string; extra?: string; reducedMotion?: 'reduce' | 'no-preference' }

async function openHarness(options: HarnessOptions = {}, existing?: BrowserContext): Promise<{ page: Page; context: BrowserContext }> {
  const width = options.width ?? 1440
  const context = existing ?? await browser!.newContext({ viewport: { width, height: options.height ?? (width < 768 ? 844 : width < 1200 ? 1024 : 900) }, reducedMotion: options.reducedMotion ?? 'no-preference' })
  await context.route(`${supabaseOrigin}/**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  const page = await context.newPage()
  const query = new URLSearchParams({ path: options.path ?? '/dashboard' })
  if (options.role === 'member') query.set('role', 'member')
  if (options.tutorial) query.set('tutorial', options.tutorial)
  await page.goto(`${origin}/?${query}${options.extra ?? ''}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await page.locator('.portal-main h1').first().waitFor()
  return { page, context }
}

const dialogOf = (page: Page) => page.getByRole('dialog', { name: WELCOME_TITLE })

async function stepTitles(page: Page) {
  const dialog = dialogOf(page)
  const titles: string[] = []
  const total = Number((await dialog.getByText(/^Step 1 of \d$/).innerText()).match(/of (\d)/)![1])
  for (let index = 0; index < total; index += 1) {
    await dialog.getByText(`Step ${index + 1} of ${total}`).waitFor()
    titles.push(await dialog.locator('h3').innerText())
    if (index < total - 1) await dialog.getByRole('button', { name: 'Next', exact: true }).click()
  }
  return titles
}

async function shot(page: Page, name: string) {
  if (!shots) return
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${shots}/${name}.png` })
}

test('a newly invited Dealer Admin sees all five steps once; Finish stops it opening again; ⓘ reopens it', async () => {
  const { page, context } = await openHarness({ tutorial: 'pending' })
  const dialog = dialogOf(page)
  await dialog.waitFor()
  assert.equal(await page.evaluate(() => document.querySelector('dialog.welcome-tutorial')?.matches(':modal')), true)
  await dialog.getByText(WELCOME_DESCRIPTION).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Back' }).count(), 0)
  await dialog.getByRole('button', { name: 'Skip Tutorial' }).waitFor()
  await shot(page, 'admin-step1-desktop-1440')
  assert.deepEqual(await stepTitles(page), ADMIN_TITLES)
  // Last step: Finish instead of Next and Skip.
  assert.equal(await dialog.getByRole('button', { name: 'Next', exact: true }).count(), 0)
  assert.equal(await dialog.getByRole('button', { name: 'Skip Tutorial' }).count(), 0)
  await dialog.getByRole('button', { name: 'Back' }).click()
  await dialog.getByRole('heading', { name: 'Leads', level: 3 }).waitFor()
  await dialog.getByRole('button', { name: 'Next', exact: true }).click()
  await dialog.getByRole('button', { name: 'Finish' }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.body.classList.contains('has-dialog')), false)
  const saved = await page.evaluate(() => JSON.parse(window.localStorage.getItem('harness-account-metadata:harness-dealer_admin') ?? 'null'))
  assert.equal(saved.hgi_welcome_tutorial.status, 'completed')

  // Refresh: the account says completed, so it stays closed.
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.portal-main h1').first().waitFor()
  await page.waitForTimeout(300)
  assert.equal(await dialog.count(), 0)

  // ⓘ on the Dashboard reopens it any time, from step 1, and closing it writes nothing new.
  await page.getByRole('button', { name: 'Open the Dealer Portal tutorial' }).click()
  await dialog.getByText('Step 1 of 5').waitFor()
  await dialog.getByRole('button', { name: 'Close tutorial' }).click()
  await dialog.waitFor({ state: 'detached' })
  // Focus goes back to the ⓘ button.
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Open the Dealer Portal tutorial')
  const after = await page.evaluate(() => JSON.parse(window.localStorage.getItem('harness-account-metadata:harness-dealer_admin') ?? 'null'))
  assert.equal(after.hgi_welcome_tutorial.status, 'completed')
  await context.close()
})

test('Skip Tutorial and Escape both stop it opening by itself; the backdrop never dismisses it', async () => {
  const { page, context } = await openHarness({ tutorial: 'pending' })
  const dialog = dialogOf(page)
  await dialog.waitFor()
  // A click on the dimmed backdrop does nothing.
  await page.mouse.click(30, 450)
  await page.waitForTimeout(200)
  assert.equal(await dialog.count(), 1)
  // The page behind is inert while it is open.
  assert.equal(await page.evaluate(() => document.elementFromPoint(30, 450)?.closest('dialog') != null || document.querySelector('dialog')?.matches(':modal')), true)
  await dialog.getByRole('button', { name: 'Skip Tutorial' }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.portal-main h1').first().waitFor()
  await page.waitForTimeout(300)
  assert.equal(await dialog.count(), 0)
  assert.equal(await page.evaluate(() => JSON.parse(window.localStorage.getItem('harness-account-metadata:harness-dealer_admin') ?? 'null').hgi_welcome_tutorial.status), 'skipped')
  await context.close()

  const second = await openHarness({ tutorial: 'pending', role: 'member' })
  await dialogOf(second.page).waitFor()
  await second.page.keyboard.press('Escape')
  await dialogOf(second.page).waitFor({ state: 'detached' })
  await second.page.reload({ waitUntil: 'networkidle' })
  await second.page.locator('.portal-main h1').first().waitFor()
  await second.page.waitForTimeout(300)
  assert.equal(await dialogOf(second.page).count(), 0)
  await second.context.close()
})

test('keyboard: focus starts in the popup, Tab stays inside it, arrow keys move between steps', async () => {
  const { page, context } = await openHarness({ tutorial: 'pending' })
  const dialog = dialogOf(page)
  await dialog.waitFor()
  assert.equal(await page.evaluate(() => document.activeElement?.closest('dialog') != null), true)
  for (let index = 0; index < 8; index += 1) {
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement?.closest('dialog.welcome-tutorial') != null), true, `Tab ${index}`)
  }
  for (let index = 0; index < 8; index += 1) {
    await page.keyboard.press('Shift+Tab')
    assert.equal(await page.evaluate(() => document.activeElement?.closest('dialog.welcome-tutorial') != null), true, `Shift+Tab ${index}`)
  }
  // Visible focus ring on buttons.
  await dialog.getByRole('button', { name: 'Next', exact: true }).focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle)
  assert.equal(outline, 'solid')
  // Enter on Next moves on; arrows work when focus is not on a button.
  await page.keyboard.press('Enter')
  await dialog.getByText('Step 2 of 5').waitFor()
  await dialog.locator('h3').focus()
  await page.keyboard.press('ArrowRight')
  await dialog.getByText('Step 3 of 5').waitFor()
  await page.keyboard.press('ArrowLeft')
  await dialog.getByText('Step 2 of 5').waitFor()
  await context.close()
})

test('a Dealer Member sees only Dashboard, Leads and Marketing Tools, and has an ⓘ on the Dashboard', async () => {
  const { page, context } = await openHarness({ tutorial: 'pending', role: 'member', width: 390 })
  const dialog = dialogOf(page)
  await dialog.waitFor()
  await shot(page, 'member-step1-mobile-390')
  assert.deepEqual(await stepTitles(page), MEMBER_TITLES)
  assert.doesNotMatch(await dialog.innerText(), /Company Profile|Branding Studio|Company Information|Settings/)
  // No links out of the popup at all, so it can never send a Member to a restricted page.
  assert.equal(await dialog.locator('a').count(), 0)
  await dialog.getByRole('button', { name: 'Finish' }).click()
  await page.getByRole('button', { name: 'Open the Dealer Portal tutorial' }).click()
  await dialog.getByText('Step 1 of 3').waitFor()
  await context.close()
})

test('existing accounts never see it by itself; HGI staff editing a dealer get no ⓘ', async () => {
  for (const [role, path] of [['admin', '/dashboard'], ['admin', '/company/branding'], ['member', '/dashboard']] as const) {
    const { page, context } = await openHarness({ role, path })
    await page.waitForTimeout(400)
    assert.equal(await dialogOf(page).count(), 0, `${role} ${path}`)
    await page.getByRole('button', { name: 'Open the Dealer Portal tutorial' }).waitFor()
    await context.close()
  }
  const studio = readFileSync('src/pages/BrandingStudioPage.tsx', 'utf8')
  assert.match(studio, /\{mode === 'dealer' \? <TutorialHelpButton \/> : null\}/)
})

test('the Branding Studio ⓘ sits by the heading, opens the tutorial, and leaves Save and Discard as they were', async () => {
  for (const width of [1440, 1024, 768, 390, 375]) {
    const { page, context } = await openHarness({ path: '/company/branding', width })
    const help = page.locator('.branding-studio__title-row').getByRole('button', { name: 'Open the Dealer Portal tutorial' })
    await help.waitFor()
    const box = await help.boundingBox()
    assert.ok(box && box.y >= 0 && box.y + box.height <= 400 && box.x + box.width <= width, `ⓘ visible near the top at ${width}`)
    assert.equal(await page.getByRole('button', { name: 'Save Changes' }).first().isDisabled(), true)
    assert.equal(await page.getByRole('button', { name: 'Discard Changes' }).first().isDisabled(), true)
    if (width === 1440 || width === 375) await shot(page, `studio-help-${width < 768 ? 'mobile' : 'desktop'}-${width}`)
    await help.focus()
    await page.keyboard.press('Enter')
    await dialogOf(page).getByText('Step 1 of 5').waitFor()
    await dialogOf(page).getByRole('button', { name: 'Next', exact: true }).click()
    await dialogOf(page).getByRole('button', { name: 'Next', exact: true }).click()
    await dialogOf(page).getByRole('heading', { name: 'Website Branding Studio', level: 3 }).waitFor()
    if (width === 1440 || width === 768 || width === 375) await shot(page, `admin-branding-step-${width < 768 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop'}-${width}`)
    await page.keyboard.press('Escape')
    await dialogOf(page).waitFor({ state: 'detached' })
    assert.equal(await page.getByRole('button', { name: 'Save Changes' }).first().isDisabled(), true)
    await context.close()
  }
})

test('the popup fits and scrolls inside itself from desktop to phone, with no page overflow', async () => {
  for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [390, 844], [375, 667], [375, 560]] as const) {
    const { page, context } = await openHarness({ tutorial: 'pending', width, height })
    const dialog = dialogOf(page)
    await dialog.waitFor()
    for (let step = 0; step < 5; step += 1) {
      const fit = await page.evaluate(() => {
        const box = document.querySelector('dialog.welcome-tutorial')!.getBoundingClientRect()
        const actions = document.querySelector('.welcome-tutorial__actions')!.getBoundingClientRect()
        return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, actionsBottom: actions.bottom, vw: innerWidth, vh: innerHeight, overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth }
      })
      assert.ok(fit.top >= 0 && fit.bottom <= fit.vh && fit.left >= 0 && fit.right <= fit.vw, `${width}x${height} step ${step + 1} ${JSON.stringify(fit)}`)
      assert.ok(fit.actionsBottom <= fit.vh, `buttons visible ${width}x${height}`)
      assert.equal(fit.overflowX, 0)
      if (step === 2 && width === 1024) await shot(page, 'admin-branding-step-tablet-1024')
      if (step === 4 && width === 375 && height === 667) await shot(page, 'admin-finish-mobile-375')
      if (step < 4) await dialog.getByRole('button', { name: 'Next', exact: true }).click()
    }
    if (width === 375 && height === 560) {
      // Short phone screen: the steps scroll inside the popup while the buttons stay visible.
      const scroll = await page.evaluate(() => { const body = document.querySelector('.welcome-tutorial__body')!; return [body.scrollHeight, body.clientHeight, getComputedStyle(body).overflowY] })
      assert.ok(Number(scroll[0]) > Number(scroll[1]) && scroll[2] === 'auto', JSON.stringify(scroll))
    }
    await context.close()
  }
})

test('reduced motion turns the popup animation off', async () => {
  const reduced = await openHarness({ tutorial: 'pending', reducedMotion: 'reduce' })
  await dialogOf(reduced.page).waitFor()
  assert.equal(await reduced.page.evaluate(() => getComputedStyle(document.querySelector('dialog.welcome-tutorial')!).animationName), 'none')
  await reduced.context.close()
  const motion = await openHarness({ tutorial: 'pending', reducedMotion: 'no-preference' })
  await dialogOf(motion.page).waitFor()
  assert.equal(await motion.page.evaluate(() => getComputedStyle(document.querySelector('dialog.welcome-tutorial')!).animationName), 'welcome-tutorial-in')
  await motion.context.close()
})

test('if saving to the account fails, Finish still sticks on this device', async () => {
  const { page, context } = await openHarness({ tutorial: 'pending', extra: '&tutorialSave=fail' })
  const dialog = dialogOf(page)
  await dialog.waitFor()
  await dialog.getByRole('button', { name: 'Skip Tutorial' }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => window.localStorage.getItem('harness-account-metadata:harness-dealer_admin')), null)
  assert.equal(await page.evaluate(() => window.localStorage.getItem('hgi:welcome-tutorial:v1:harness-dealer_admin')), 'skipped')
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.portal-main h1').first().waitFor()
  await page.waitForTimeout(300)
  assert.equal(await dialog.count(), 0)
  await context.close()
})

// ---------- The real App: invitation, sign-in, sign-out, password reset (mocked Supabase Auth and Data API) ----------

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

async function installSupabase(context: BrowserContext, account: Account, role: 'dealer_admin' | 'member' = 'dealer_admin') {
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
    if (url.pathname.startsWith('/rest/v1/home_guard_admins')) return fulfill(route, 200, wantsObject ? null : [])
    if (url.pathname === '/rest/v1/rpc/my_dealer_portal_status') return fulfill(route, 200, [{ dealer_id: dealerId, is_active: true }])
    if (url.pathname.startsWith('/rest/v1/rpc/')) return fulfill(route, 200, [])
    if (url.pathname.startsWith('/rest/v1/dealer_users')) return fulfill(route, 200, wantsObject ? { dealer_id: dealerId, role } : [{ dealer_id: dealerId, role }])
    if (url.pathname.startsWith('/rest/v1/dealers')) return fulfill(route, 200, wantsObject ? dealer : [dealer])
    if (url.pathname.startsWith('/rest/v1/')) return fulfill(route, 200, wantsObject ? null : [])
    return fulfill(route, 404, { message: 'not mocked' })
  })
}

async function signIn(page: Page, password: string) {
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  assert.equal(await dialogOf(page).count(), 0, 'never on the sign-in page')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await page.getByRole('heading', { name: `Welcome, ${dealer.company_name}` }).waitFor()
}

async function settled(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(400)
}

test('real app: after the first invited sign-in it opens once, and completion follows the user across refresh, sign-out and another device', async () => {
  const account = newAccount({})
  const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
  await installSupabase(context, account)
  const page = await context.newPage()
  await page.goto(`${origin}/auth/invite#access_token=test-access-token&refresh_token=test-refresh-token&expires_in=3600&token_type=bearer&type=invite`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Welcome to Home Guard Industries' }).waitFor()
  assert.equal(await dialogOf(page).count(), 0, 'not on the invitation page')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('New password').fill('Sample-invite-2')
  await page.getByLabel('Confirm password').fill('Sample-invite-2')
  await page.getByRole('button', { name: 'Complete Account Setup' }).click()
  await page.getByRole('heading', { name: 'Your account is ready' }).waitFor()
  // The password save is exactly what it was; the "pending" mark is its own call afterwards.
  assert.deepEqual(account.userUpdates[0], { password: 'Sample-invite-2' })
  assert.equal((account.userUpdates[1].data as Record<string, { status: string }>).hgi_welcome_tutorial.status, 'pending')
  assert.equal(account.userUpdates[1].password, undefined)
  assert.equal(await dialogOf(page).count(), 0)

  await page.getByRole('button', { name: 'Go to Dealer Portal' }).click()
  await page.getByRole('heading', { name: `Welcome, ${dealer.company_name}` }).waitFor()
  await dialogOf(page).waitFor()
  await shot(page, 'admin-first-sign-in-desktop-1280')
  assert.deepEqual(await stepTitles(page), ADMIN_TITLES)
  await dialogOf(page).getByRole('button', { name: 'Finish' }).click()
  await dialogOf(page).waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
  assert.equal((account.metadata.hgi_welcome_tutorial as { status: string }).status, 'completed')

  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: `Welcome, ${dealer.company_name}` }).waitFor()
  await settled(page)
  assert.equal(await dialogOf(page).count(), 0, 'not after refresh')

  await page.getByRole('button', { name: 'Sign Out' }).first().click()
  await page.getByRole('button', { name: 'Sign In' }).waitFor()
  await signIn(page, 'Sample-invite-2')
  await settled(page)
  assert.equal(await dialogOf(page).count(), 0, 'not after signing back in')
  await context.close()

  // Another browser with empty storage: the account itself says completed.
  const other = await browser!.newContext({ viewport: { width: 390, height: 844 } })
  await installSupabase(other, account)
  const phone = await other.newPage()
  await signIn(phone, 'Sample-invite-2')
  await settled(phone)
  assert.equal(await dialogOf(phone).count(), 0, 'not on another device')
  await other.close()
  // Only Auth's own user record changed. No dealer, lead or other Data API row was written.
  assert.deepEqual(account.dataWrites, [])
})

test('real app: an existing account and a password reset never open it by itself', async () => {
  const account = newAccount({ full_name: 'Existing Admin' })
  const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
  await installSupabase(context, account)
  const page = await context.newPage()
  await signIn(page, 'Sample-start-1')
  await settled(page)
  assert.equal(await dialogOf(page).count(), 0, 'existing account')
  await page.getByRole('button', { name: 'Open the Dealer Portal tutorial' }).click()
  await dialogOf(page).getByRole('button', { name: 'Skip Tutorial' }).click()
  await page.waitForTimeout(300)
  // Reopening from ⓘ as an existing user writes nothing to the account.
  assert.equal(account.userUpdates.length, 0)

  await page.goto(`${origin}/auth/reset-password#access_token=test-access-token&refresh_token=test-refresh-token&expires_in=3600&token_type=bearer&type=recovery`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Create a new password' }).waitFor()
  await page.getByLabel('New password').fill('Sample-reset-3')
  await page.getByLabel('Confirm password').fill('Sample-reset-3')
  await page.getByRole('button', { name: 'Update Password' }).click()
  await page.getByRole('heading', { name: 'Password updated' }).waitFor()
  assert.deepEqual(account.userUpdates, [{ password: 'Sample-reset-3' }])
  await page.getByRole('button', { name: 'Continue to Portal' }).click()
  await page.getByRole('heading', { name: `Welcome, ${dealer.company_name}` }).waitFor()
  await settled(page)
  assert.equal(await dialogOf(page).count(), 0, 'not after a password reset')
  assert.equal(account.metadata.hgi_welcome_tutorial, undefined)
  assert.deepEqual(account.dataWrites, [])
  await context.close()
})

test('real app: a re-sent invitation does not restart a tutorial the user already finished', async () => {
  const account = newAccount(tutorialMetadata('completed'))
  const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
  await installSupabase(context, account, 'member')
  const page = await context.newPage()
  await page.goto(`${origin}/auth/invite#access_token=test-access-token&refresh_token=test-refresh-token&expires_in=3600&token_type=bearer&type=invite`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('New password').fill('Sample-invite-4')
  await page.getByLabel('Confirm password').fill('Sample-invite-4')
  await page.getByRole('button', { name: 'Complete Account Setup' }).click()
  await page.getByRole('heading', { name: 'Your account is ready' }).waitFor()
  assert.deepEqual(account.userUpdates, [{ password: 'Sample-invite-4' }])
  await page.getByRole('button', { name: 'Go to Dealer Portal' }).click()
  await page.getByRole('heading', { name: `Welcome, ${dealer.company_name}` }).waitFor()
  await settled(page)
  assert.equal(await dialogOf(page).count(), 0)
  await context.close()
})
