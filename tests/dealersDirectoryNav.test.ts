import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import test from 'node:test'
import playwright, { type Browser, type Page } from 'playwright-core'
import {
  dealerFilterFromParam,
  dealerHasSavedLogo,
  dealerLeadsHref,
  dealerVisualizerStatus,
} from '../src/utils/dealerDirectory.ts'
import { dealerHubTools } from '../src/components/dealerHubTools.ts'

// ---------- Pure rules: what the directory may say about a dealer ----------

const complete = { slug: 'harbor-pine', is_active: true, logo_url: 'https://cdn.example/logo.png', logo_light_url: null, logo_black_url: null }

test('an active dealer with a slug and a saved logo is a branded Door Builder', () => {
  const status = dealerVisualizerStatus(complete)
  assert.deepEqual(status, { state: 'ready', linkWorks: true, label: 'Branded Door Builder', note: null })
})

test('an active dealer with no saved logo is not called branded, and says why', () => {
  const status = dealerVisualizerStatus({ ...complete, logo_url: null })
  assert.equal(status.state, 'needs-logo')
  assert.equal(status.linkWorks, true, 'the public link works without a logo')
  assert.doesNotMatch(status.label, /Branded/)
  assert.equal(status.note, 'No logo saved yet.')
  assert.equal(dealerHasSavedLogo({ logo_url: '  ', logo_light_url: null, logo_black_url: null }), false)
  assert.equal(dealerHasSavedLogo({ logo_url: null, logo_light_url: 'https://cdn.example/w.png', logo_black_url: null }), true)
})

test('a disabled dealer never shows a working link, because the public Door Builder refuses it', () => {
  const status = dealerVisualizerStatus({ ...complete, is_active: false })
  assert.equal(status.state, 'disabled')
  assert.equal(status.linkWorks, false)
  assert.match(status.note ?? '', /off while this dealer is disabled/)
})

test('a dealer with no slug has no link at all', () => {
  for (const slug of ['', '   ', null, undefined]) {
    const status = dealerVisualizerStatus({ ...complete, slug })
    assert.equal(status.state, 'no-slug')
    assert.equal(status.linkWorks, false)
  }
})

test('the All Leads dealer filter only accepts a dealer id', () => {
  const id = '6f2c1a40-8b1e-4d3a-9c77-1a2b3c4d5e6f'
  assert.equal(dealerFilterFromParam(id), id)
  for (const bad of [null, undefined, '', 'all', 'hgi', '1; drop table dealers', '../admin', `${id}x`]) {
    assert.equal(dealerFilterFromParam(bad), 'all', String(bad))
  }
  assert.equal(dealerLeadsHref(id), `/admin/leads?dealer=${id}`)
})

test('the dealer tools list only offers screens that already exist, and respects access', () => {
  const id = 'abc'
  const all = dealerHubTools(id, { canManageDealerCredentials: true, canManageDealerUsers: true })
  assert.deepEqual(all.map((tool) => tool.title), [
    'Company profile', 'Branding Studio', 'Leads and submissions', 'Lead webhook',
    'Marketing Tools', 'CRM integrations', 'Visualizer URL', 'Users and permissions',
  ])
  assert.deepEqual(all.map((tool) => tool.to), [
    '/admin/dealers/abc/company', '/admin/dealers/abc/branding', '/admin/leads?dealer=abc', '/admin/dealers/abc/leads',
    '/admin/dealers/abc/marketing', '/admin/dealers/abc/crm', '/admin/dealers/abc/visualizer', '/admin/dealers/abc/access',
  ])
  const limited = dealerHubTools(id, { canManageDealerCredentials: false, canManageDealerUsers: false })
  assert.deepEqual(limited.map((tool) => tool.title), ['Company profile', 'Branding Studio', 'Leads and submissions', 'Lead webhook', 'Visualizer URL'])
  const billingOnly = dealerHubTools(id, { canManageDealerCredentials: false, canManageDealerUsers: true })
  assert.ok(billingOnly.some((tool) => tool.title === 'Users and permissions'))
  assert.ok(!billingOnly.some((tool) => tool.title === 'Marketing Tools' || tool.title === 'CRM integrations'))
})

