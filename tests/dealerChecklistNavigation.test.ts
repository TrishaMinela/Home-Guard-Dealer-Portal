import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Page } from 'playwright-core'

const port = 5228
const origin = `http://127.0.0.1:${port}`
const dealerId = '6f2c1a40-8b1e-4d3a-9c77-1a2b3c4d5e6f'
const artifacts = '/opt/cursor/artifacts/dealer-checklist-nav'
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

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
    try {
      if ((await fetch(`${origin}/`)).ok) return
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(log || 'Portal dev server did not start')
}

test.before(async () => {
  mkdirSync(artifacts, { recursive: true })
  await startServer()
  browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

async function openOverview(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: width < 700 ? 844 : 900 })
  await page.goto(`${origin}/#dealer-detail-preview`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Setup Checklist' }).waitFor()
}

function backLink(page: Page) {
  return page.getByRole('link', { name: 'Back to Overview' })
}

test('manual checklist rows are not links and each dealer tab has one overview back button', async () => {
  const page = await browser!.newPage()
  await page.route('**/rest/v1/dealer_onboarding_checklist**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  await page.route('**/rest/v1/rpc/set_dealer_onboarding_check**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  await openOverview(page)

  for (const id of ['workflows', 'lead-routing']) {
    const row = page.locator(`[data-setup-id="${id}"]`)
    assert.equal(await row.locator('a').count(), 0, id)
    assert.equal(await row.locator('.dealer-setup__static button, .dealer-setup__static a').count(), 0, id)
    assert.equal(await row.locator('button').count(), 1, id)
    const cursor = await row.locator('.dealer-setup__static').evaluate((element) => getComputedStyle(element).cursor)
    assert.equal(cursor, 'default', id)
    const handler = await row.locator('.dealer-setup__static').evaluate((element) => element.getAttribute('onclick'))
    assert.equal(handler, null, id)
  }
  await page.locator('[data-setup-id="workflows"]').click()
  await page.getByRole('heading', { name: 'Dealer summary' }).waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Company Details' }).count(), 0)
  assert.equal(await backLink(page).count(), 0)
  await page.locator('#setup-checklist').screenshot({ path: `${artifacts}/overview-checklist-desktop.png` })

  const tabs = [
    ['Company', 'company-back-desktop.png'],
    ['Branding', 'branding-back-desktop.png'],
    ['Leads & Webhook', 'leads-back-desktop.png'],
    ['Marketing', ''],
    ['CRM', ''],
    ['Visualizer', ''],
    ['Access', ''],
  ] as const
  for (const [label, shot] of tabs) {
    await page.locator('.dealer-detail-nav').getByRole('link', { name: label, exact: true }).click()
    const link = backLink(page)
    await link.waitFor()
    assert.equal(await link.count(), 1, label)
    const href = await link.getAttribute('href')
    assert.equal(href, `/admin/dealers/${dealerId}#setup-checklist`, label)
    const shape = await link.evaluate((element) => {
      const bar = element.closest('.dd-section-bar')?.getBoundingClientRect().width ?? 0
      return {
        tag: element.tagName,
        nested: element.querySelectorAll('a, button').length,
        width: element.getBoundingClientRect().width,
        bar,
        text: element.textContent ?? '',
      }
    })
    assert.equal(shape.tag, 'A', label)
    assert.equal(shape.nested, 0, label)
    assert.match(shape.text, /Back to Overview/)
    assert.match(shape.text, /Return to the dealer setup checklist\./)
    assert.ok(shape.width > shape.bar * 0.9, label)
    if (shot === 'leads-back-desktop.png') {
      await page.screenshot({ path: `${artifacts}/${shot}`, clip: { x: 0, y: 0, width: 1280, height: 460 } })
    } else if (shot) {
      await page.screenshot({ path: `${artifacts}/${shot}` })
    }
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.dealer-detail-nav').getByRole('link', { name: 'Company', exact: true }).click()
  await backLink(page).waitFor()
  assert.equal(await backLink(page).count(), 1)
  await backLink(page).scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${artifacts}/company-back-mobile.png` })
  await page.locator('.dealer-detail-nav').getByRole('link', { name: 'Marketing', exact: true }).click()
  await backLink(page).waitFor()
  assert.equal(await backLink(page).count(), 1)
  await backLink(page).scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${artifacts}/marketing-back-mobile.png` })

  await page.setViewportSize({ width: 1280, height: 900 })
  await backLink(page).click()
  await page.waitForFunction(() => document.activeElement?.id === 'setup-checklist')
  await page.getByRole('heading', { name: 'Setup Checklist' }).waitFor()
  assert.equal(await backLink(page).count(), 0)
  await page.locator('#setup-checklist').screenshot({ path: `${artifacts}/overview-after-back-desktop.png` })
  await page.close()
})

function checklistBox(page: Page, title: string) {
  return page.getByRole('button', { name: `${title} checklist item` })
}

test('manual checklist boxes save for every admin, roll back a failed save, and survive reload', async () => {
  const page = await browser!.newPage()
  const saved = new Map<string, { completed: boolean; version: number }>()
  let failSave = false
  await page.route('**/rest/v1/dealer_onboarding_checklist**', async (route) => {
    const rows = [...saved.entries()].map(([item_key, row]) => ({ item_key, completed: row.completed, version: row.version }))
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) })
  })
  await page.route('**/rest/v1/rpc/set_dealer_onboarding_check**', async (route) => {
    if (failSave) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: '57014', message: 'timeout' }) })
      return
    }
    const body = JSON.parse(route.request().postData() || '{}') as { p_item_key: string; p_completed: boolean; p_expected_version: number }
    const current = saved.get(body.p_item_key)
    if (current && current.version !== body.p_expected_version) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ item_key: body.p_item_key, completed: current.completed, version: current.version, conflict: true }]) })
      return
    }
    const next = { completed: body.p_completed, version: (current?.version ?? 0) + 1 }
    saved.set(body.p_item_key, next)
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ item_key: body.p_item_key, completed: next.completed, version: next.version, conflict: false }]) })
  })
  await openOverview(page)
  await page.getByText('Loading shared checks…').waitFor({ state: 'hidden' })
  const workflows = checklistBox(page, 'Zapier, Google Sheets, and Personify')
  const routing = checklistBox(page, 'Lead routing verification')
  assert.equal(await page.locator('[data-setup-id="company-details"] button').count(), 0)
  assert.equal(await page.locator('[data-setup-id="company-details"] .dd-check--ready').count(), 1)
  assert.equal(await workflows.getAttribute('aria-pressed'), 'false')

  await workflows.click()
  await routing.click()
  await page.getByRole('button', { name: 'Zapier, Google Sheets, and Personify checklist item' }).waitFor()
  assert.equal(await workflows.getAttribute('aria-pressed'), 'true')
  assert.equal(await routing.getAttribute('aria-pressed'), 'true')
  await page.locator('[data-setup-id="workflows"] p').click()
  assert.equal(await page.getByRole('heading', { name: 'Setup Checklist' }).count(), 1)
  assert.equal(await workflows.getAttribute('aria-pressed'), 'true')
  await page.locator('#setup-checklist').screenshot({ path: `${artifacts}/shared-checks-checked.png` })

  failSave = true
  await workflows.click()
  await page.getByRole('alert').getByText('That check could not be saved. It has been put back.').waitFor()
  assert.equal(await workflows.getAttribute('aria-pressed'), 'true')
  await page.locator('#setup-checklist').screenshot({ path: `${artifacts}/shared-checks-save-failed.png` })
  failSave = false

  await page.locator('[data-setup-id="marketing"] .dealer-setup__link').click()
  await page.getByRole('heading', { name: 'Marketing Tools' }).waitFor()
  await page.locator('.dealer-detail-nav').getByRole('link', { name: 'Overview', exact: true }).click()
  await page.getByRole('heading', { name: 'Setup Checklist' }).waitFor()
  assert.equal(await checklistBox(page, 'Marketing Tools and Banner Library').getAttribute('aria-pressed'), 'false')

  await page.reload({ waitUntil: 'networkidle' })
  await page.getByText('Loading shared checks…').waitFor({ state: 'hidden' })
  assert.equal(await checklistBox(page, 'Zapier, Google Sheets, and Personify').getAttribute('aria-pressed'), 'true')
  assert.equal(await checklistBox(page, 'Lead routing verification').getAttribute('aria-pressed'), 'true')
  await page.locator('#setup-checklist').screenshot({ path: `${artifacts}/shared-checks-after-reload.png` })
  await page.close()
})
