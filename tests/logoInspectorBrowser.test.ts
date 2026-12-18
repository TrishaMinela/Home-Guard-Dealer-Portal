import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import playwright from 'playwright-core'
import { generateWhiteLogo } from '../api/_lib/dealerLightLogo.ts'

const port = 5277
const supabase = 'https://example.supabase.co'
let server: ChildProcess | undefined
let browser: playwright.Browser | undefined

test.before(async () => {
  server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    env: { ...process.env, VITE_SUPABASE_URL: supabase, VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  const deadline = Date.now() + 30000
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break } catch { /* starting */ }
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

async function open(fixture: string, width = 1440) {
  const context = await browser!.newContext({ viewport: { width, height: width >= 1024 ? 900 : 844 } })
  await context.addInitScript(() => {
    const now = Math.floor(Date.now() / 1000)
    localStorage.setItem('sb-example-auth-token', JSON.stringify({ access_token: 'synthetic-access-token', refresh_token: 'synthetic-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: { id: '22222222-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'admin@sampledoors.example', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }))
    window.localStorage.setItem('hgi:branding-studio-guide:v1:harness-dealer_admin', 'collapsed')
  })
  const writes: Array<{ url: string; body: unknown }> = []
  await context.route(`${supabase}/**`, async (route) => {
    if (route.request().method() !== 'GET' && route.request().method() !== 'HEAD') writes.push({ url: route.request().url(), body: route.request().postDataJSON() })
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  const generated = await generateWhiteLogo(readFileSync('/tmp/logo-inspect/euro-source.png'), 'white')
  await context.route(`http://127.0.0.1:${port}/api/dealer-light-logo`, async (route) => {
    const body = route.request().postDataJSON() as { preview?: boolean; tone?: string }
    if (body.preview) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          preview: true,
          bytesBase64: generated.bytes.toString('base64'),
          contentType: 'image/png',
          format: 'png',
          width: generated.width,
          height: generated.height,
          generatedLogoUsable: true,
        }),
      })
    }
    writes.push({ url: '/api/dealer-light-logo', body })
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ generatedLogoUrl: 'https://example.supabase.co/storage/v1/object/public/dealer-logos/x/logo-generated-light.png?v=2', generatedLogoUsable: true }),
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  await page.goto(`http://127.0.0.1:${port}/?role=admin&fixture=${fixture}&path=${encodeURIComponent('/company/branding')}#dealer-portal-harness`, { waitUntil: 'networkidle' })
  if (width < 1024) await page.getByRole('button', { name: 'Edit Settings' }).click()
  await page.locator('#logo-original').waitFor()
  return { page, context, writes }
}

test('inspector panel is compact, has no footer logo settings, and keeps generate actions separate from selection', async () => {
  const { page, context } = await open('euro-tech')
  assert.deepEqual(await page.locator('.studio-place-tabs button').allInnerTexts(), ['Homepage', 'Inner pages'])
  assert.equal(await page.getByRole('heading', { name: 'Logo files' }).count(), 0)
  assert.equal(await page.locator('#studio-footer-title, [data-placement="footer"]').count(), 0)
  const before = await page.locator('fieldset.studio-variants input:checked').inputValue()
  await page.getByRole('button', { name: 'Regenerate White' }).click()
  await page.getByRole('heading', { name: 'Replace White logo?' }).waitFor()
  assert.equal(await page.locator('fieldset.studio-variants input:checked').inputValue(), before, 'opening generate does not change the selected variant')
  await page.getByRole('button', { name: 'Cancel' }).click()
  assert.equal(await page.getByRole('heading', { name: 'Replace White logo?' }).count(), 0)
  await context.close()
})

test('confirming a generated variant stores it without changing the original or the current selection', async () => {
  const { page, context, writes } = await open('euro-tech')
  const selected = await page.locator('fieldset.studio-variants input:checked').inputValue()
  await page.getByRole('button', { name: 'Regenerate White' }).click()
  await page.getByRole('button', { name: 'Replace', exact: true }).click()
  await page.getByText(/White logo generated/).waitFor()
  assert.equal(await page.locator('fieldset.studio-variants input:checked').inputValue(), selected)
  assert.equal(writes.some((write) => JSON.stringify(write.body ?? {}).includes('logo_url')), false)
  await context.close()
})

test('TAG Exteriors inspector fits desktop and phone and still shows the HGI footer mark', async () => {
  for (const width of [1440, 390]) {
    const { page, context } = await open('tag-exteriors', width)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `${width} overflow ${overflow}`)
    if (width < 1024) await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.locator('.branding-studio__toggles').getByRole('button', { name: 'Footer', exact: true }).click()
    await page.locator('.hgi-attribution').waitFor()
    assert.equal(await page.locator('.dealer-footer-logo').count(), 0)
    assert.match(await page.locator('.hgi-attribution').innerText(), /provided by/i)
    await context.close()
  }
})