// ---------- Source: scope and safety ----------

const directory = readFileSync('src/pages/AdminDealersPage.tsx', 'utf8')
const detail = readFileSync('src/pages/DealerDetailPage.tsx', 'utf8')
const linkBar = readFileSync('src/components/DealerVisualizerLink.tsx', 'utf8')
const hub = readFileSync('src/components/DealerManagementHub.tsx', 'utf8') + readFileSync('src/components/dealerHubTools.ts', 'utf8')
const css = readFileSync('src/styles/dealersDirectory.css', 'utf8')

test('the Dealers page has her exact description and no eyebrow', () => {
  assert.match(directory, /Manage dealerships with their own branded Door Builder and Visualizer\. Select a dealer to view its setup, branding, leads, and integrations\./)
  assert.match(directory, /<h1>Dealers<\/h1>/)
  assert.doesNotMatch(directory, /eyebrow/)
  assert.doesNotMatch(directory, /View every dealership/)
})

test('each dealer entry is one real link: no clickable table row, no nested links or buttons', () => {
  assert.doesNotMatch(directory, /role="link"/)
  assert.doesNotMatch(directory, /onKeyDown|useNavigate/)
  assert.equal((directory.match(/<Link\b/g) ?? []).length, 2, 'Add Dealer plus one link per dealer entry')
  assert.doesNotMatch(directory, /<a\b|mailto:|tel:/)
  const entry = directory.slice(directory.indexOf('<li className={`dealer-entry'), directory.indexOf('</li>'))
  assert.equal((entry.match(/<Link\b/g) ?? []).length, 1)
  assert.doesNotMatch(entry, /<button/)
  assert.match(directory, /to=\{`\/admin\/dealers\/\$\{dealer\.id\}`\}/, 'opens the existing dealer detail route')
})

test('the directory keeps Export Dealers, the Status filter and the CSV columns', () => {
  assert.match(directory, /Export Dealers/)
  assert.match(directory, /id="dealer-status-filter"/)
  assert.match(directory, /'Disabled'/)
  for (const header of ['Company Name', 'Slug', 'Primary Contact', 'Email', 'Phone', 'Website', 'Status', 'Requested Slug', 'Slug Request Status']) {
    assert.ok(directory.includes(`header: '${header}'`), header)
  }
})

test('the new styles use neutral cards: no accent borders, no uppercase labels', () => {
  assert.doesNotMatch(css, /text-transform:\s*uppercase/)
  assert.doesNotMatch(css, /border-(top|left|right|bottom):\s*[3-9]px/)
  assert.doesNotMatch(css, /linear-gradient/)
  assert.match(css, /cursor:\s*pointer/)
  assert.match(css, /:has\(\.dealer-entry__link:focus-visible\)/)
  assert.doesNotMatch(detail, /dd-open-section/)
})

