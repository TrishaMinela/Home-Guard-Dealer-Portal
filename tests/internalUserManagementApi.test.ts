import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { createInternalUsersHandler, defaultInternalUsersDeps } from '../api/_lib/internalUserManagement.ts'
import { authorizeBillingAccessManager } from '../api/_lib/authorizeBillingAccessManager.ts'
import { createInternalUsersBackend, depsFor, fakeRequest, fakeResponse, type FakeUser } from './support/internalUsersBackend.ts'

const SA = '00000000-0000-4000-8000-000000000001'
const SA2 = '00000000-0000-4000-8000-000000000002'
const BA = '00000000-0000-4000-8000-000000000003'
const REP = '00000000-0000-4000-8000-000000000004'
const DEALER = '00000000-0000-4000-8000-000000000005'
const CLIENT = '00000000-0000-4000-8000-000000000006'
const PENDING = '00000000-0000-4000-8000-000000000007'
const EXISTING = '00000000-0000-4000-8000-000000000008'
const SIGNED_IN = '2026-12-01T10:00:00Z'

const person = (id: string, email: string, extra: Partial<FakeUser> = {}): FakeUser => ({ id, email, confirmed: true, lastSignIn: SIGNED_IN, bannedUntil: null, ...extra })

function seed() {
  return createInternalUsersBackend([
    { ...person(SA, 'sa@synthetic.test', { name: 'Sam Super' }), role: 'super_admin' },
    { ...person(SA2, 'sa2@synthetic.test'), role: 'super_admin' },
    { ...person(BA, 'ba@synthetic.test'), role: 'billing_admin' },
    { ...person(REP, 'rep@synthetic.test'), role: 'hgi_representative' },
    { ...person(DEALER, 'dealer@synthetic.test'), dealer: true },
    { ...person(CLIENT, 'client@synthetic.test'), billingClient: true },
    { ...person(PENDING, 'pending@synthetic.test', { confirmed: false, lastSignIn: null }), role: 'hgi_representative' },
    person(EXISTING, 'existing@synthetic.test'),
  ])
}

async function call(backend: ReturnType<typeof seed>, method: 'GET' | 'POST', body?: unknown, actor: string | null = SA, status: 401 | 403 = 403) {
  const handler = createInternalUsersHandler(depsFor(backend, actor, status))
  const out = fakeResponse()
  await handler(fakeRequest(method, body), out.response)
  return { status: out.captured.status, body: out.json(), raw: out.captured.body, headers: out.captured.headers }
}

test('GET lists internal people with role, status and counts and exposes no ids', async () => {
  const backend = seed()
  const { status, body, raw } = await call(backend, 'GET')
  assert.equal(status, 200)
  assert.equal(body.users.length, 5)
  assert.deepEqual(body.summary, { total: 5, active: 4, pending: 1, disabled: 0 })
  assert.equal(body.capabilities.canChange, true)
  assert.equal(body.capabilities.defaultRole, 'hgi_representative')
  const sam = body.users.find((user: { email: string }) => user.email === 'sa@synthetic.test')
  assert.deepEqual([sam.name, sam.role, sam.status, sam.isSelf], ['Sam Super', 'super_admin', 'active', true])
  assert.equal(body.users.find((user: { email: string }) => user.email === 'ba@synthetic.test').role, 'billing_admin')
  assert.equal(body.users.find((user: { email: string }) => user.email === 'pending@synthetic.test').status, 'pending')
  assert.doesNotMatch(raw, /00000000-0000-4000/)
  assert.equal(body.users.some((user: { email: string }) => user.email === 'dealer@synthetic.test'), false)
  assert.match(String(backend.state.rpcCalls[0]?.operation), /preflight/)
  assert.equal(backend.state.emails.length, 0)
})

