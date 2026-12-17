import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import test from 'node:test'
import playwright from 'playwright-core'

const port = 6442
const origin = `http://127.0.0.1:${port}`
const shots = '/opt/cursor/artifacts/media-library'
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

test.before(async () => {
  mkdirSync(shots, { recursive: true })
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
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
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { server.kill('SIGTERM') }
  }
})

async function openHarness(width: number, height = 900) {
  const page = await browser!.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
  const storageCalls: string[] = []
  page.on('request', (request) => {
    if (/storage\/v1\/object/.test(request.url()) && request.method() !== 'GET') storageCalls.push(request.method())
  })
  await page.goto(`${origin}/#media-library-harness`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'Media Library', level: 1 }).waitFor()
  return { page, storageCalls }
}

test('media library grid, list, preview, and mobile layout use the synthetic catalog', async () => {
  const { page } = await openHarness(1280, 900)
  await page.getByRole('button', { name: /Northwind Logo/ }).click()
  await page.getByRole('heading', { name: 'File details' }).waitFor()
  assert.match(await page.locator('.media-preview').innerText(), /This image is in use by Logo 1/)
  assert.equal(await page.getByRole('button', { name: 'Delete' }).isDisabled(), true)
  await page.locator('.media-library').screenshot({ path: `${shots}/01-desktop-grid-preview.png` })
  await page.getByRole('button', { name: 'List' }).click()
  await page.locator('.media-list').waitFor()
  await page.locator('.media-library').screenshot({ path: `${shots}/02-desktop-list.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Grid' }).click()
  await page.locator('.media-library').screenshot({ path: `${shots}/03-mobile-grid-preview.png` })
  await page.close()
})

test('Upload New and Choose from Media Library select an existing file without uploading', async () => {
  const { page, storageCalls } = await openHarness(1280, 1000)
  await page.locator('#studio-library-shot').getByRole('button', { name: 'Choose from Media Library' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Choose from Media Library' })
  await dialog.waitFor()
  await dialog.getByRole('button', { name: /Spring promo/ }).click()
  await dialog.screenshot({ path: `${shots}/04-picker-modal.png` })
  await dialog.getByRole('button', { name: 'Use this image' }).click()
  await page.getByText('Selected Spring promo without uploading').waitFor()
  assert.equal(storageCalls.length, 0, 'choosing a library image does not upload')

  await page.locator('#banner-library-shot').getByRole('button', { name: 'Choose from Media Library' }).click()
  const bannerDialog = page.getByRole('dialog', { name: 'Choose from Media Library' })
  await bannerDialog.waitFor()
  await bannerDialog.getByRole('button', { name: /Northwind Logo/ }).click()
  await bannerDialog.screenshot({ path: `${shots}/05-banner-picker.png` })
  await bannerDialog.getByRole('button', { name: 'Use this image' }).click()
  await page.getByText(/Banner 2 uses https:\/\/example\.supabase\.co/).waitFor()
  assert.equal(storageCalls.length, 0)
  await page.locator('#banner-library-shot').screenshot({ path: `${shots}/06-banner-upload-and-library.png` })
  await page.locator('#studio-library-shot').screenshot({ path: `${shots}/07-studio-upload-and-library.png` })
  await page.close()
})

test('multi-file upload checks the files in the preview and does not store them', async () => {
  const { page, storageCalls } = await openHarness(1100, 800)
  await page.locator('.media-library__upload input[type=file]').setInputFiles([
    new URL('./fixtures/main-hgi-test-logo.png', import.meta.url).pathname,
    new URL('./fixtures/main-hgi-test-logo.png', import.meta.url).pathname,
  ])
  await page.getByText('2 files accepted in this preview. Nothing was stored.').waitFor()
  assert.equal(storageCalls.length, 0)
  await page.close()
})

test('Super Admin sidebar lists Media Library between Branding Studio and User Management', async () => {
  const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } })
  await context.route('https://example.supabase.co/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '[]',
  }))
  const page = await context.newPage()
  await page.goto(`${origin}/?role=super&path=${encodeURIComponent('/admin/media')}#admin-shell-harness`, { waitUntil: 'networkidle' })
  const nav = page.getByRole('navigation', { name: 'Home Guard Admin navigation' })
  await nav.waitFor()
  const labels = await nav.locator('.admin-nav__section').last().locator('.admin-nav__link span').allTextContents()
  assert.deepEqual(labels, ['Marketing Banners', 'Branding Studio', 'Media Library', 'User Management', 'Settings'])
  const item = nav.getByRole('link', { name: 'Media Library', exact: true })
  assert.match(await item.getAttribute('class') ?? '', /is-active/)
  await page.screenshot({ path: `${shots}/08-sidebar-media-library.png` })
  await item.click()
  await page.getByRole('heading', { name: 'Media Library', level: 1 }).waitFor()
  const billing = await context.newPage()
  await billing.goto(`${origin}/?role=billing&path=/admin/media#admin-shell-harness`, { waitUntil: 'networkidle' })
  assert.equal(await billing.getByRole('link', { name: 'Media Library', exact: true }).count(), 0)
  await context.close()
})

test('delete asks before removing an image, lists every placement, and leaves the empty state', async () => {
  const shots = '/opt/cursor/artifacts/media-library-delete'
  mkdirSync(shots, { recursive: true })
  const { page } = await openHarness(1280, 1100)
  await page.getByRole('button', { name: /Spring promo/ }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  const unused = page.getByRole('alertdialog')
  await unused.waitFor()
  assert.match(await unused.innerText(), /unused library file/)
  assert.match(await unused.innerText(), /cannot be undone/i)
  await unused.getByRole('button', { name: 'Cancel' }).waitFor()
  await unused.getByRole('button', { name: 'Delete Image' }).waitFor()
  await unused.screenshot({ path: `${shots}/01-confirm-unused.png` })
  await unused.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: /Spring promo/ }).waitFor()

  await page.getByRole('button', { name: /Showroom mark/ }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  const used = page.getByRole('alertdialog')
  await used.waitFor()
  const text = await used.innerText()
  assert.match(text, /currently used in 3 places/)
  assert.match(text, /Logo 1 \(header and hero\) · Northwind Doors/)
  assert.match(text, /Logo 2 \(header and hero\) · Northwind Doors/)
  assert.match(text, /Banner 4 · See Your Vision Come to Life · Home Guard Industries/)
  assert.match(text, /cannot be undone/i)
  await used.screenshot({ path: `${shots}/02-confirm-used.png` })
  await used.getByRole('button', { name: 'Delete Image' }).click()
  await page.getByText(/Deleted Showroom mark/).waitFor()
  assert.equal(await page.getByRole('button', { name: /Showroom mark/ }).count(), 0)
  await page.locator('.page-content').first().screenshot({ path: `${shots}/03-success.png` })
  const affected = page.locator('#affected-logo-field')
  await affected.getByText('No logo file is saved. The header shows the dealership name.').waitFor()
  await affected.getByText('Original banner artwork').waitFor()
  assert.equal(await affected.locator('#affected-header img').count(), 0)
  assert.match(await affected.locator('#affected-banner img').getAttribute('src') ?? '', /banner-04-landscape/)
  await affected.screenshot({ path: `${shots}/04-empty-default.png` })
  await page.close()
})
