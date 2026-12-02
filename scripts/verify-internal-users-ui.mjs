// Browser check for Internal User Management. Synthetic people only; nothing real is read or sent.
// usage: node --experimental-strip-types scripts/verify-internal-users-ui.mjs <port> <shotsDir>
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { evaluateInternalAccessChange, summarizeInternalUsers, INTERNAL_ROLE_LABELS } from '../src/features/internal-users/internalRoles.ts'

const repo = new URL('..', import.meta.url).pathname
const [port = '5199', shots = `${repo}/shots`] = process.argv.slice(2)
mkdirSync(shots, { recursive: true })
const require = createRequire(`${repo}/package.json`)
const { chromium } = require('playwright-core')
const origin = `http://127.0.0.1:${port}`
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? `  -> ${detail}` : ''}`) }

const server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', port, '--strictPort'], {
  cwd: repo, env: { ...process.env, VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' }, stdio: 'ignore', detached: true,
})
for (let i = 0; i < 150; i++) { try { if ((await fetch(origin)).ok) break } catch { /* wait */ } await new Promise((r) => setTimeout(r, 200)) }

// ---- Fake server: same rulebook as the real one, in memory ------------------------------------
const SELF = 'self@example.test'
function seedUsers() {
  const u = (email, name, role, status, extra = {}) => ({ email, name, role, status, invitedAt: status === 'pending' ? '2026-11-28T15:00:00Z' : null, createdAt: '2026-10-05T15:00:00Z', lastActiveAt: status === 'pending' ? null : '2026-12-01T14:20:00Z', isSelf: email === SELF, ...extra })
  return [
    u(SELF, 'Taylor Preview', 'super_admin', 'active', { createdAt: '2026-08-12T15:00:00Z' }),
    u('morgan.lee@example.test', 'Morgan Lee', 'super_admin', 'active', { createdAt: '2026-09-02T15:00:00Z' }),
    u('riley.chen@example.test', 'Riley Chen', 'billing_admin', 'active', { createdAt: '2026-10-20T15:00:00Z' }),
    u('sam.rep@example.test', '', 'hgi_representative', 'active', { createdAt: '2026-11-11T15:00:00Z', lastActiveAt: '2026-11-30T09:05:00Z' }),
    u('jordan.new@example.test', '', 'hgi_representative', 'pending', { createdAt: '2026-11-28T15:00:00Z' }),
    u('blake.off@example.test', 'Blake Stone', 'billing_admin', 'disabled', { createdAt: '2026-07-01T15:00:00Z', lastActiveAt: '2026-10-02T12:00:00Z' }),
  ]
}
function makeBackend(options = {}) {
  const state = { users: seedUsers(), emails: [], canChange: options.canChange !== false, usableOthers: options.usableOthers ?? null, fail: options.fail ?? null, dealers: new Set(['dealer@example.test']), requests: [] }
  const payload = (extra = {}) => ({ users: state.users, summary: summarizeInternalUsers(state.users), capabilities: { canChange: state.canChange, defaultRole: 'hgi_representative' }, ...extra })
  const error = (status, code, message) => ({ status, body: { error: message, code } })
  function handle(method, body) {
    state.requests.push({ method, action: body?.action })
    if (state.fail === 'load' && method === 'GET') return error(500, 'server_failure', 'Unable to complete the internal user operation.')
    if (method === 'GET') return { status: 200, body: payload() }
    if (!state.canChange) return error(503, 'backend_not_enabled', 'Internal user management is built but not switched on in the database yet. A Super Admin has to approve one database update first.')
    const email = String(body.email ?? '').toLowerCase()
    const target = state.users.find((user) => user.email === email)
    if (body.action === 'invite') {
      const result = evaluateInternalAccessChange({ operation: 'assign', actorId: SELF, targetId: email, currentRole: target?.role ?? null, currentStatus: target?.status ?? null, newRole: body.role, hasDealerOrBillingClientRole: state.dealers.has(email), otherUsableSuperAdmins: 0 })
      if (!result.ok) return error(409, result.code, result.message)
      state.emails.push(email)
      state.users.push({ email, name: null, role: body.role, status: 'pending', invitedAt: '2026-12-02T17:30:00Z', createdAt: '2026-12-02T17:30:00Z', lastActiveAt: null, isSelf: false })
      return { status: 200, body: payload({ notice: `Invitation sent to ${email}. They will be a ${INTERNAL_ROLE_LABELS[body.role]} once they finish setting up their account.` }) }
    }
    if (!target) return error(409, 'no_internal_access', 'This person does not have internal Home Guard access.')
    const others = state.usableOthers ?? state.users.filter((user) => user.role === 'super_admin' && user.email !== email && user.status === 'active').length
    const result = evaluateInternalAccessChange({ operation: body.action, actorId: SELF, targetId: target.isSelf ? SELF : email, currentRole: target.role, currentStatus: target.status, newRole: body.role, otherUsableSuperAdmins: others })
    if (!result.ok) return error(409, result.code, result.message)
    if (body.action === 'change_role') { target.role = body.role; return { status: 200, body: payload({ notice: `${email} is now a ${INTERNAL_ROLE_LABELS[body.role]}.` }) } }
    if (body.action === 'disable') { target.status = 'disabled'; return { status: 200, body: payload({ notice: `${email} is disabled and can no longer sign in. Their role was kept.` }) } }
    if (body.action === 'reactivate') { target.status = 'active'; return { status: 200, body: payload({ notice: `${email} is active again with their previous role.` }) } }
    if (body.action === 'resend') { state.emails.push(email); return { status: 200, body: payload({ notice: `A new invitation was sent to ${email}.` }) } }
    state.users = state.users.filter((user) => user.email !== email)
    return { status: 200, body: payload({ notice: body.action === 'cancel_invite' ? `The invitation for ${email} was canceled.` : `Internal access was removed from ${email}. Their sign-in account was kept.` }) }
  }
  return { state, handle }
}

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const fakeToken = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'self-id', aud: 'authenticated', role: 'authenticated', exp: 4102444800 })}.synthetic`
const fakeSession = JSON.stringify({ access_token: fakeToken, refresh_token: 'synthetic', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'self-id', aud: 'authenticated', email: SELF, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } })

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'], ignoreDefaultArgs: ['--hide-scrollbars'] })
async function open({ width = 1440, height = 900, role = 'super', backend, path = '/admin/users' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 768, reducedMotion: 'reduce' })
  await context.addInitScript((session) => localStorage.setItem('sb-example-auth-token', session), fakeSession)
  await context.route('https://example.supabase.co/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  const seen = []
  await context.route('**/api/internal-users', async (route) => {
    const request = route.request()
    seen.push({ method: request.method(), auth: request.headers().authorization ?? '' })
    if (!backend) return route.fulfill({ status: 404, body: 'missing' })
    const out = backend.handle(request.method(), request.postDataJSON())
    await route.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${origin}${path}?role=${role}#internal-users-harness`, { waitUntil: 'networkidle' })
  return { context, page, seen, errors }
}
const overflow = (page) => page.evaluate(() => ({ page: document.documentElement.scrollWidth - document.documentElement.clientWidth, dialog: (() => { const d = document.querySelector('dialog[open]'); return d ? d.scrollWidth - d.clientWidth : 0 })() }))
const row = (page, text) => page.locator('.internal-table tbody tr', { hasText: text })
const shot = (page, name, fullPage = false) => page.screenshot({ path: `${shots}/${name}.png`, fullPage })

try {
  // ---------- Super Admin, desktop: every flow ----------
  {
    const backend = makeBackend()
    const { context, page, seen, errors } = await open({ backend })
    await page.getByRole('heading', { name: 'Internal User Management' }).waitFor()
    await page.locator('.internal-table').waitFor()
    check('title is "Internal User Management"', true)
    check('subtitle text matches the request', await page.getByText('Invite and manage Home Guard Industries team members and their access to the Dealer Portal.').count() === 1)
    const nav = await page.locator('#admin-sidebar .admin-nav__section', { has: page.getByRole('heading', { name: 'System' }) }).locator('a').allInnerTexts()
    check('System section lists User Management then Settings', JSON.stringify(nav.map((t) => t.trim())) === JSON.stringify(['User Management', 'Settings']), nav.join('|'))
    check('User Management link is the active item on its page', await page.locator('#admin-sidebar a.is-active', { hasText: 'User Management' }).count() === 1)
    const cards = await page.locator('.internal-summary__card').allInnerTexts()
    check('summary shows total 6, active 4, pending 1, disabled 1', cards.map((c) => c.replace(/\s+/g, ' ')).join('|') === 'Total internal users 6|Active users 4|Pending invitations 1|Disabled users 1', cards.join('|'))
    const headers = await page.locator('.internal-table thead th').allInnerTexts()
    check('table columns: user, role, status, invited/added, last active, actions', headers.map((h) => h.trim()).join('|') === 'User|Role|Status|Invited / added|Last active|Actions', headers.join('|'))
    check('own row is marked "You"', await row(page, 'Taylor Preview').locator('.internal-you').count() === 1)
    check('every row shows the three role names correctly', (await page.locator('.internal-role').allInnerTexts()).every((t) => ['Super Admin', 'Billing Admin', 'HGI Representative'].includes(t.trim())))
    check('the bearer token is sent to the server', seen[0]?.auth.startsWith('Bearer '))
    await shot(page, 'users-page-1440', true)

    // Invite
    await page.getByRole('button', { name: 'Invite User' }).click()
    const dialog = page.locator('dialog[open]')
    await dialog.waitFor()
    check('invite dialog: role defaults to HGI Representative', await dialog.getByLabel(/^Role/).inputValue() === 'hgi_representative')
    const options = await dialog.getByLabel(/^Role/).locator('option').allInnerTexts()
    check('invite dialog: exactly Super Admin, Billing Admin, HGI Representative', options.join('|') === 'Super Admin|Billing Admin|HGI Representative', options.join('|'))
    check('invite dialog: email field is focused', await dialog.getByLabel(/^Email address/).evaluate((el) => el === document.activeElement))
    await shot(page, 'users-invite-default-1440')
    await dialog.getByRole('button', { name: 'Send Invitation' }).click()
    check('empty email is rejected before anything is sent', await dialog.getByRole('alert').innerText() === 'Enter a valid email address.' && backend.state.emails.length === 0)
    await dialog.getByLabel(/^Email address/).fill('not-an-email')
    await dialog.getByRole('button', { name: 'Send Invitation' }).click()
    check('invalid email is rejected', await dialog.getByRole('alert').innerText() === 'Enter a valid email address.' && backend.state.emails.length === 0)
    await dialog.getByLabel(/^Email address/).fill('morgan.lee@example.test')
    await dialog.getByRole('button', { name: 'Send Invitation' }).click()
    await dialog.getByRole('alert').waitFor()
    check('duplicate membership shows an error and keeps the dialog open', (await dialog.getByRole('alert').innerText()).includes('already has internal access') && await dialog.isVisible())
    await dialog.getByLabel(/^Role/).selectOption('super_admin')
    check('choosing Super Admin shows a caution', await dialog.getByRole('note').count() === 1)
    await shot(page, 'users-invite-duplicate-1440')
    await dialog.getByLabel(/^Email address/).fill('  New.Person@Example.test ')
    await dialog.getByLabel(/^Role/).selectOption('billing_admin')
    await dialog.getByRole('button', { name: 'Send Invitation' }).click()
    await page.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => undefined)
    await page.getByRole('status').filter({ hasText: 'Invitation sent to new.person@example.test' }).waitFor()
    check('success message only after the server accepts, dialog closes, mocked email recorded', backend.state.emails.join() === 'new.person@example.test' && await page.locator('dialog[open]').count() === 0)
    check('new person appears as a pending Billing Admin', await row(page, 'new.person@example.test').innerText().then((t) => /Billing Admin/.test(t) && /Pending/.test(t)))
    check('pending count went up to 2', (await page.locator('.internal-summary__card').nth(2).innerText()).includes('2'))
    await shot(page, 'users-invite-success-1440')

    // Change role with confirmation, cancel returns to details
    await row(page, 'Riley Chen').getByRole('button', { name: /Manage/ }).click()
    const detail = page.locator('dialog[open]')
    await detail.getByRole('heading', { name: 'Riley Chen' }).waitFor()
    await shot(page, 'users-manage-dialog-1440')
    await detail.getByLabel('Role', { exact: true }).selectOption('hgi_representative')
    await detail.getByRole('button', { name: 'Change Role' }).click()
    const confirm = page.locator('dialog[open]')
    await confirm.getByRole('heading', { name: 'Change role?' }).waitFor()
    await shot(page, 'users-confirm-role-1440')
    await page.waitForTimeout(250)
    check('background scroll stays locked while the confirmation is open', await page.evaluate(() => document.body.classList.contains('has-dialog')))
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('heading', { name: 'Riley Chen' }).waitFor()
    await page.waitForTimeout(250)
    check('background scroll stays locked after returning from a confirmation to the details', await page.evaluate(() => document.body.classList.contains('has-dialog')))
    check('canceling a confirmation returns to the user details with nothing changed', (await row(page, 'Riley Chen').innerText()).includes('Billing Admin'))
    await page.locator('dialog[open]').getByLabel('Role', { exact: true }).selectOption('hgi_representative')
    await page.locator('dialog[open]').getByRole('button', { name: 'Change Role' }).click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Change Role' }).click()
    await page.getByRole('status').filter({ hasText: 'riley.chen@example.test is now a HGI Representative' }).waitFor()
    check('role change confirmed and shown in the table', (await row(page, 'Riley Chen').innerText()).includes('HGI Representative'))

    // Disable / Reactivate
    await row(page, 'sam.rep@example.test').getByRole('button', { name: /Manage/ }).click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Disable Access' }).click()
    await page.locator('dialog[open]').getByRole('heading', { name: 'Disable access?' }).waitFor()
    await page.locator('dialog[open]').getByRole('button', { name: 'Disable Access' }).click()
    await page.getByRole('status').filter({ hasText: 'is disabled' }).waitFor()
    check('disable keeps the role and shows Disabled; count is 2', (await row(page, 'sam.rep@example.test').innerText()).includes('Disabled') && (await page.locator('.internal-summary__card').nth(3).innerText()).includes('2'))
    await row(page, 'blake.off@example.test').getByRole('button', { name: /Manage/ }).click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Reactivate' }).click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Reactivate' }).click()
    await page.getByRole('status').filter({ hasText: 'active again' }).waitFor()
    check('reactivate restores Active', (await row(page, 'Blake Stone').innerText()).includes('Active'))

    // Pending: resend + cancel
    await row(page, 'jordan.new@example.test').getByRole('button', { name: 'Resend' }).click()
    await page.getByRole('status').filter({ hasText: 'A new invitation was sent to jordan.new@example.test' }).waitFor()
    check('resend from the row sends a (mock) email', backend.state.emails.includes('jordan.new@example.test'))
    await row(page, 'jordan.new@example.test').getByRole('button', { name: /Manage/ }).click()
    const pendingDialog = page.locator('dialog[open]')
    check('pending person offers Resend and Cancel Invitation but not Disable', await pendingDialog.getByRole('button', { name: 'Cancel Invitation' }).count() === 1 && await pendingDialog.getByRole('button', { name: 'Disable Access' }).count() === 0)
    await pendingDialog.getByRole('button', { name: 'Cancel Invitation' }).click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Cancel Invitation' }).click()
    await page.getByRole('status').filter({ hasText: 'was canceled' }).waitFor()
    check('canceled invitation leaves the table', await row(page, 'jordan.new@example.test').count() === 0)

    // Self protection
    await row(page, 'Taylor Preview').getByRole('button', { name: /Manage/ }).click()
    const selfDialog = page.locator('dialog[open]')
    await selfDialog.getByText('You cannot change your own access').waitFor()
    const selfDisabled = await selfDialog.locator('.internal-actions select, .internal-actions button').evaluateAll((els) => els.every((el) => el.disabled))
    check('own account: every access control is disabled with an explanation', selfDisabled)
    // Escape + focus return + scroll lock
    check('background scroll is locked while a dialog is open', await page.evaluate(() => document.body.classList.contains('has-dialog')))
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'detached' })
    check('Escape closes the dialog and focus returns to the Manage button', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Manage Taylor Preview'))
    await page.waitForTimeout(250)
    check('scroll lock is released after closing', await page.evaluate(() => !document.body.classList.contains('has-dialog')))

    // Last usable Super Admin: server refuses, message shown in the confirmation
    backend.state.usableOthers = 0
    await row(page, 'Morgan Lee').getByRole('button', { name: /Manage/ }).click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Remove Access' }).click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Remove Access' }).click()
    await page.locator('dialog[open]').getByRole('alert').waitFor()
    check('last Super Admin removal is refused and explained', (await page.locator('dialog[open]').getByRole('alert').innerText()).includes('At least one other active Super Admin') && await row(page, 'Morgan Lee').count() === 1)
    await shot(page, 'users-last-super-admin-refused-1440')
    await page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click()
    await page.keyboard.press('Escape')
    backend.state.usableOthers = null
    // Remove access (normal)
    await row(page, 'Blake Stone').getByRole('button', { name: /Manage/ }).click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Remove Access' }).click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Remove Access' }).click()
    await page.getByRole('status').filter({ hasText: 'Internal access was removed' }).waitFor()
    check('remove access takes the person off the list', await row(page, 'Blake Stone').count() === 0)
    check('no uncaught page errors during the whole flow', errors.length === 0, errors.join(' | '))
    await context.close()
  }

  // ---------- Backend not yet enabled ----------
  {
    const backend = makeBackend({ canChange: false })
    const { context, page } = await open({ backend })
    await page.getByRole('heading', { name: 'Internal User Management' }).waitFor()
    check('not-enabled: explanation shown, Invite User disabled, list still visible', (await page.getByText('switched off until the database update is approved').count()) >= 1 && await page.getByRole('button', { name: 'Invite User' }).isDisabled() && await page.locator('.internal-table tbody tr').count() === 6)
    await row(page, 'Riley Chen').getByRole('button', { name: /Manage/ }).click()
    check('not-enabled: person controls are disabled', await page.locator('dialog[open] .internal-actions button').evaluateAll((els) => els.every((el) => el.disabled)))
    await shot(page, 'users-not-enabled-1440')
    await context.close()
  }

  // ---------- Load failure ----------
  {
    const backend = makeBackend({ fail: 'load' })
    const { context, page } = await open({ backend, width: 390, height: 844 })
    await page.getByText('Unable to complete the internal user operation.').waitFor()
    check('load failure: message and Try Again, not a fake empty list', await page.getByRole('button', { name: 'Try Again' }).count() === 1 && await page.locator('.internal-table').count() === 0)
    await shot(page, 'users-load-error-390')
    await context.close()
  }

  // ---------- Other roles: link hidden, route redirects ----------
  for (const role of ['billing', 'rep']) {
    const backend = makeBackend()
    const { context, page, seen } = await open({ role, backend })
    await page.locator('#admin-sidebar').waitFor()
    await page.waitForURL(/\/admin(\?|$)/)
    const links = await page.locator('#admin-sidebar a').allInnerTexts()
    check(`${role}: no User Management link, Settings still there`, !links.some((t) => /User Management/.test(t)) && links.some((t) => /Settings/.test(t)), links.join('|'))
    check(`${role}: /admin/users redirects to the dashboard and never calls the users endpoint`, !page.url().includes('/admin/users') && seen.length === 0)
    if (role === 'billing') await shot(page, 'users-nav-billing-admin-1440')
    await context.close()
  }
  {
    const { context, page } = await open({ backend: makeBackend() })
    await page.getByRole('heading', { name: 'Internal User Management' }).waitFor()
    await shot(page, 'users-nav-super-admin-1440')
    await context.close()
  }

  // ---------- Responsive ----------
  for (const width of [1440, 1024, 768, 390, 375]) {
    const height = width < 768 ? 844 : width < 1200 ? 1024 : 900
    const { context, page } = await open({ width, height, backend: makeBackend() })
    await page.getByRole('heading', { name: 'Internal User Management' }).waitFor()
    let o = await overflow(page)
    check(`${width}px: no horizontal scroll on the page`, o.page <= 0, JSON.stringify(o))
    await shot(page, `users-page-${width}`, true)
    await page.setViewportSize({ width, height: 2600 })
    await page.locator('.internal-table-card').screenshot({ path: `${shots}/users-table-${width}.png` })
    await page.setViewportSize({ width, height })
    if (width <= 960) {
      await page.getByRole('button', { name: 'Open navigation' }).click()
      await page.locator('#admin-sidebar.is-open').waitFor()
      check(`${width}px: drawer shows User Management and Settings under System`, await page.locator('#admin-sidebar a', { hasText: 'User Management' }).isVisible() && await page.locator('#admin-sidebar a', { hasText: 'Settings' }).isVisible())
      await page.waitForTimeout(350)
      await page.locator('#admin-sidebar').evaluate((el) => { el.scrollTop = el.scrollHeight })
      await shot(page, `users-nav-drawer-${width}`)
      await page.locator('.admin-sidebar__close').click()
    }
    if (width < 768) {
      const small = await page.locator('.internal-table tbody tr').first().locator('button').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
      check(`${width}px: row buttons are at least 44px tall`, small.every((h) => h >= 43.5), small.join(','))
    }
    await page.getByRole('button', { name: 'Invite User' }).click()
    await page.locator('dialog[open]').waitFor()
    o = await overflow(page)
    const box = await page.locator('dialog[open]').boundingBox()
    const closeBox = await page.locator('dialog[open] .internal-dialog__close').boundingBox()
    const sendBox = await page.locator('dialog[open]').getByRole('button', { name: 'Send Invitation' }).boundingBox()
    const inside = (b) => b && b.y >= 0 && b.y + b.height <= height && b.x >= 0 && b.x + b.width <= width
    check(`${width}px: invite dialog fits, close and Send are on screen, no overflow`, o.dialog <= 0 && inside(box) && inside(closeBox) && inside(sendBox), JSON.stringify({ o, box, closeBox, sendBox }))
    check(`${width}px: close button is at least 44x44`, closeBox.width >= 43.5 && closeBox.height >= 43.5)
    await page.locator('dialog[open]').getByLabel(/^Role/).selectOption('super_admin')
    await shot(page, `users-invite-modal-${width}`)
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'detached' })
    await page.locator('.internal-table tbody tr').nth(2).getByRole('button', { name: /Manage/ }).click()
    await page.locator('dialog[open]').waitFor()
    o = await overflow(page)
    const d = await page.locator('dialog[open]').boundingBox()
    const c = await page.locator('dialog[open] .internal-dialog__close').boundingBox()
    check(`${width}px: manage dialog fits the screen with its close button visible`, o.dialog <= 0 && inside(d) && inside(c), JSON.stringify({ o, d, c }))
    if (width < 768) {
      const targets = await page.locator('dialog[open] .internal-actions button, dialog[open] .internal-actions select, dialog[open] .internal-dialog__footer button').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
      check(`${width}px: manage dialog controls are at least 44px tall`, targets.every((h) => h >= 43.5), targets.join(','))
    }
    await shot(page, `users-manage-dialog-${width}`)
    await context.close()
  }
  // Short screen: the dialog scrolls inside itself and keeps header and footer reachable
  {
    const { context, page } = await open({ width: 390, height: 520, backend: makeBackend() })
    await page.locator('.internal-table tbody tr').nth(2).getByRole('button', { name: /Manage/ }).click()
    await page.locator('dialog[open]').waitFor()
    const geometry = await page.evaluate(() => { const d = document.querySelector('dialog[open]'); const body = d.querySelector('.internal-dialog__body'); const r = d.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight, scrolls: body.scrollHeight > body.clientHeight } })
    check('short phone screen: dialog stays inside the viewport and its body scrolls internally', geometry.top >= 0 && geometry.bottom <= geometry.vh && geometry.scrolls, JSON.stringify(geometry))
    await shot(page, 'users-manage-dialog-390x520')
    await context.close()
  }
} finally {
  await browser.close()
  try { process.kill(-server.pid, 'SIGTERM') } catch { /* already stopped */ }
  const failed = results.filter((r) => !r.ok)
  writeFileSync(`${shots}/ui-check-results.json`, JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results }, null, 2))
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
  process.exitCode = failed.length ? 1 : 0
}
