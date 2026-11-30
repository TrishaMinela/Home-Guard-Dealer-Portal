import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type BrowserContext, type Page } from 'playwright-core'

// Checklist saves with realistic delays, all against mocked Supabase responses.
// The mock only applies a save if the request arrives before the page navigates away,
// which is what happens when a refresh cancels a request that has not left the browser.
const port = 5233
const origin = `http://127.0.0.1:${port}`
const delayMs = 700
const WORKFLOWS = 'Zapier, Google Sheets, and Personify'
const ROUTING = 'Lead routing verification'
const MARKETING = 'Marketing Tools and Banner Library'
const CRM = 'CRM integration'
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

type Row = { completed: boolean; version: number }
type SaveBody = { p_item_key: string; p_completed: boolean; p_expected_version: number }

async function startServer() {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let log = ''
  server.stdout?.on('data', (chunk) => { log += chunk })
  server.stderr?.on('data', (chunk) => { log += chunk })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    try { if ((await fetch(`${origin}/`)).ok) return } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(log || 'Portal dev server did not start')
}

test.before(async () => {
  await startServer()
  browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') } }
})

/** One shared fake database, so two admins in two browsers see the same rows. */
function fakeDatabase() {
  const rows = new Map<string, Row>()
  const calls: SaveBody[] = []
  const failing = new Set<string>()
  async function attach(context: BrowserContext, page: Page) {
    let navigations = 0
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations += 1 })
    await context.route('**/rest/v1/dealer_onboarding_checklist**', async (route) => {
      const body = [...rows.entries()].map(([item_key, row]) => ({ item_key, ...row }))
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {})
    })
    await context.route('**/rest/v1/rpc/set_dealer_onboarding_check**', async (route) => {
      const sentDuring = navigations
      await new Promise((resolve) => setTimeout(resolve, delayMs))
      if (navigations !== sentDuring) { await route.abort().catch(() => {}); return }
      const body = JSON.parse(route.request().postData() || '{}') as SaveBody
      calls.push(body)
      if (failing.has(body.p_item_key)) {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: '57014', message: 'timeout' }) }).catch(() => {})
        return
      }
      const current = rows.get(body.p_item_key)
      if ((current?.version ?? 0) !== body.p_expected_version) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ item_key: body.p_item_key, ...current, conflict: true }]) }).catch(() => {})
        return
      }
      const next = { completed: body.p_completed, version: (current?.version ?? 0) + 1 }
      rows.set(body.p_item_key, next)
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ item_key: body.p_item_key, ...next, conflict: false }]) }).catch(() => {})
    })
  }
  return { rows, calls, failing, attach }
}