for (const [label, role] of [['Super Admin', 'super_admin'], ['Billing Admin', 'billing_admin'], ['HGI Representative', 'hgi_representative']] as const) {
  test(`a Super Admin can invite a new ${label} (mocked email)`, async () => {
    const backend = seed()
    const { status, body } = await call(backend, 'POST', { action: 'invite', email: `  New.${role}@Synthetic.Test `, role })
    assert.equal(status, 200)
    assert.deepEqual(backend.state.emails, [`new.${role}@synthetic.test`])
    const assign = backend.state.rpcCalls.find((entry) => entry.operation === 'assign')
    assert.ok(assign)
    assert.equal(assign.role, role)
    assert.equal(assign.invited, true)
    assert.equal(assign.actor, SA)
    const invitedRow = body.users.find((user: { email: string }) => user.email === `new.${role}@synthetic.test`)
    assert.equal(invitedRow.role, role)
    assert.equal(invitedRow.status, 'pending')
    assert.match(body.notice, /Invitation sent/)
    assert.equal(body.summary.pending, 2)
    assert.equal(backend.state.deleteUserCalls, 0)
  })
}

test('the invitation is checked before it is sent and a success message only follows a real success', async () => {
  const backend = seed()
  backend.state.inviteError = { status: 429, message: 'email rate limit exceeded' }
  const { status, body } = await call(backend, 'POST', { action: 'invite', email: 'late@synthetic.test', role: 'billing_admin' })
  assert.equal(status, 429)
  assert.equal(body.code, 'invitation_rate_limited')
  assert.equal(body.notice, undefined)
  assert.equal(backend.state.rpcCalls.some((entry) => entry.operation === 'assign'), false)
  assert.equal(backend.state.homeGuard.length, 5)
})

test('invalid email and invalid role are rejected before any email or database call beyond the check', async () => {
  const backend = seed()
  const badEmail = await call(backend, 'POST', { action: 'invite', email: 'not-an-email', role: 'hgi_representative' })
  assert.equal(badEmail.status, 400)
  for (const role of [undefined, 'owner', 'dealer_admin', '']) {
    const response = await call(backend, 'POST', { action: 'invite', email: 'ok@synthetic.test', role })
    assert.equal(response.status, 400, String(role))
  }
  assert.equal(backend.state.emails.length, 0)
  assert.equal(backend.state.rpcCalls.length, 0)
})

test('an existing confirmed account is assigned without a new account or an email', async () => {
  const backend = seed()
  const { status, body } = await call(backend, 'POST', { action: 'invite', email: 'existing@synthetic.test', role: 'billing_admin' })
  assert.equal(status, 200)
  assert.equal(backend.state.emails.length, 0)
  assert.equal(backend.state.users.filter((user) => user.email === 'existing@synthetic.test').length, 1)
  assert.match(body.notice, /already has a Portal account, so no email was sent/)
  assert.equal(backend.state.rpcCalls.find((entry) => entry.operation === 'assign')?.invited, false)
})

test('an existing account whose invitation was never accepted gets a fresh invitation, not a duplicate user', async () => {
  const backend = createInternalUsersBackend([
    { ...person(SA, 'sa@synthetic.test'), role: 'super_admin' },
    person(EXISTING, 'waiting@synthetic.test', { confirmed: false, lastSignIn: null }),
  ])
  const { status, body } = await call(backend, 'POST', { action: 'invite', email: 'waiting@synthetic.test', role: 'hgi_representative' })
  assert.equal(status, 200)
  assert.deepEqual(backend.state.emails, ['waiting@synthetic.test'])
  assert.equal(backend.state.users.length, 2)
  assert.match(body.notice, /new invitation was sent/)
})

test('duplicate invitations and duplicate memberships are refused', async () => {
  const backend = seed()
  for (const email of ['ba@synthetic.test', 'pending@synthetic.test', 'sa@synthetic.test']) {
    const response = await call(backend, 'POST', { action: 'invite', email, role: 'super_admin' })
    assert.equal(response.status, 409, email)
    assert.equal(response.body.code, 'duplicate_membership')
  }
  assert.equal(backend.state.emails.length, 0)
  assert.equal(backend.state.rpcCalls.some((entry) => entry.operation === 'assign'), false)
})

