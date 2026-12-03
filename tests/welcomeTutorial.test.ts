// Dealer Portal welcome tutorial: content, when it opens by itself, how completion is saved, and the modal's
// keyboard, focus and layout behavior. Synthetic TEST ONLY users and dealers. Every Supabase request is answered
// locally; nothing reaches a real project, and no invitation or reset email is sent.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import playwright, { type Browser, type BrowserContext, type Locator, type Page, type Route } from 'playwright-core'
import {
  TUTORIAL_METADATA_KEY,
  WELCOME_DESCRIPTION,
  WELCOME_DESCRIPTION_BILLING_ADMIN,
  WELCOME_DESCRIPTION_HGI_REPRESENTATIVE,
  WELCOME_DESCRIPTION_MEMBER,
  WELCOME_DESCRIPTION_SUPER_ADMIN,
  WELCOME_TITLE,
  WELCOME_TITLE_HGI,
  adminTutorialRole,
  tourIntro,
  tutorialEyebrow,
  tutorialHelpLabel,
  welcomeTitle,
  type TutorialRole,
  resumeIndex,
  shouldAutoOpenTutorial,
  stateOnLeave,
  tutorialMetadata,
  tutorialStatusFromMetadata,
  tutorialStepFromMetadata,
  tutorialStepPath,
  tutorialSteps,
  welcomeDescription,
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

const ADMIN_TITLES = ['Dashboard', 'Company Profile', 'Website Branding Studio', 'Leads', 'Marketing Tools']
const MEMBER_TITLES = ['Dashboard', 'Leads', 'Marketing Tools']

// ---------- Content and rules (no browser) ----------

test('Dealer Admins get five steps and Dealer Members get three, with the exact copy and button labels', () => {
  assert.deepEqual(tutorialSteps('dealer_admin').map((step) => step.title), ADMIN_TITLES)
  assert.deepEqual(tutorialSteps('member').map((step) => step.title), MEMBER_TITLES)
  assert.equal(WELCOME_TITLE, 'Welcome to Your Dealer Portal!')
  assert.match(WELCOME_DESCRIPTION, /^Your Dealer Portal is where you can manage your company information, customize your Door Builder, view customer leads, and access marketing materials\. Here's how to get started\.$/)

  assert.deepEqual(tutorialSteps('dealer_admin').map((step) => [step.text, step.actionLabel]), [
    ['See your latest leads, submissions and dealership activity in one place.', 'Go to Dashboard'],
    ['Keep your company information, contact details and website address up to date.', 'Open Company Profile'],
    ['Upload your logo, choose where it appears, adjust your colors and preview your changes. Logo files save right away; placement, size and colors need Save Changes.', 'Customize Branding'],
    ["View your contacts and explore each customer's door designs and submissions.", 'View Leads'],
    ["Download marketing banners and copy your dealership's Door Builder link for your website.", 'Open Marketing Tools'],
  ])
  // Admins get her exact welcome text. Members get a version that names only what they can use.
  assert.equal(welcomeDescription('dealer_admin'), WELCOME_DESCRIPTION)
  assert.equal(welcomeDescription('member'), WELCOME_DESCRIPTION_MEMBER)
  assert.doesNotMatch(WELCOME_DESCRIPTION_MEMBER, /company information|Door Builder|branding|customize/i)
  assert.match(WELCOME_DESCRIPTION_MEMBER, /leads[\s\S]*marketing materials/)
  // Short: one or two sentences per step.
  for (const step of tutorialSteps('dealer_admin')) assert.ok(step.text.split(/(?<=\.)\s/).length <= 2 && step.text.split(/\s+/).length < 40, step.title)

  // Members are never pointed at pages they cannot use (Company Profile, Branding Studio, Settings).
  const memberText = tutorialSteps('member').map((step) => [step.title, step.text, step.actionLabel].join(' ')).join(' ')
  assert.doesNotMatch(memberText, /Company|Branding|Settings|Save Changes|logo/i)
  assert.deepEqual(tutorialSteps('member').map((step) => step.path), ['/dashboard', '/leads', '/marketing'])
})

test('every button opens a page its role may open: admin-only steps never reach a Member', async () => {
  assert.deepEqual(tutorialSteps('dealer_admin').map((step) => step.path), ['/dashboard', '/company', '/company/branding', '/leads', '/marketing'])
  const adminOnly = tutorialSteps('dealer_admin').filter((step) => step.adminOnly).map((step) => step.path)
  assert.deepEqual(adminOnly, ['/company', '/company/branding'])
  for (const step of tutorialSteps('dealer_admin')) {
    assert.equal(tutorialStepPath('dealer_admin', step), step.path)
    // Even if a Member somehow held an admin-only step, its button would have no destination.
    assert.equal(tutorialStepPath('member', step), step.adminOnly ? null : step.path)
  }
  // Same role gating as PR #54 (src/utils/dealerPortalNavigation.ts) when it is present: every step's page is allowed for its role.
  const gating = resolve('src/utils/dealerPortalNavigation.ts')
  if (existsSync(gating)) {
    const { dealerPathAllowed } = await import(pathToFileURL(gating).href) as { dealerPathAllowed: (role: string, path: string) => boolean }
    for (const role of ['dealer_admin', 'member'] as const) {
      for (const step of tutorialSteps(role)) assert.equal(dealerPathAllowed(role, step.path), true, `${role} ${step.path}`)
    }
    for (const step of tutorialSteps('dealer_admin')) assert.equal(dealerPathAllowed('member', step.path), !step.adminOnly, step.path)
  }
})

test('the tutorial names only controls that exist in the Portal', () => {
  const sources = ['src/pages/BrandingStudioPage.tsx', 'src/features/branding-studio/sections.ts'].map((file) => readFileSync(file, 'utf8')).join('\n')
  for (const name of ['Save Changes', 'Colors', 'Website Preview']) assert.ok(sources.includes(name), name)
  // Each action button's page has the heading the user lands on.
  const headings: Record<string, [string, string]> = { '/leads': ['src/pages/LeadsPage.tsx', '<h1>Leads</h1>'], '/marketing': ['src/pages/MarketingToolsPage.tsx', '<h1>Marketing Tools</h1>'], '/company': ['src/pages/DealerCompanyProfilePage.tsx', '<h1>Company Profile</h1>'], '/dashboard': ['src/pages/DashboardPage.tsx', '<h1>Welcome, '] }
  for (const [path, [file, heading]] of Object.entries(headings)) assert.ok(readFileSync(file, 'utf8').includes(heading), path)
})

test('progress rules: Finish and Skip are final, leaving keeps the place, completed and skipped are never rewritten', () => {
  assert.deepEqual(stateOnLeave('dealer_admin', 'pending', 'skip', 2), { status: 'skipped' })
  assert.deepEqual(stateOnLeave('dealer_admin', 'in_progress', 'finish', 4), { status: 'completed' })
  assert.deepEqual(stateOnLeave('dealer_admin', 'pending', 'dismiss', 2), { status: 'in_progress', step: 'branding' })
  assert.deepEqual(stateOnLeave('dealer_admin', null, 'dismiss', 3), { status: 'in_progress', step: 'leads' })
  // Closing the automatic tutorial on its very first step counts as skipping it; an existing user just closing it saves nothing.
  assert.deepEqual(stateOnLeave('dealer_admin', 'pending', 'dismiss', 0), { status: 'skipped' })
  assert.equal(stateOnLeave('dealer_admin', null, 'dismiss', 0), null)
  assert.equal(stateOnLeave('dealer_admin', 'in_progress', 'dismiss', 0), null)
  // A button keeps the place at the NEXT step; the last step's button finishes the tour.
  assert.deepEqual(stateOnLeave('dealer_admin', 'pending', 'action', 0), { status: 'in_progress', step: 'company' })
  assert.deepEqual(stateOnLeave('member', 'pending', 'action', 0), { status: 'in_progress', step: 'leads' })
  assert.deepEqual(stateOnLeave('member', 'pending', 'action', 2), { status: 'completed' })
  assert.equal(stateOnLeave('dealer_admin', null, 'action', 4), null, 'an existing account with nothing saved writes nothing when it finishes')
  assert.equal(stateOnLeave('dealer_admin', null, 'skip', 1), null)
  assert.equal(stateOnLeave('dealer_admin', null, 'finish', 4), null)
  for (const final of ['completed', 'skipped'] as const) {
    for (const reason of ['skip', 'finish', 'dismiss', 'action'] as const) assert.equal(stateOnLeave('dealer_admin', final, reason, 2), null, `${final} ${reason}`)
  }
  // Continue is offered only for a saved in-progress step that this role actually has, past step 1.
  assert.equal(resumeIndex('dealer_admin', 'in_progress', 'branding'), 2)
  assert.equal(resumeIndex('member', 'in_progress', 'leads'), 1)
  assert.equal(resumeIndex('member', 'in_progress', 'branding'), null, 'a Member never resumes at an admin-only step')
  assert.equal(resumeIndex('dealer_admin', 'in_progress', 'dashboard'), null)
  assert.equal(resumeIndex('dealer_admin', 'completed', 'branding'), null)
  assert.equal(resumeIndex('dealer_admin', 'in_progress', null), null)
})

test('completion is read from the user, and only an invitation marks a user "pending"', () => {
  assert.equal(tutorialStatusFromMetadata(undefined), null)
  assert.equal(tutorialStatusFromMetadata({ full_name: 'Sample' }), null)
  assert.equal(tutorialStatusFromMetadata({ [TUTORIAL_METADATA_KEY]: 'pending' }), null)
  assert.equal(tutorialStatusFromMetadata({ [TUTORIAL_METADATA_KEY]: { status: 'bogus' } }), null)
  for (const status of ['pending', 'in_progress', 'completed', 'skipped'] as const) {
    assert.equal(tutorialStatusFromMetadata(tutorialMetadata(status)), status)
  }
  assert.deepEqual(tutorialMetadata('completed', null, new Date('2026-12-02T15:00:00.000Z')), { hgi_welcome_tutorial: { version: 1, status: 'completed', updated_at: '2026-12-02T15:00:00.000Z' } })
  // Progress is the same single key: status in_progress plus the step to continue at (and no step for other statuses).
  assert.deepEqual(tutorialMetadata('in_progress', 'branding', new Date('2026-12-02T15:00:00.000Z')), { hgi_welcome_tutorial: { version: 1, status: 'in_progress', step: 'branding', updated_at: '2026-12-02T15:00:00.000Z' } })
  assert.equal(tutorialStepFromMetadata(tutorialMetadata('in_progress', 'leads')), 'leads')
  assert.equal(tutorialStepFromMetadata(tutorialMetadata('completed', 'leads')), null)
  assert.equal(tutorialStepFromMetadata({ hgi_welcome_tutorial: { status: 'in_progress', step: 'nonsense' } }), null)

  // Opens by itself only for "pending", and not after Finish or Skip on this device.
  assert.equal(shouldAutoOpenTutorial('pending', null), true)
  assert.equal(shouldAutoOpenTutorial('pending', 'completed'), false)
  assert.equal(shouldAutoOpenTutorial('pending', 'skipped'), false)
  assert.equal(shouldAutoOpenTutorial('pending', 'in_progress'), false)
  for (const saved of [null, 'in_progress', 'completed', 'skipped'] as const) assert.equal(shouldAutoOpenTutorial(saved, null), false)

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
  assert.match(app, /updateUser\(\{ data: tutorialMetadata\(status, step\) \}\)/)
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
  return stepTitlesIn(dialogOf(page))
}

async function stepTitlesIn(dialog: Locator) {
  const titles: string[] = []
  const total = Number((await dialog.getByText(/^Step 1 of \d+$/).innerText()).match(/of (\d+)/)![1])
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

test('Skip Tutorial, Escape and a backdrop click all stop it opening by itself; leaving partway keeps the place', async () => {
  // Popup standard (HDV-33): the dimmed backdrop closes it like Escape and the X. On the automatic first step that counts as skipping.
  const backdropFirst = await openHarness({ tutorial: 'pending' })
  await dialogOf(backdropFirst.page).waitFor()
  assert.equal(await backdropFirst.page.evaluate(() => document.querySelector('dialog')?.matches(':modal')), true)
  await backdropFirst.page.mouse.click(30, 450)
  await dialogOf(backdropFirst.page).waitFor({ state: 'detached' })
  assert.equal((await metaOf(backdropFirst.page, 'dealer_admin')).status, 'skipped')
  await backdropFirst.page.reload({ waitUntil: 'networkidle' })
  await backdropFirst.page.locator('.portal-main h1').first().waitFor()
  await backdropFirst.page.waitForTimeout(300)
  assert.equal(await dialogOf(backdropFirst.page).count(), 0)
  await backdropFirst.context.close()

  // Partway through, a backdrop click keeps the user's place exactly like Escape does.
  const partway = await openHarness({ tutorial: 'pending' })
  await dialogOf(partway.page).waitFor()
  await toStep(partway.page, ADMIN_TITLES, 'Website Branding Studio')
  await partway.page.mouse.click(30, 450)
  await dialogOf(partway.page).waitFor({ state: 'detached' })
  assert.deepEqual({ status: (await metaOf(partway.page, 'dealer_admin')).status, step: (await metaOf(partway.page, 'dealer_admin')).step }, { status: 'in_progress', step: 'branding' })
  await partway.context.close()

  const { page, context } = await openHarness({ tutorial: 'pending' })
  const dialog = dialogOf(page)
  await dialog.waitFor()
  // Pressing inside the popup and releasing on the backdrop (selecting text) does not close it.
  const box = (await dialog.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + 30)
  await page.mouse.down()
  await page.mouse.move(30, 450)
  await page.mouse.up()
  await page.waitForTimeout(200)
  assert.equal(await dialog.count(), 1)
  // The page behind is inert while it is open.
  assert.equal(await page.evaluate(() => document.querySelector('dialog')?.matches(':modal')), true)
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
  await dialog.getByText(WELCOME_DESCRIPTION_MEMBER).waitFor()
  await shot(page, 'member-step1-mobile-390')
  assert.deepEqual(await stepTitles(page), MEMBER_TITLES)
  assert.doesNotMatch(await dialog.innerText(), /Company Profile|Branding Studio|Company Information|Settings|customize your Door Builder/)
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
    // The Branding Studio has its own page tutorial button (see tests/pageTutorials.test.ts); the Dashboards keep the welcome tour.
    await page.getByRole('button', { name: path === '/company/branding' ? 'Open the tutorial for this page' : 'Open the Dealer Portal tutorial' }).waitFor()
    await context.close()
  }
  const studio = readFileSync('src/pages/BrandingStudioPage.tsx', 'utf8')
  assert.match(studio, /\{mode === 'dealer' \? <PageTutorialButton \/> : null\}/)
})

test('the Branding Studio ⓘ sits by the heading, opens its page tutorial, and leaves Save and Discard as they were', async () => {
  for (const width of [1440, 1024, 768, 390, 375]) {
    const { page, context } = await openHarness({ path: '/company/branding', width })
    const help = page.locator('.branding-studio__title-row').getByRole('button', { name: 'Open the tutorial for this page' })
    await help.waitFor()
    const box = await help.boundingBox()
    assert.ok(box && box.y >= 0 && box.y + box.height <= 400 && box.x + box.width <= width, `ⓘ visible near the top at ${width}`)
    assert.equal(await page.getByRole('button', { name: 'Save Changes' }).first().isDisabled(), true)
    assert.equal(await page.getByRole('button', { name: 'Discard Changes' }).first().isDisabled(), true)
    if (width === 1440 || width === 375) await shot(page, `studio-help-${width < 768 ? 'mobile' : 'desktop'}-${width}`)
    await help.focus()
    await page.keyboard.press('Enter')
    const popup = page.getByRole('dialog', { name: 'Website Branding Studio' })
    await popup.waitFor()
    assert.equal(await dialogOf(page).count(), 0, 'not the welcome tour')
    await popup.getByRole('button', { name: 'Next', exact: true }).click()
    await popup.getByRole('heading', { level: 3 }).waitFor()
    await page.keyboard.press('Escape')
    await popup.waitFor({ state: 'detached' })
    assert.equal(await page.getByRole('button', { name: 'Save Changes' }).first().isDisabled(), true)
    await context.close()
  }
})

test('the popup fits and scrolls inside itself from desktop to phone, with no page overflow', async () => {
  for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [390, 844], [375, 667], [375, 380]] as const) {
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
    if (width === 375 && height === 380) {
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

// ---------- Step buttons, progress and Continue ----------

const PAGE_HEADING: Record<string, RegExp> = {
  dashboard: /^Welcome, /, company: /^Company Profile$/, branding: /^Website Branding Studio$/, leads: /^Leads$/, marketing: /^Marketing Tools$/,
}
const START_ELSEWHERE: Record<string, string> = { dashboard: '/leads', company: '/dashboard', branding: '/dashboard', leads: '/dashboard', marketing: '/dashboard' }
const ACTION_LABEL: Record<string, string> = { dashboard: 'Go to Dashboard', company: 'Open Company Profile', branding: 'Customize Branding', leads: 'View Leads', marketing: 'Open Marketing Tools' }
const metaOf = (page: Page, role: 'dealer_admin' | 'member') => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? 'null')?.hgi_welcome_tutorial ?? null, `harness-account-metadata:harness-${role}`)

async function toStep(page: Page, titles: string[], title: string) {
  const dialog = dialogOf(page)
  for (let index = 0; index < titles.indexOf(title); index += 1) await dialog.getByRole('button', { name: 'Next', exact: true }).click()
  await dialog.getByRole('heading', { name: title, level: 3 }).waitFor()
}

test('each step button closes the popup, opens the right page and focuses its heading, for Admins and Members', async () => {
  const roles: Array<['dealer_admin' | 'member', string[], string[]]> = [
    ['dealer_admin', ['dashboard', 'company', 'branding', 'leads', 'marketing'], ADMIN_TITLES],
    ['member', ['dashboard', 'leads', 'marketing'], MEMBER_TITLES],
  ]
  for (const [role, ids, titles] of roles) {
    for (const id of ids) {
      const { page, context } = await openHarness({ tutorial: 'pending', role: role === 'member' ? 'member' : 'admin', path: START_ELSEWHERE[id] })
      const dialog = dialogOf(page)
      await dialog.waitFor()
      await toStep(page, [...titles], titles[ids.indexOf(id)])
      const button = dialog.getByRole('button', { name: ACTION_LABEL[id] })
      assert.equal(await button.count(), 1)
      const box = await button.boundingBox()
      assert.ok(box && box.height >= 44, `${id} button is a comfortable tap target`)
      await button.click()
      await dialog.waitFor({ state: 'detached' })
      try {
        await page.waitForFunction((pattern) => new RegExp(pattern).test(document.querySelector('main h1')?.textContent ?? ''), PAGE_HEADING[id].source, { timeout: 8000 })
        // Focus lands on the new page's heading and nothing is left inert.
        await page.waitForFunction(() => document.activeElement === document.querySelector('main h1'), undefined, { timeout: 8000 })
      } catch (error) {
        throw new Error(`${role} ${id}: heading=${await page.evaluate(() => document.querySelector('main h1')?.textContent)} focus=${await page.evaluate(() => document.activeElement?.tagName + ':' + document.activeElement?.textContent?.slice(0, 40))} ${error}`)
      }
      assert.equal(await page.evaluate(() => document.body.classList.contains('has-dialog')), false)
      const saved = await metaOf(page, role)
      const nextId = ids[ids.indexOf(id) + 1]
      assert.equal(saved.status, nextId ? 'in_progress' : 'completed', `${role} ${id}`)
      assert.equal(saved.step, nextId, `${role} ${id} keeps the place at the next step`)
      await context.close()
    }
  }
})

test('a Dealer Member never sees or reaches an admin-only step or page from the tutorial', async () => {
  const { page, context } = await openHarness({ tutorial: 'pending', role: 'member' })
  const dialog = dialogOf(page)
  await dialog.waitFor()
  const seen: string[] = []
  for (let index = 0; index < 3; index += 1) {
    seen.push(await dialog.locator('h3').innerText())
    seen.push(await dialog.locator('.welcome-tutorial__action').innerText())
    if (index < 2) await dialog.getByRole('button', { name: 'Next', exact: true }).click()
  }
  assert.doesNotMatch(seen.join(' '), /Company Profile|Branding|Settings/)
  assert.equal(await dialog.locator('a').count(), 0)
  // A saved admin-only step (for example from stale data) cannot make a Member resume at it.
  await context.close()
  const stale = await openHarness({ role: 'member', tutorial: 'in_progress', extra: '&tutorialStep=branding' })
  await stale.page.getByRole('button', { name: 'Open the Dealer Portal tutorial' }).click()
  await dialogOf(stale.page).getByText('Step 1 of 3').waitFor()
  assert.equal(await dialogOf(stale.page).getByRole('button', { name: 'Continue' }).count(), 0)
  await stale.context.close()
})

test('leaving partway keeps the place; ⓘ offers Continue or Start over; Skip and Finish are final', async () => {
  const { page, context } = await openHarness({ tutorial: 'pending' })
  const dialog = dialogOf(page)
  await dialog.waitFor()
  await toStep(page, ADMIN_TITLES, 'Website Branding Studio')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual({ status: (await metaOf(page, 'dealer_admin')).status, step: (await metaOf(page, 'dealer_admin')).step }, { status: 'in_progress', step: 'branding' })

  // Refresh: it does not open by itself, and ⓘ offers to continue.
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.portal-main h1').first().waitFor()
  await page.waitForTimeout(300)
  assert.equal(await dialog.count(), 0)
  const help = page.getByRole('button', { name: 'Open the Dealer Portal tutorial' })
  await help.click()
  await dialog.getByRole('heading', { name: 'Pick up where you left off?' }).waitFor()
  await dialog.getByText('You were on step 3 of 5:').waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Back' }).count(), 0)
  await shot(page, 'admin-continue-desktop-1440')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await dialog.getByText('Step 3 of 5').waitFor()
  await dialog.getByRole('heading', { name: 'Website Branding Studio', level: 3 }).waitFor()

  // Closing the resumed tutorial at the same step keeps the place; Start over begins at step 1.
  await dialog.getByRole('button', { name: 'Close tutorial' }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal((await metaOf(page, 'dealer_admin')).step, 'branding')
  await help.click()
  await dialog.getByRole('button', { name: 'Start over' }).click()
  await dialog.getByText('Step 1 of 5').waitFor()
  await dialog.getByRole('button', { name: 'Close tutorial' }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal((await metaOf(page, 'dealer_admin')).step, 'branding', 'closing at step 1 does not erase the saved place')

  // Skip from the Continue prompt is final: no more Continue, and nothing opens by itself.
  await help.click()
  await dialog.getByRole('button', { name: 'Skip Tutorial' }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal((await metaOf(page, 'dealer_admin')).status, 'skipped')
  await help.click()
  await dialog.getByText('Step 1 of 5').waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Continue' }).count(), 0)
  // Walking through a finished tutorial again changes nothing that is saved.
  await toStep(page, ADMIN_TITLES, 'Marketing Tools')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.equal((await metaOf(page, 'dealer_admin')).status, 'skipped')
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.portal-main h1').first().waitFor()
  await page.waitForTimeout(300)
  assert.equal(await dialog.count(), 0)
  await context.close()

  // Finish is final too.
  const done = await openHarness({ tutorial: 'in_progress', extra: '&tutorialStep=leads' })
  await done.page.getByRole('button', { name: 'Open the Dealer Portal tutorial' }).click()
  await dialogOf(done.page).getByText('You were on step 4 of 5:').waitFor()
  await dialogOf(done.page).getByRole('button', { name: 'Continue' }).click()
  await dialogOf(done.page).getByText('Step 4 of 5').waitFor()
  await dialogOf(done.page).getByRole('button', { name: 'Next', exact: true }).click()
  await dialogOf(done.page).getByRole('button', { name: 'Finish' }).click()
  await dialogOf(done.page).waitFor({ state: 'detached' })
  assert.equal((await metaOf(done.page, 'dealer_admin')).status, 'completed')
  assert.equal((await metaOf(done.page, 'dealer_admin')).step, undefined)
  await done.context.close()
})

test('progress is per user: another user on the same browser neither sees nor changes it', async () => {
  const { page, context } = await openHarness({ tutorial: 'pending' })
  await dialogOf(page).waitFor()
  await toStep(page, ADMIN_TITLES, 'Leads')
  await dialogOf(page).getByRole('button', { name: 'Close tutorial' }).click()
  await dialogOf(page).waitFor({ state: 'detached' })
  const admin = await metaOf(page, 'dealer_admin')
  assert.equal(admin.step, 'leads')
  // The Member of the same browser has their own value: nothing to continue, and their pending tutorial still opens.
  await page.goto(`${origin}/?path=%2Fdashboard&role=member&tutorial=pending#dealer-portal-harness`, { waitUntil: 'networkidle' })
  await dialogOf(page).waitFor()
  await dialogOf(page).getByText('Step 1 of 3').waitFor()
  assert.equal(await dialogOf(page).getByRole('button', { name: 'Continue' }).count(), 0)
  assert.equal(await metaOf(page, 'member'), null)
  assert.deepEqual(await metaOf(page, 'dealer_admin'), admin)
  await context.close()
})

test('if saving to the account fails, leaving partway still stops it opening by itself on this device', async () => {
  const { page, context } = await openHarness({ tutorial: 'pending', extra: '&tutorialSave=fail' })
  await dialogOf(page).waitFor()
  await toStep(page, ADMIN_TITLES, 'Leads')
  await dialogOf(page).getByRole('button', { name: 'Close tutorial' }).click()
  await dialogOf(page).waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => window.localStorage.getItem('hgi:welcome-tutorial:v1:harness-dealer_admin')), 'in_progress:leads')
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.portal-main h1').first().waitFor()
  await page.waitForTimeout(300)
  assert.equal(await dialogOf(page).count(), 0)
  await page.getByRole('button', { name: 'Open the Dealer Portal tutorial' }).click()
  await dialogOf(page).getByText('You were on step 4 of 5:').waitFor()
  await context.close()
})

test('real app: progress follows the user through refresh, sign-out and another device, and a step button navigates', async () => {
  const account = newAccount({ hgi_welcome_tutorial: { version: 1, status: 'pending', updated_at: '2026-12-02T12:00:00.000Z' } })
  const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
  await installSupabase(context, account)
  const page = await context.newPage()
  await signIn(page, 'Sample-start-1')
  await dialogOf(page).waitFor()
  await toStep(page, ADMIN_TITLES, 'Leads')
  await page.keyboard.press('Escape')
  await dialogOf(page).waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
  assert.deepEqual({ status: (account.metadata.hgi_welcome_tutorial as { status: string }).status, step: (account.metadata.hgi_welcome_tutorial as { step: string }).step }, { status: 'in_progress', step: 'leads' })
  assert.equal(account.userUpdates.length, 1)
  assert.deepEqual(Object.keys(account.userUpdates[0]), ['data'], 'only the profile data is written, never a password or setting')

  await page.getByRole('button', { name: 'Sign Out' }).first().click()
  await page.getByRole('button', { name: 'Sign In' }).waitFor()
  await signIn(page, 'Sample-start-1')
  await settled(page)
  assert.equal(await dialogOf(page).count(), 0, 'not automatically after signing back in')
  await context.close()

  // Another device: ⓘ offers Continue at the saved step; its button navigates to the real route.
  const other = await browser!.newContext({ viewport: { width: 390, height: 844 } })
  await installSupabase(other, account)
  const phone = await other.newPage()
  await signIn(phone, 'Sample-start-1')
  await settled(phone)
  assert.equal(await dialogOf(phone).count(), 0)
  await phone.getByRole('button', { name: 'Open the Dealer Portal tutorial' }).click()
  await dialogOf(phone).getByText('You were on step 4 of 5:').waitFor()
  await dialogOf(phone).getByRole('button', { name: 'Continue' }).click()
  await dialogOf(phone).getByRole('button', { name: 'View Leads' }).click()
  await dialogOf(phone).waitFor({ state: 'detached' })
  await phone.waitForURL(`${origin}/leads`)
  await phone.getByRole('heading', { name: 'Leads', level: 1 }).waitFor()
  await phone.waitForTimeout(300)
  assert.equal((account.metadata.hgi_welcome_tutorial as { step: string }).step, 'marketing')
  assert.deepEqual(account.dataWrites, [])
  await other.close()
})

// ---------- Screenshots of every step (only when WELCOME_TUTORIAL_SHOTS is set) ----------

test('screenshots: every step for an Admin and a Member, on desktop and mobile', async () => {
  if (!shots) return
  for (const [role, ids, titles] of [
    ['admin', ['dashboard', 'company', 'branding', 'leads', 'marketing'], ADMIN_TITLES],
    ['member', ['dashboard', 'leads', 'marketing'], MEMBER_TITLES],
  ] as const) {
    for (const [width, label] of [[1440, 'desktop-1440'], [390, 'mobile-390']] as const) {
      const { page, context } = await openHarness({ tutorial: 'pending', role, width })
      await dialogOf(page).waitFor()
      for (let index = 0; index < ids.length; index += 1) {
        await dialogOf(page).getByRole('heading', { name: titles[index], level: 3 }).waitFor()
        await shot(page, `${role}-step${index + 1}-${ids[index]}-${label}`)
        if (index < ids.length - 1) await dialogOf(page).getByRole('button', { name: 'Next', exact: true }).click()
      }
      await context.close()
    }
  }
})

// ---------- Every role gets onboarding for the pages it can open ----------

const HGI_ROLES = ['hgi_representative', 'billing_admin', 'super_admin'] as const
const HGI_TITLES: Record<(typeof HGI_ROLES)[number], string[]> = {
  hgi_representative: ['Dashboard', 'Dealers', 'All Leads', 'Inventory'],
  billing_admin: ['Dashboard', 'Dealers', 'All Leads', 'Inventory', 'AI Usage', 'Billing', 'Billing Access'],
  super_admin: ['Dashboard', 'Dealers', 'All Leads', 'Inventory', 'AI Usage', 'Billing Access', 'User Management'],
}
const HGI_PATHS: Record<(typeof HGI_ROLES)[number], string[]> = {
  hgi_representative: ['/admin', '/admin/dealers', '/admin/leads', '/admin/inventory'],
  billing_admin: ['/admin', '/admin/dealers', '/admin/leads', '/admin/inventory', '/admin/ai-usage', '/admin/billing', '/admin/billing/access'],
  super_admin: ['/admin', '/admin/dealers', '/admin/leads', '/admin/inventory', '/admin/ai-usage', '/admin/billing/access', '/admin/users'],
}
const HGI_DESCRIPTIONS = { hgi_representative: WELCOME_DESCRIPTION_HGI_REPRESENTATIVE, billing_admin: WELCOME_DESCRIPTION_BILLING_ADMIN, super_admin: WELCOME_DESCRIPTION_SUPER_ADMIN }

test('each role gets its own variant: titles, steps, paths and welcome text', () => {
  // The three Home Guard roles come from the same two checks AdminLayout uses for its menu.
  assert.equal(adminTutorialRole(false, false), 'hgi_representative')
  assert.equal(adminTutorialRole(false, true), 'billing_admin')
  assert.equal(adminTutorialRole(true, false), 'super_admin')
  assert.equal(adminTutorialRole(true, true), 'super_admin')

  assert.deepEqual(tutorialSteps('dealer_admin').map((step) => step.title), ADMIN_TITLES)
  assert.deepEqual(tutorialSteps('member').map((step) => step.title), MEMBER_TITLES)
  for (const role of HGI_ROLES) {
    assert.deepEqual(tutorialSteps(role).map((step) => step.title), HGI_TITLES[role], role)
    assert.deepEqual(tutorialSteps(role).map((step) => step.path), HGI_PATHS[role], role)
    assert.equal(welcomeDescription(role), HGI_DESCRIPTIONS[role], role)
    assert.equal(welcomeTitle(role), WELCOME_TITLE_HGI)
    assert.equal(tutorialEyebrow(role), 'Home Guard Admin Portal')
    assert.equal(tutorialHelpLabel(role), 'Open the Admin Portal tutorial')
    assert.equal(tourIntro(role), 'A quick tour of the Admin Portal.')
    for (const step of tutorialSteps(role)) {
      assert.ok(step.path.startsWith('/admin'), `${role} ${step.path} is an Admin Portal page`)
      assert.ok(step.text.split(/(?<=\.)\s/).length <= 2 && step.text.length <= 140, `${role} ${step.title} stays short`)
    }
  }
  // Only a Dealer Member sees the Member welcome text, and Dealer roles never get an Admin Portal page.
  for (const role of ['dealer_admin', ...HGI_ROLES] as const) assert.notEqual(welcomeDescription(role), WELCOME_DESCRIPTION_MEMBER, role)
  assert.equal(welcomeDescription('member'), WELCOME_DESCRIPTION_MEMBER)
  assert.equal(welcomeDescription('dealer_admin'), WELCOME_DESCRIPTION)
  for (const role of ['dealer_admin', 'member'] as const) {
    assert.equal(welcomeTitle(role), WELCOME_TITLE)
    assert.equal(tutorialHelpLabel(role), 'Open the Dealer Portal tutorial')
    for (const step of tutorialSteps(role)) assert.ok(!step.path.startsWith('/admin'), `${role} ${step.path}`)
  }
  // A step is never offered to, or opened for, a role that is not on its list.
  for (const step of tutorialSteps('super_admin')) assert.equal(tutorialStepPath('hgi_representative', step), step.roles.includes('hgi_representative') ? step.path : null)
  assert.equal(tutorialStepPath('member', tutorialSteps('billing_admin')[5]), null)
  // The Branding sentence is kept word for word.
  const branding = tutorialSteps('dealer_admin').find((step) => step.id === 'branding')
  assert.ok(branding?.text.includes('Logo files save right away; placement, size and colors need Save Changes.'))
  // Progress: the same saved key and rules work for every role, and a step from another role's list never resumes.
  assert.deepEqual(stateOnLeave('billing_admin', 'pending', 'dismiss', 4), { status: 'in_progress', step: 'admin_ai_usage' })
  assert.deepEqual(stateOnLeave('hgi_representative', 'pending', 'action', 3), { status: 'completed' })
  assert.equal(resumeIndex('billing_admin', 'in_progress', 'admin_billing'), 5)
  assert.equal(resumeIndex('super_admin', 'in_progress', 'admin_billing'), null)
  assert.equal(resumeIndex('hgi_representative', 'in_progress', 'admin_ai_usage'), null)
  assert.equal(resumeIndex('member', 'in_progress', 'admin_dealers'), null)
})

test('the Admin Portal mounts the tutorial and an ⓘ, and uses the same saved progress as the Dealer Portal', () => {
  const layout = readFileSync('src/components/AdminLayout.tsx', 'utf8')
  assert.match(layout, /<WelcomeTutorialProvider role=\{adminTutorialRole\(isBillingAccessManager, isInternalBillingAdmin\)\}/)
  assert.match(readFileSync('src/pages/AdminDashboardPage.tsx', 'utf8'), /<TutorialHelpButton \/>/)
  const app = readFileSync('src/App.tsx', 'utf8')
  assert.match(app, /<AdminLayout[\s\S]*tutorial=\{tutorial\}/)
  assert.match(app, /<PortalLayout[\s\S]*tutorial=\{tutorial\}/)
  assert.equal(app.match(/updateUser\(\{ data: tutorialMetadata\(status, step\) \}\)/g)?.length, 1, 'one save path for every role')
  // Billing-client accounts are outside this change: they keep their own layout without a tutorial.
  assert.doesNotMatch(readFileSync('src/components/BillingClientLayout.tsx', 'utf8'), /Tutorial/)
})

const adminDialog = (page: Page) => page.getByRole('dialog', { name: WELCOME_TITLE_HGI })

async function signInAdmin(page: Page, password: string) {
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await page.getByRole('heading', { name: 'Home Guard Admin Dashboard' }).waitFor()
}

for (const role of HGI_ROLES) {
  test(`real app: a first-time ${role.replace('_', ' ')} sees only their own variant once, can close it on the backdrop, and reopens it from ⓘ`, async () => {
    const account = newAccount({ hgi_welcome_tutorial: { version: 1, status: 'pending', updated_at: '2026-12-02T15:00:00.000Z' } })
    const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
    await installSupabase(context, account, role)
    const page = await context.newPage()
    await signInAdmin(page, 'Sample-start-1')
    const dialog = adminDialog(page)
    await dialog.waitFor()
    assert.equal(await dialogOf(page).count(), 0, 'not the Dealer Portal title')
    await dialog.getByText(HGI_DESCRIPTIONS[role], { exact: true }).waitFor()
    for (const text of [WELCOME_DESCRIPTION, WELCOME_DESCRIPTION_MEMBER]) assert.equal(await dialog.getByText(text, { exact: true }).count(), 0)
    assert.equal(await dialog.locator('.eyebrow').textContent(), 'Home Guard Admin Portal')
    assert.deepEqual(await stepTitlesIn(dialog), HGI_TITLES[role])
    // No dealer-only wording anywhere in the popup.
    assert.doesNotMatch(await dialog.innerText(), /Company Profile|Branding Studio|Marketing Tools|Logo files save/)
    await shot(page, `${role}-last-step-desktop-1280`)
    await page.setViewportSize({ width: 390, height: 844 })
    await shot(page, `${role}-last-step-mobile-390`)
    const phone = await dialog.evaluate((element) => { const r = element.getBoundingClientRect(); const x = element.querySelector('.welcome-tutorial__close')!.getBoundingClientRect(); return { fits: r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight + 0.5, xInside: x.right <= r.right && x.top >= r.top, noSideways: document.documentElement.scrollWidth <= window.innerWidth } })
    assert.deepEqual(phone, { fits: true, xInside: true, noSideways: true }, 'fits a phone with the X in view')
    await page.setViewportSize({ width: 1280, height: 900 })

    // Backdrop closes it and keeps the place (step 7 of 7 etc.), saved on the account.
    await page.mouse.click(5, 5)
    await dialog.waitFor({ state: 'detached' })
    await page.waitForTimeout(300)
    const saved = account.metadata.hgi_welcome_tutorial as { status: string; step?: string }
    assert.equal(saved.status, 'in_progress')
    assert.equal(saved.step, tutorialSteps(role).at(-1)!.id)

    // Refresh: in progress never opens by itself.
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByRole('heading', { name: 'Home Guard Admin Dashboard' }).waitFor()
    await settled(page)
    assert.equal(await dialog.count(), 0)
    // ⓘ offers Continue; Start over begins at step 1.
    await page.getByRole('button', { name: 'Open the Admin Portal tutorial' }).click()
    await dialog.getByRole('heading', { name: 'Pick up where you left off?' }).waitFor()
    await dialog.getByRole('button', { name: 'Start over' }).click()
    await dialog.getByText(`Step 1 of ${HGI_TITLES[role].length}`).waitFor()
    await dialog.getByRole('button', { name: 'Skip Tutorial' }).click()
    await dialog.waitFor({ state: 'detached' })
    await page.waitForTimeout(300)
    assert.equal((account.metadata.hgi_welcome_tutorial as { status: string }).status, 'skipped')
    assert.deepEqual(account.dataWrites, [], 'only Auth user_metadata changed')
    await context.close()
  })

  test(`real app: every ${role.replace('_', ' ')} step button opens a page that role can reach`, async () => {
    const total = HGI_TITLES[role].length
    const account = newAccount({ hgi_welcome_tutorial: { version: 1, status: 'completed', updated_at: '2026-12-02T15:00:00.000Z' } })
    const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
    await installSupabase(context, account, role)
    const page = await context.newPage()
    await signInAdmin(page, 'Sample-start-1')
    const dialog = adminDialog(page)
    for (let index = 0; index < total; index += 1) {
      if (index > 0) await page.goto(`${origin}/admin`, { waitUntil: 'networkidle' })
      await page.getByRole('heading', { name: 'Home Guard Admin Dashboard' }).waitFor()
      await page.getByRole('button', { name: 'Open the Admin Portal tutorial' }).click()
      await dialog.waitFor()
      for (let next = 0; next < index; next += 1) await dialog.getByRole('button', { name: 'Next', exact: true }).click()
      await dialog.getByRole('heading', { name: HGI_TITLES[role][index], level: 3 }).waitFor()
      await dialog.locator('.welcome-tutorial__action').click()
      await dialog.waitFor({ state: 'detached' })
      await page.waitForFunction((path) => window.location.pathname === path, HGI_PATHS[role][index])
      await page.locator('.portal-main h1').first().waitFor()
      await settled(page)
      assert.equal(new URL(page.url()).pathname, HGI_PATHS[role][index], `${role} stays on ${HGI_PATHS[role][index]}, not redirected away`)
    }
    assert.equal((account.metadata.hgi_welcome_tutorial as { status: string }).status, 'completed', 'a finished tour is never rewritten')
    await context.close()
  })
}

test('real app: a first-time Dealer Admin and Dealer Member still get the Dealer Portal welcome text, and only the Member gets the Member text', async () => {
  for (const [role, description, titles] of [['dealer_admin', WELCOME_DESCRIPTION, ADMIN_TITLES], ['member', WELCOME_DESCRIPTION_MEMBER, MEMBER_TITLES]] as const) {
    const account = newAccount({ hgi_welcome_tutorial: { version: 1, status: 'pending', updated_at: '2026-12-02T15:00:00.000Z' } })
    const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
    await installSupabase(context, account, role)
    const page = await context.newPage()
    await signIn(page, 'Sample-start-1')
    await dialogOf(page).waitFor()
    await dialogOf(page).getByText(description, { exact: true }).waitFor()
    assert.equal(await dialogOf(page).getByText(role === 'member' ? WELCOME_DESCRIPTION : WELCOME_DESCRIPTION_MEMBER, { exact: true }).count(), 0, role)
    assert.equal(await adminDialog(page).count(), 0)
    assert.deepEqual(await stepTitlesIn(dialogOf(page)), titles)
    await context.close()
  }
})

test('real app: a Home Guard admin who never went through an invitation is not interrupted', async () => {
  const account = newAccount({})
  const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
  await installSupabase(context, account, 'billing_admin')
  const page = await context.newPage()
  await signInAdmin(page, 'Sample-start-1')
  await settled(page)
  assert.equal(await adminDialog(page).count(), 0)
  await page.getByRole('button', { name: 'Open the Admin Portal tutorial' }).click()
  await adminDialog(page).waitFor()
  await page.keyboard.press('Escape')
  await adminDialog(page).waitFor({ state: 'detached' })
  assert.deepEqual(account.userUpdates, [], 'an existing account closing it saves nothing')
  await context.close()
})