async function openAdmin(db: ReturnType<typeof fakeDatabase>) {
  const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  await db.attach(context, page)
  await page.goto(`${origin}/#dealer-detail-preview`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Setup Checklist' }).waitFor()
  await page.getByText('Loading shared checks…').waitFor({ state: 'hidden' })
  return { context, page }
}

const box = (page: Page, title: string) => page.getByRole('button', { name: `${title} checklist item` })
const pressed = async (page: Page, title: string) => (await box(page, title).getAttribute('aria-pressed')) === 'true'
const savingNote = (page: Page) => page.locator('#setup-checklist').getByRole('status').filter({ hasText: 'Saving…' })

test('rapid clicks on several boxes all save, with a visible Saving… note while they are on their way', async () => {
  const db = fakeDatabase()
  const { context, page } = await openAdmin(db)
  await box(page, WORKFLOWS).click()
  await box(page, ROUTING).click()
  await box(page, MARKETING).click()
  assert.equal(await savingNote(page).count(), 1, 'Saving… should show while saves are pending')
  assert.equal(await box(page, WORKFLOWS).isDisabled(), true, 'the same box stays guarded while its save is in flight')
  assert.equal(await box(page, CRM).isDisabled(), false, 'other boxes stay clickable')
  await savingNote(page).waitFor({ state: 'hidden', timeout: 5000 })
  assert.deepEqual(Object.fromEntries(db.rows), {
    workflows: { completed: true, version: 1 },
    'lead-routing': { completed: true, version: 1 },
    marketing: { completed: true, version: 1 },
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByText('Loading shared checks…').waitFor({ state: 'hidden' })
  for (const title of [WORKFLOWS, ROUTING, MARKETING]) assert.equal(await pressed(page, title), true, title)
  await context.close()
})

test('refreshing during a pending save shows the leave-page warning, and choosing Stay loses nothing', async () => {
  const db = fakeDatabase()
  const { context, page } = await openAdmin(db)
  const dialogs: string[] = []
  page.on('dialog', (dialog) => { dialogs.push(dialog.type()); void dialog.dismiss() }) // dismiss = "Stay on page"
  await box(page, WORKFLOWS).click()
  await page.reload({ waitUntil: 'networkidle', timeout: 2000 }).catch(() => { /* the browser kept the page */ })
  assert.deepEqual(dialogs, ['beforeunload'])
  await savingNote(page).waitFor({ state: 'hidden', timeout: 5000 })
  assert.deepEqual(db.rows.get('workflows'), { completed: true, version: 1 })
  await page.reload({ waitUntil: 'networkidle' }) // nothing pending now, so no warning
  assert.deepEqual(dialogs, ['beforeunload'])
  await page.getByText('Loading shared checks…').waitFor({ state: 'hidden' })
  assert.equal(await pressed(page, WORKFLOWS), true)
  await context.close()
})

test('a failed save puts back only that box and says which one failed', async () => {
  const db = fakeDatabase()
  db.failing.add('lead-routing')
  const { context, page } = await openAdmin(db)
  await box(page, WORKFLOWS).click()
  await box(page, ROUTING).click()
  const alert = page.getByRole('alert')
  await alert.waitFor({ timeout: 5000 })
  await savingNote(page).waitFor({ state: 'hidden', timeout: 5000 })
  assert.match((await alert.textContent()) ?? '', new RegExp(`${ROUTING}: That check could not be saved\\. It has been put back\\.`))
  assert.equal(await pressed(page, ROUTING), false, 'failed box is put back')
  assert.equal(await pressed(page, WORKFLOWS), true, 'the other box keeps its saved tick')
  assert.deepEqual(Object.fromEntries(db.rows), { workflows: { completed: true, version: 1 } })
  await context.close()
})

test('two HGI admins at once: different items both persist; the same item is not silently overwritten', async () => {
  const db = fakeDatabase()
  const a = await openAdmin(db)
  const b = await openAdmin(db)

  await Promise.all([box(a.page, WORKFLOWS).click(), box(b.page, ROUTING).click()])
  await Promise.all([savingNote(a.page).waitFor({ state: 'hidden', timeout: 5000 }), savingNote(b.page).waitFor({ state: 'hidden', timeout: 5000 })])
  assert.deepEqual(db.rows.get('workflows'), { completed: true, version: 1 })
  assert.deepEqual(db.rows.get('lead-routing'), { completed: true, version: 1 })

  // Both admins still see CRM as never saved (version 0). Admin A ticks it, then unticks it (version 2, unticked).
  await box(a.page, CRM).click()
  await savingNote(a.page).waitFor({ state: 'hidden', timeout: 5000 })
  await box(a.page, CRM).click()
  await savingNote(a.page).waitFor({ state: 'hidden', timeout: 5000 })
  assert.deepEqual(db.rows.get('crm'), { completed: false, version: 2 })
  // Admin B's screen is stale (version 0) and ticks it. The save must be refused, not overwrite A's choice.
  await box(b.page, CRM).click()
  await savingNote(b.page).waitFor({ state: 'hidden', timeout: 5000 })
  assert.deepEqual(db.rows.get('crm'), { completed: false, version: 2 }, 'stale save must not overwrite')
  const stale = db.calls.at(-1)
  assert.equal(stale?.p_item_key, 'crm')
  assert.equal(stale?.p_completed, true)
  assert.equal(stale?.p_expected_version, 0)
  assert.equal(await pressed(b.page, CRM), false, 'B now shows the latest saved choice')
  assert.match((await b.page.locator('#setup-checklist').getByRole('status').allTextContents()).join(' '), new RegExp(`${CRM}: Another Home Guard admin just saved this check\\. The latest choice is shown\\.`))
  // B's next click now uses the latest version and saves normally.
  await box(b.page, CRM).click()
  await savingNote(b.page).waitFor({ state: 'hidden', timeout: 5000 })
  assert.deepEqual(db.rows.get('crm'), { completed: true, version: 3 })
  await a.context.close()
  await b.context.close()
})