test('dealer and billing-client accounts are refused and never emailed', async () => {
  const backend = seed()
  for (const email of ['dealer@synthetic.test', 'client@synthetic.test']) {
    const response = await call(backend, 'POST', { action: 'invite', email, role: 'hgi_representative' })
    assert.equal(response.status, 409, email)
    assert.equal(response.body.code, 'incompatible_portal_role')
  }
  assert.equal(backend.state.emails.length, 0)
})

test('changing a role passes the new role to the database function and updates the table', async () => {
  const backend = seed()
  const { status, body } = await call(backend, 'POST', { action: 'change_role', email: 'rep@synthetic.test', role: 'billing_admin' })
  assert.equal(status, 200)
  assert.equal(body.users.find((user: { email: string }) => user.email === 'rep@synthetic.test').role, 'billing_admin')
  assert.equal(backend.state.rpcCalls.find((entry) => entry.operation === 'change_role')?.role, 'billing_admin')
})

test('nobody can change or remove their own access, and no self-elevation is possible', async () => {
  const backend = seed()
  for (const action of ['change_role', 'revoke', 'disable']) {
    const response = await call(backend, 'POST', { action, email: 'sa@synthetic.test', role: 'billing_admin' })
    assert.equal(response.status, 409, action)
    assert.equal(response.body.code, 'self_change_forbidden')
  }
  assert.equal(backend.state.rpcCalls.some((entry) => ['change_role', 'revoke', 'disable'].includes(entry.operation)), false)
})

test('the last usable Super Admin is protected by the server before the database is asked', async () => {
  // The caller still holds a live session but has been disabled, so the target is the only usable Super Admin.
  const backend = createInternalUsersBackend([
    { ...person(SA, 'sa@synthetic.test', { bannedUntil: '2126-01-01T00:00:00Z' }), role: 'super_admin' },
    { ...person(SA2, 'sa2@synthetic.test'), role: 'super_admin' },
  ])
  for (const action of ['change_role', 'revoke', 'disable']) {
    const response = await call(backend, 'POST', { action, email: 'sa2@synthetic.test', role: 'billing_admin' })
    assert.equal(response.status, 409, action)
    assert.equal(response.body.code, 'last_usable_super_admin')
  }
  const sa2 = backend.state.users.find((user) => user.id === SA2)
  assert.equal(sa2?.bannedUntil, null)
})

test('database refusals are mapped to clear errors', async () => {
  const backend = seed()
  backend.state.rpcErrors.revoke = 'last_usable_super_admin'
  const response = await call(backend, 'POST', { action: 'revoke', email: 'rep@synthetic.test' })
  assert.equal(response.status, 409)
  assert.equal(response.body.code, 'last_usable_super_admin')
})

test('revoking removes internal roles only and never deletes the sign-in account', async () => {
  const backend = seed()
  const { status, body } = await call(backend, 'POST', { action: 'revoke', email: 'ba@synthetic.test' })
  assert.equal(status, 200)
  assert.equal(body.users.some((user: { email: string }) => user.email === 'ba@synthetic.test'), false)
  assert.equal(backend.state.users.some((user) => user.email === 'ba@synthetic.test'), true)
  assert.equal(backend.state.deleteUserCalls, 0)
})

test('disable blocks sign-in and keeps the role; reactivate restores it', async () => {
  const backend = seed()
  const disabled = await call(backend, 'POST', { action: 'disable', email: 'rep@synthetic.test' })
  assert.equal(disabled.status, 200)
  const row = disabled.body.users.find((user: { email: string }) => user.email === 'rep@synthetic.test')
  assert.deepEqual([row.status, row.role], ['disabled', 'hgi_representative'])
  assert.equal(disabled.body.summary.disabled, 1)
  assert.equal(backend.state.banCalls[0]?.id, REP)
  const again = await call(backend, 'POST', { action: 'disable', email: 'rep@synthetic.test' })
  assert.equal(again.body.code, 'already_disabled')
  const back = await call(backend, 'POST', { action: 'reactivate', email: 'rep@synthetic.test' })
  assert.equal(back.status, 200)
  assert.equal(back.body.users.find((user: { email: string }) => user.email === 'rep@synthetic.test').status, 'active')
  assert.equal(backend.state.deleteUserCalls, 0)
})

