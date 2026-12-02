import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright from 'playwright-core'

// Dealer-facing Marketing Tools, Company Profile and Website Branding Studio, rendered in the real PortalLayout
// with a synthetic dealer. Every Supabase request is answered locally; nothing reaches a real project.
const port = 5257
const supabase = 'https://example.supabase.co'
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

async function startServer() {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabase, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let log = ''
  server.stdout?.on('data', (chunk) => { log += chunk })
  server.stderr?.on('data', (chunk) => { log += chunk })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`)
      if (response.ok) return
    } catch { /* server still starting */ }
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
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

type Opened = { page: playwright.Page; context: playwright.BrowserContext; profileSaves: Array<Record<string, unknown>> }

async function open(path: string, role: 'admin' | 'member', width = 1440): Promise<Opened> {
  const context = await browser!.newContext({ viewport: { width, height: 900 } })
  const profileSaves: Array<Record<string, unknown>> = []
  await context.route(`${supabase}/**`, async (route) => {
    const request = route.request()
    if (request.url().includes('/rpc/update_my_dealer_profile')) {
      const body = request.postDataJSON() as Record<string, string>
      profileSaves.push(body)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: body.p_dealer_id,
          company_name: body.p_company_name,
          slug: 'sample-doors-test',
          primary_contact_name: body.p_primary_contact_name,
          email: body.p_email,
          phone: body.p_phone,
          website: body.p_website,
          address: body.p_address,
          city: body.p_city,
          state: body.p_state,
          zip: body.p_zip,
          primary_color: body.p_primary_color,
          secondary_color: body.p_secondary_color,
          logo_url: body.p_logo_url || null,
          logo_light_url: body.p_logo_light_url || null,
          is_active: true,
          created_at: '2026-01-01T00:00:00.000Z',
          requested_slug: null,
          slug_request_status: null,
          slug_requested_at: null,
        }),
      })
      return
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/?role=${role}&path=${encodeURIComponent(path)}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  return { page, context, profileSaves }
}

async function horizontalOverflow(page: playwright.Page) {
  return page.evaluate(() => {
    const main = document.querySelector('.portal-main')
    return Math.max(document.documentElement.scrollWidth, main?.scrollWidth ?? 0) - window.innerWidth
  })
}

test('dealer Marketing Tools keeps one Door Builder link section above the banners', async () => {
  const { page, context } = await open('/marketing', 'admin')
  await page.getByRole('heading', { name: 'Use this on your website' }).waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Visualizer Link' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Copy Link', exact: true }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Copy Door Builder Link' }).count(), 1)
  assert.equal(await page.getByText('https://www.hgidoorbuilder.com/sample-doors-test', { exact: true }).count(), 1)
  await page.getByRole('heading', { name: 'Banner Library' }).waitFor()
  assert.ok(await page.getByRole('button', { name: 'Download PNG' }).count() > 0)
  assert.ok(await page.getByRole('button', { name: 'Customize Banner' }).count() > 0)
  await page.getByRole('heading', { name: 'Embed Code' }).waitFor()
  await page.getByRole('button', { name: 'Copy Embed Code' }).waitFor()
  await context.close()
})

test('Company Profile shows Website Branding Studio, no separate colors card, and saves company details', async () => {
  const { page, context, profileSaves } = await open('/company', 'admin')
  await page.getByRole('heading', { name: 'Company Details' }).waitFor()
  await page.getByRole('heading', { name: 'Website Branding Studio', level: 2 }).waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Branding Studio', exact: true }).count(), 0)
  assert.equal(await page.getByRole('heading', { name: 'Colors and Typography' }).count(), 0)
  assert.equal(await page.getByRole('link', { name: 'Edit colors' }).count(), 0)
  assert.equal(await page.locator('#colors-and-typography').count(), 0)
  await page.getByLabel('Website', { exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Request New Visualizer URL' }).waitFor()

  await page.getByLabel('Phone').fill('555-0199')
  await page.getByRole('button', { name: 'Save Company Details' }).click()
  await page.getByText('Company profile saved successfully.').waitFor()
  assert.equal(profileSaves.length, 1)
  assert.equal(profileSaves[0]?.p_phone, '555-0199')
  assert.equal(profileSaves[0]?.p_primary_color, '#0F6E6E')

  await page.getByRole('link', { name: 'Customize Door Builder' }).click()
  await page.getByRole('heading', { name: 'Website Branding Studio', level: 1 }).waitFor()
  await context.close()
})

test('Dealer Members can review Company Profile but cannot edit it', async () => {
  const { page, context } = await open('/company', 'member')
  await page.getByText('Only Dealer Admins can change this.').first().waitFor()
  assert.equal(await page.getByLabel('Company Name *').isDisabled(), true)
  assert.equal(await page.getByRole('button', { name: 'Save Company Details' }).isDisabled(), true)
  assert.equal(await page.getByLabel('Requested slug').count(), 0)
  await page.getByRole('link', { name: 'Customize Door Builder' }).click()
  await page.getByRole('heading', { name: 'Website Branding Studio', level: 1 }).waitFor()
  assert.equal(await page.getByRole('heading', { name: 'Set up your branding in 5 steps' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Save Changes' }).first().isDisabled(), true)
  await context.close()
})

test('the first-time guide matches the studio controls and remembers Hide per user', async () => {
  const { page, context } = await open('/company/branding', 'admin')
  const guide = page.getByRole('region', { name: 'Set up your branding in 5 steps' })
  await guide.waitFor()
  const steps = guide.locator('ol > li strong')
  assert.deepEqual(await steps.allTextContents(), [
    'Upload your logo',
    'Choose where it appears',
    'Adjust your colors',
    'Review the preview',
    'Save your changes',
  ])
  // Every control the guide names exists in the studio.
  for (const name of ['Logos', 'Colors', 'Desktop', 'Mobile', 'Discard Changes', 'Save Changes']) {
    assert.ok(await page.getByRole('button', { name, exact: true }).count() > 0, name)
  }
  // Logo Display was merged into Logos; the guide no longer names a tab that does not exist.
  assert.equal(await page.getByRole('button', { name: 'Logo Display', exact: true }).count(), 0)
  assert.doesNotMatch(await guide.textContent() ?? '', /Logo Display/)
  await page.getByText('Replace Logo', { exact: true }).first().waitFor()
  assert.match(await guide.textContent() ?? '', /Upload Original or Replace Logo/)
  assert.doesNotMatch(await guide.textContent() ?? '', /automatically|instantly updates|live Door Builder/i)

  const showMe = guide.getByRole('button', { name: 'Show me', exact: true })
  assert.equal(await showMe.count(), 3)
  await showMe.nth(2).click()
  await page.getByLabel('Header color').waitFor()
  await showMe.nth(1).click()
  await page.getByRole('heading', { name: 'Where should your logo appear?', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Header logo settings', exact: true }).waitFor()

  await guide.getByRole('button', { name: 'Hide guide' }).click()
  await page.getByRole('button', { name: /Show the 5-step setup guide/ }).waitFor()
  assert.equal(await page.evaluate(() => window.localStorage.getItem('hgi:branding-studio-guide:v1:harness-dealer_admin')), 'collapsed')
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Show the 5-step setup guide/ }).waitFor()
  assert.equal(await page.getByRole('region', { name: 'Set up your branding in 5 steps' }).count(), 0)

  // Another user on the same browser still sees the guide.
  await page.evaluate(() => {
    window.localStorage.removeItem('hgi:branding-studio-guide:v1:harness-dealer_admin')
    window.localStorage.setItem('hgi:branding-studio-guide:v1:someone-else', 'collapsed')
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('region', { name: 'Set up your branding in 5 steps' }).waitFor()
  await context.close()
})

test('Marketing Tools, Company Profile and the studio have no horizontal scroll from phone to desktop', async () => {
  for (const width of [1440, 1024, 768, 390, 375]) {
    for (const [path, role] of [['/marketing', 'admin'], ['/company', 'admin'], ['/company', 'member'], ['/company/branding', 'admin']] as const) {
      const { page, context } = await open(path, role, width)
      await page.locator('.portal-main h1').first().waitFor()
      assert.ok(await horizontalOverflow(page) <= 0, `${path} ${role} @${width}`)
      await context.close()
    }
  }
})