test('the new screens only read: no database client, no writes, no new routes', () => {
  for (const [name, source] of [['directory', directory], ['link bar', linkBar], ['hub', hub], ['rules', readFileSync('src/utils/dealerDirectory.ts', 'utf8')]]) {
    assert.doesNotMatch(source, /supabase|\.from\(|\.rpc\(|\.insert\(|\.update\(|\.delete\(|fetch\(/, name)
  }
  assert.doesNotMatch(readFileSync('src/components/AdminLayout.tsx', 'utf8'), /DealerManagementHub|DealerVisualizerLink/)
  const migrations = readdirSync('supabase/migrations').filter((name) => /^2026120[2-9]|^202612[1-3]/.test(name))
  assert.deepEqual(migrations.filter((name) => /dealer.*director|dealers_directory/i.test(name)), [])
})

test('the dealer-facing portal never imports the HGI Admin directory or hub', () => {
  const portalFiles = ['DashboardPage', 'LeadsPage', 'MarketingToolsPage', 'DealerCompanyProfilePage', 'DealerSettingsPage', 'BrandingStudioPage']
  for (const name of portalFiles) {
    assert.doesNotMatch(readFileSync(`src/pages/${name}.tsx`, 'utf8'), /AdminDealersPage|DealerManagementHub|DealerVisualizerLink|dealerDirectory/, name)
  }
  assert.match(readFileSync('src/components/AdminLayout.tsx', 'utf8'), /<AdminDealersPage/)
})

test('the Open Live Website link is a new-tab link and Copy Link is a separate button', () => {
  assert.match(linkBar, /target="_blank" rel="noopener noreferrer"/)
  assert.match(linkBar, />Copy Link</)
  assert.match(linkBar, />\s*Open Live Website/)
  assert.match(detail, /<DealerVisualizerLink key=\{dealer\.id\} dealer=\{dealer\} \/>/)
  assert.match(detail, /<DealerManagementHub/)
})

// ---------- Browser: the synthetic harness (no real data, nothing leaves the box) ----------

const port = 5281
const origin = `http://127.0.0.1:${port}`
const ids = {
  harbor: '6f2c1a40-8b1e-4d3a-9c77-1a2b3c4d5e6f',
  lakeview: '7a3d2b51-9c2f-4e4b-8d88-2b3c4d5e6f70',
  summit: '8b4e3c62-0d3a-4f5c-9e99-3c4d5e6f7081',
  cedar: '9c5f4d73-1e4b-4a6d-8faa-4d5e6f708192',
}
const names = {
  [ids.harbor]: 'Harbor & Pine Windows',
  [ids.lakeview]: 'Lakeview Entry Doors',
  [ids.summit]: 'Summit Glass & Door',
  [ids.cedar]: 'Cedar Ridge Windows',
}
const slugs = { [ids.harbor]: 'harbor-pine', [ids.lakeview]: 'lakeview-entry', [ids.summit]: 'summit-glass', [ids.cedar]: 'cedar-ridge' }
let server: ChildProcess | undefined
let browser: Browser | undefined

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
  await startServer()
  browser = await playwright.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
})

test.after(async () => {
  await browser?.close()
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

async function openHarness(query: string, width = 1280) {
  const context = await browser!.newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] })
  await context.route('https://example.supabase.co/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${origin}/?${query}#dealer-detail-preview`, { waitUntil: 'networkidle' })
  return { page, context, errors }
}

function entry(page: Page, id: string) {
  return page.locator('.dealer-entry', { has: page.getByRole('link', { name: names[id] }) })
}

test('the directory shows the description, no eyebrow, and a clear link and chevron on every dealer', async () => {
  const { page, context, errors } = await openHarness('path=dealers')
  await page.getByRole('heading', { name: 'Dealers', level: 1 }).waitFor()
  assert.equal(await page.getByText('Manage dealerships with their own branded Door Builder and Visualizer. Select a dealer to view its setup, branding, leads, and integrations.').count(), 1)
  assert.equal(await page.locator('.eyebrow').count(), 0)
  assert.equal(await page.locator('.dealer-entry').count(), 4)
  for (const id of Object.values(ids)) {
    const row = entry(page, id)
    assert.equal(await row.getByRole('link').count(), 1, `${names[id]} has one link`)
    assert.equal(await row.locator('button, a[href^="mailto:"], a[href^="tel:"]').count(), 0, 'no nested controls')
    assert.equal(await row.locator('.dealer-entry__action svg').count(), 1, 'chevron')
    assert.equal(await row.evaluate((el) => getComputedStyle(el).cursor), 'pointer')
    // Clear link: the dealer name is at least semibold (the redesign uses 600, the Close-style weight).
    assert.ok(Number(await row.getByRole('link').evaluate((el) => getComputedStyle(el).fontWeight)) >= 600)
  }
  assert.deepEqual(errors, [])
  await context.close()
})

test('the relationship line is only as strong as the saved setup', async () => {
  const { page, context } = await openHarness('path=dealers')
  await page.getByRole('heading', { name: 'Dealers', level: 1 }).waitFor()
  const harbor = entry(page, ids.harbor)
  assert.match(await harbor.innerText(), /Branded Door Builder\s*·?\s*www\.hgidoorbuilder\.com\/harbor-pine/)
  const summit = await entry(page, ids.summit).innerText()
  assert.match(summit, /Door Builder link/)
  assert.doesNotMatch(summit, /Branded Door Builder/)
  assert.match(summit, /No logo saved yet\./)
  const cedar = await entry(page, ids.cedar).innerText()
  assert.match(cedar, /Link is off while this dealer is disabled\./)
  assert.match(cedar, /Disabled/)
  assert.match(await entry(page, ids.lakeview).innerText(), /URL Request Pending/)
  await context.close()
})

test('clicking anywhere on a dealer entry opens that dealer, for every dealer', async () => {
  for (const id of Object.values(ids)) {
    const { page, context } = await openHarness('path=dealers')
    await page.getByRole('heading', { name: 'Dealers', level: 1 }).waitFor()
    // Click the far right of the row, away from the name, to prove the whole entry is the target.
    const box = (await entry(page, id).boundingBox())!
    await page.mouse.click(box.x + box.width - 40, box.y + box.height / 2)
    await page.getByRole('heading', { name: names[id], level: 1 }).waitFor()
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByText(names[id]).waitFor()
    if (id === ids.cedar) {
      assert.equal(await page.getByRole('button', { name: 'Open Live Website' }).isDisabled(), true)
    } else {
      assert.equal(await page.getByRole('link', { name: /Open Live Website/ }).getAttribute('href'), `https://www.hgidoorbuilder.com/${slugs[id]}`)
    }
    await context.close()
  }
})

test('keyboard: Tab reaches each dealer, a focus ring shows, and Enter opens it', async () => {
  const { page, context } = await openHarness('path=dealers')
  await page.getByRole('heading', { name: 'Dealers', level: 1 }).waitFor()
  const link = page.getByRole('link', { name: names[ids.lakeview] })
  for (let i = 0; i < 12 && !(await link.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
  assert.equal(await link.evaluate((el) => el === document.activeElement), true, 'Tab reaches the dealer link')
  const ring = await entry(page, ids.lakeview).evaluate((el) => getComputedStyle(el).outlineStyle)
  assert.equal(ring, 'solid', 'the whole entry shows the focus ring')
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: names[ids.lakeview], level: 1 }).waitFor()
  await context.close()
})

test('hover changes the entry background', async () => {
  const { page, context } = await openHarness('path=dealers')
  const row = entry(page, ids.harbor)
  const before = await row.evaluate((el) => getComputedStyle(el).backgroundColor)
  await row.hover()
  const after = await row.evaluate((el) => getComputedStyle(el).backgroundColor)
  assert.notEqual(before, after)
  await context.close()
})

test('the Status filter, the count and Export Dealers still work', async () => {
  const { page, context } = await openHarness('path=dealers')
  await page.getByRole('heading', { name: 'Dealers', level: 1 }).waitFor()
  assert.equal(await page.getByRole('status').filter({ hasText: '4 dealers' }).count(), 1)
  await page.getByLabel('Status').selectOption('disabled')
  assert.equal(await page.locator('.dealer-entry').count(), 1)
  assert.equal(await page.getByRole('status').filter({ hasText: '1 of 4 dealers' }).count(), 1)
  await page.getByLabel('Status').selectOption('active')
  assert.equal(await page.locator('.dealer-entry').count(), 3)
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export Dealers' }).click()])
  assert.match(download.suggestedFilename(), /^home-guard-dealers-.*\.csv$/)
  await page.getByRole('link', { name: 'Add Dealer' }).waitFor()
  await context.close()
})

test('the dealer page keeps the Door Builder link easy to open and copy, apart from the Portal records', async () => {
  const { page, context } = await openHarness('')
  await page.getByRole('heading', { name: names[ids.harbor], level: 1 }).waitFor()
  const bar = page.getByRole('region', { name: 'Public Door Builder' })
  await bar.waitFor()
  const openLink = bar.getByRole('link', { name: /Open Live Website/ })
  assert.equal(await openLink.getAttribute('target'), '_blank')
  assert.match((await openLink.getAttribute('rel')) ?? '', /noopener/)
  await bar.getByRole('button', { name: 'Copy Link' }).click()
  await bar.getByText('Link copied.').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://www.hgidoorbuilder.com/harbor-pine')
  assert.equal(await page.locator('.eyebrow:visible').count(), 0, 'no eyebrow on the dealer page')
  // The Portal records live in the tools list and tabs, not in the public link bar.
  assert.equal(await bar.getByRole('link').count(), 1)
  await context.close()
})

test('the dealer page does not call an unfinished or disabled dealer working', async () => {
  const summit = await openHarness(`dealer=${ids.summit}`)
  const noLogo = summit.page.getByRole('region', { name: 'Public Door Builder' })
  await noLogo.waitFor()
  assert.match(await noLogo.innerText(), /No logo saved yet\./)
  assert.equal(await noLogo.getByRole('link', { name: /Open Live Website/ }).count(), 1, 'the link still works without a logo')
  await summit.context.close()
  const cedar = await openHarness(`dealer=${ids.cedar}`)
  const off = cedar.page.getByRole('region', { name: 'Public Door Builder' })
  await off.waitFor()
  assert.match(await off.innerText(), /Not available to customers right now\./)
  assert.match(await off.innerText(), /Link is off while this dealer is disabled\./)
  assert.equal(await off.getByRole('link', { name: /Open Live Website/ }).count(), 0)
  assert.equal(await off.getByRole('button', { name: 'Open Live Website' }).isDisabled(), true)
  await cedar.context.close()
})

test('every tool on the dealer overview opens the matching existing screen', async () => {
  const { page, context } = await openHarness('')
  await page.getByRole('heading', { name: 'Manage this dealer' }).waitFor()
  const tools = page.locator('.dd-hub__item')
  assert.equal(await tools.count(), 8)
  const expected: Array<[string, string, RegExp]> = [
    ['Company profile', `/admin/dealers/${ids.harbor}/company`, /Company Details/],
    ['Branding Studio', `/admin/dealers/${ids.harbor}/branding`, /./],
    ['Leads and submissions', `/admin/leads?dealer=${ids.harbor}`, /All Leads/],
    ['Lead webhook', `/admin/dealers/${ids.harbor}/leads`, /Leads & Webhook/],
    ['Marketing Tools', `/admin/dealers/${ids.harbor}/marketing`, /Marketing Tools/],
    ['CRM integrations', `/admin/dealers/${ids.harbor}/crm`, /CRM Integrations|Lead delivery|CRM/],
    ['Visualizer URL', `/admin/dealers/${ids.harbor}/visualizer`, /Visualizer URL Request/],
    ['Users and permissions', `/admin/dealers/${ids.harbor}/access`, /Dealer Users/],
  ]
  for (const [title, href] of expected) {
    assert.equal(await page.getByRole('link', { name: title, exact: true }).first().getAttribute('href'), href, title)
  }
  // Click through the ones that render without a live database.
  for (const [title, , heading] of expected.filter(([title]) => ['Company profile', 'Lead webhook', 'Visualizer URL', 'Users and permissions'].includes(title))) {
    const host = await openHarness('')
    await host.page.getByRole('link', { name: title, exact: true }).first().click()
    await host.page.getByRole('navigation', { name: 'Breadcrumb' }).getByText(title === 'Company profile' ? 'Company' : title === 'Lead webhook' ? 'Leads & Webhook' : title === 'Visualizer URL' ? 'Visualizer' : 'Access', { exact: true }).waitFor()
    assert.match(await host.page.locator('main').innerText(), heading, title)
    await host.context.close()
  }
  await context.close()
})

test('Leads and submissions opens All Leads already filtered to this dealer', async () => {
  const { page, context } = await openHarness('')
  await page.getByRole('link', { name: 'Leads and submissions', exact: true }).click()
  await page.getByRole('heading', { name: 'All Leads' }).waitFor()
  assert.equal(await page.getByLabel('Dealer', { exact: true }).inputValue(), ids.harbor)
  const text = await page.locator('main').innerText()
  assert.match(text, /Pat Harbor/)
  assert.match(text, /Dana Pine/)
  assert.doesNotMatch(text, /Lee Lakeview/, 'another dealer’s lead is not shown')
  await context.close()
})

test('All Leads with no filter, a junk filter, or an unknown dealer id still shows every dealer', async () => {
  for (const filter of ['', 'not-a-dealer', '1%3Bdrop%20table', '00000000-0000-4000-8000-0000000000aa']) {
    const { page, context } = await openHarness(`path=leads${filter ? `&filter=${filter}` : ''}`)
    await page.getByRole('heading', { name: 'All Leads' }).waitFor()
    assert.equal(await page.getByLabel('Dealer', { exact: true }).inputValue(), 'all', filter)
    const text = await page.locator('main').innerText()
    assert.match(text, /Lee Lakeview/, filter)
    assert.match(text, /Pat Harbor/, filter)
    await context.close()
  }
})

test('without access-manager rights the tools list leaves out Marketing, CRM and Users and says why', async () => {
  const { page, context } = await openHarness('access=limited')
  await page.getByRole('heading', { name: 'Manage this dealer' }).waitFor()
  const titles = await page.locator('.dd-hub__link').allInnerTexts()
  assert.deepEqual(titles, ['Company profile', 'Branding Studio', 'Leads and submissions', 'Lead webhook', 'Visualizer URL'])
  assert.match(await page.locator('.dd-hub__locked').innerText(), /Marketing Tools and CRM Integrations need an access manager/)
  assert.equal(await page.getByRole('navigation', { name: 'Dealer management sections' }).getByText('CRM').count(), 0)
  await context.close()
})

for (const width of [1440, 1024, 768, 390, 375]) {
  test(`layout at ${width}px: no sideways scroll, nothing overlaps, targets are tappable`, async () => {
    for (const query of ['path=dealers', '', 'section=visualizer']) {
      const { page, context } = await openHarness(query, width)
      await page.locator('h1').first().waitFor()
      const result = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth
        const overflow = document.documentElement.scrollWidth - vw
        const wide = [...document.querySelectorAll('.portal-main *')].filter((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.right > vw + 1 && !el.closest('.dealer-detail-nav') && !el.closest('[hidden]') && !el.classList.contains('sr-only')
        }).map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`).slice(0, 5)
        const overlaps: string[] = []
        for (const row of document.querySelectorAll('.dealer-entry')) {
          const cells = [...row.children].filter((c) => c.getBoundingClientRect().width > 0 && !c.classList.contains('dealer-entry__action-text'))
          for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
            const a = cells[i].getBoundingClientRect(), b = cells[j].getBoundingClientRect()
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push(`${cells[i].className}|${cells[j].className}`)
          }
        }
        // Touch widths need 44px targets. On desktop the Portal's standard 36px buttons are fine.
        const minimum = vw <= 820 ? 44 : 36
        const small = [...document.querySelectorAll('.dealer-entry, .dd-hub__item, .dd-door-link__actions .button')].filter((el) => el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().height < minimum).map((el) => el.className)
        return { overflow, wide, overlaps, small }
      })
      assert.equal(result.overflow, 0, `${query} scrolls sideways`)
      assert.deepEqual(result.wide, [], `${query} has content past the edge`)
      assert.deepEqual(result.overlaps, [], `${query} overlapping cells`)
      assert.deepEqual(result.small, [], `${query} has targets that are too small`)
      await context.close()
    }
  })
}