test('if the sign-in block fails the change is reverted and reported', async () => {
  const backend = seed()
  backend.state.banError = true
  const response = await call(backend, 'POST', { action: 'disable', email: 'rep@synthetic.test' })
  assert.equal(response.status, 502)
  assert.deepEqual(backend.state.rpcCalls.map((entry) => entry.operation).slice(-2), ['disable', 'reactivate'])
})

test('resend only works for pending people and uses the same invitation flow', async () => {
  const backend = seed()
  const active = await call(backend, 'POST', { action: 'resend', email: 'ba@synthetic.test' })
  assert.equal(active.status, 409)
  assert.equal(backend.state.emails.length, 0)
  const pending = await call(backend, 'POST', { action: 'resend', email: 'pending@synthetic.test' })
  assert.equal(pending.status, 200)
  assert.deepEqual(backend.state.emails, ['pending@synthetic.test'])
})

test('canceling a pending invitation removes the role and keeps the account', async () => {
  const backend = seed()
  const response = await call(backend, 'POST', { action: 'cancel_invite', email: 'pending@synthetic.test' })
  assert.equal(response.status, 200)
  assert.equal(response.body.users.some((user: { email: string }) => user.email === 'pending@synthetic.test'), false)
  assert.equal(backend.state.users.some((user) => user.email === 'pending@synthetic.test'), true)
  const active = await call(backend, 'POST', { action: 'cancel_invite', email: 'ba@synthetic.test' })
  assert.equal(active.status, 409)
})

test('until the database function is applied nothing is sent or changed and the page is told so', async () => {
  const backend = seed()
  backend.state.rpcMissing = true
  const list = await call(backend, 'GET')
  assert.equal(list.status, 200)
  assert.equal(list.body.capabilities.canChange, false)
  assert.equal(list.body.users.length, 5)
  const invite = await call(backend, 'POST', { action: 'invite', email: 'blocked@synthetic.test', role: 'hgi_representative' })
  assert.equal(invite.status, 503)
  assert.equal(invite.body.code, 'backend_not_enabled')
  const resend = await call(backend, 'POST', { action: 'resend', email: 'pending@synthetic.test' })
  assert.equal(resend.status, 503)
  assert.equal(backend.state.emails.length, 0)
  assert.equal(backend.state.homeGuard.length, 5)
})

test('only Super Admins reach the endpoint: other callers are stopped before any data is read', async () => {
  const backend = seed()
  const anonymous = await call(backend, 'GET', undefined, null, 401)
  assert.equal(anonymous.status, 401)
  assert.equal(anonymous.body.code, 'authentication_required')
  const denied = await call(backend, 'POST', { action: 'invite', email: 'x@synthetic.test', role: 'super_admin' }, null, 403)
  assert.equal(denied.status, 403)
  assert.equal(denied.body.code, 'permission_denied')
  assert.equal(backend.state.rpcCalls.length, 0)
  assert.equal(backend.state.emails.length, 0)
  const unsupported = await call(backend, 'POST', { action: 'delete_user', email: 'ba@synthetic.test' })
  assert.equal(unsupported.status, 400)
  assert.equal(backend.state.deleteUserCalls, 0)
})

test('responses are never cached and unsupported methods are refused', async () => {
  const backend = seed()
  const ok = await call(backend, 'GET')
  assert.match(ok.headers['cache-control'], /no-store/)
  const handler = createInternalUsersHandler(depsFor(backend, SA))
  const out = fakeResponse()
  await handler(fakeRequest('DELETE'), out.response)
  assert.equal(out.captured.status, 405)
})

// Real authorizer, real supabase-js client, fake Supabase HTTP endpoint: proves which sign-in is a Super Admin.
async function withFakeSupabase<T>(run: (url: string) => Promise<T>): Promise<T> {
  const people: Record<string, { id: string; manager: boolean; internal: boolean }> = {
    'token-super': { id: SA, manager: true, internal: true },
    'token-billing': { id: BA, manager: false, internal: true },
    'token-rep': { id: REP, manager: false, internal: false },
    'token-dealer': { id: DEALER, manager: false, internal: false },
  }
  const server = createServer((request, response) => {
    const token = request.headers.authorization?.replace(/^Bearer /, '') ?? ''
    const person = people[token]
    response.setHeader('Content-Type', 'application/json')
    if (request.url?.startsWith('/auth/v1/user')) {
      if (!person) { response.statusCode = 401; response.end(JSON.stringify({ message: 'invalid' })); return }
      response.end(JSON.stringify({ id: person.id, aud: 'authenticated', role: 'authenticated', email: 'synthetic@synthetic.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }))
      return
    }
    if (request.url?.includes('/rpc/is_billing_access_manager')) { response.end(JSON.stringify(person?.manager ?? false)); return }
    if (request.url?.includes('/rpc/is_billing_internal_admin')) { response.end(JSON.stringify(person?.internal ?? false)); return }
    response.statusCode = 404; response.end('{}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const previous = { url: process.env.VITE_SUPABASE_URL, key: process.env.VITE_SUPABASE_PUBLISHABLE_KEY }
  process.env.VITE_SUPABASE_URL = url
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'public-test-key'
  try { return await run(url) } finally {
    process.env.VITE_SUPABASE_URL = previous.url; process.env.VITE_SUPABASE_PUBLISHABLE_KEY = previous.key
    if (previous.url === undefined) delete process.env.VITE_SUPABASE_URL
    if (previous.key === undefined) delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY
    await new Promise((resolve) => server.close(resolve))
  }
}

test('the real authorizer admits a Super Admin and turns away Billing Admins, HGI Representatives, dealers and signed-out callers', async () => {
  assert.equal(defaultInternalUsersDeps.authorize, authorizeBillingAccessManager)
  await withFakeSupabase(async () => {
    assert.deepEqual(await authorizeBillingAccessManager('Bearer token-super'), { authorized: true, userId: SA })
    for (const token of ['token-billing', 'token-rep', 'token-dealer']) {
      const result = await authorizeBillingAccessManager(`Bearer ${token}`)
      assert.equal(result.authorized, false, token)
      if (!result.authorized) assert.equal(result.status, 403, token)
    }
    const stranger = await authorizeBillingAccessManager('Bearer token-unknown')
    assert.equal(stranger.authorized === false && stranger.status, 401)
    const missing = await authorizeBillingAccessManager(undefined)
    assert.equal(missing.authorized === false && missing.status, 401)

    // And through the whole handler, with the real authorizer.
    const backend = seed()
    const handler = createInternalUsersHandler({ ...depsFor(backend, SA), authorize: authorizeBillingAccessManager })
    for (const [token, expected] of [['token-super', 200], ['token-billing', 403], ['token-rep', 403], ['token-dealer', 403]] as const) {
      const out = fakeResponse()
      const request = fakeRequest('GET')
      request.headers.authorization = `Bearer ${token}`
      await handler(request, out.response)
      assert.equal(out.captured.status, expected, token)
      if (expected === 403) assert.equal(out.json().code, 'permission_denied')
    }
    assert.equal(backend.state.emails.length, 0)
  })
})

test('the browser never sees the service-role key and the endpoint never deletes Auth users', () => {
  const server = readFileSync('api/_lib/internalUserManagement.ts', 'utf8')
  assert.match(server, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/)
  assert.doesNotMatch(server, /deleteUser/)
  assert.doesNotMatch(server, /from\('(home_guard_admins|billing_internal_admins|billing_access_managers)'\)\s*\.(insert|upsert|update|delete)/)
  for (const file of ['src/pages/InternalUsersPage.tsx', 'src/features/internal-users/InviteInternalUserModal.tsx', 'src/features/internal-users/internalUsersApi.ts']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /SERVICE_ROLE|service[_ -]role/i, file)
  }
})
