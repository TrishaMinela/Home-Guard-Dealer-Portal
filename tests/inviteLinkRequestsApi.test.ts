import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { GENERIC_CONFIRMATION, clientIp, createInviteLinkRequestsHandler, hmacThrottleKey } from '../api/_lib/inviteLinkRequests.ts'
import { createDealerTeamHandler } from '../api/_lib/dealerTeamManagement.ts'
import { INVITE_REQUEST_COPY } from '../src/features/invite-requests/inviteRequestCopy.ts'
import { createDealerTeamBackend, teamDepsFor } from './support/dealerTeamBackend.ts'
import { createInviteRequestsBackend, fakeDelegates, inviteDeps, inviteRequest } from './support/inviteRequestsBackend.ts'
import { teamResponse } from './support/dealerTeamBackend.ts'

// Expired-invitation link requests, server side. Everything runs against in-memory fakes with
// synthetic people; no real Supabase project, email or person is involved.

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const OFF = 'cccccccc-0000-4000-8000-000000000001'
const SUPER = '00000000-0000-4000-8000-000000000051'
const BILLING = '00000000-0000-4000-8000-000000000052'
const REP = '00000000-0000-4000-8000-000000000053'
const ADMIN_A = '00000000-0000-4000-8000-0000000000a1'
const MEMBER_A = '00000000-0000-4000-8000-0000000000a2'
const PENDING_A = '00000000-0000-4000-8000-0000000000a3'
const ADMIN_B = '00000000-0000-4000-8000-0000000000b1'
const PENDING_B = '00000000-0000-4000-8000-0000000000b3'

function seed() {
  return createInviteRequestsBackend([
    { id: SUPER, email: 'super@synthetic.test', confirmed: true, internalRole: 'super_admin' },
    { id: BILLING, email: 'billing@synthetic.test', confirmed: true, internalRole: 'billing_admin' },
    { id: REP, email: 'rep@synthetic.test', confirmed: true, internalRole: 'hgi_representative' },
    { id: ADMIN_A, email: 'a.admin@synthetic.test', confirmed: true, dealer: A, dealerRole: 'dealer_admin' },
    { id: MEMBER_A, email: 'a.member@synthetic.test', confirmed: true, dealer: A, dealerRole: 'dealer_member' },
    { id: PENDING_A, email: 'a.pending@synthetic.test', dealer: A, dealerRole: 'dealer_member' },
    { id: ADMIN_B, email: 'b.admin@synthetic.test', confirmed: true, dealer: B, dealerRole: 'dealer_admin' },
    { id: PENDING_B, email: 'b.pending@synthetic.test', dealer: B, dealerRole: 'dealer_admin' },
    { id: '00000000-0000-4000-8000-0000000000c3', email: 'off.pending@synthetic.test', dealer: OFF },
    { id: '00000000-0000-4000-8000-000000000061', email: 'int.pending@synthetic.test', internalRole: 'hgi_representative' },
    { id: '00000000-0000-4000-8000-000000000071', email: 'client.pending@synthetic.test', billingClient: true },
    { id: '00000000-0000-4000-8000-000000000091', email: 'stray@synthetic.test' },
  ], [{ id: A }, { id: B }, { id: OFF, is_active: false }])
}

type Backend = ReturnType<typeof seed>

async function call(backend: Backend, body: unknown, { actor = null as string | null, headers = {} as Record<string, string>, method = 'POST', delegates = fakeDelegates() } = {}) {
  const logs: string[] = []
  const handler = createInviteLinkRequestsHandler(inviteDeps(backend, actor, delegates.delegates, logs))
  const out = teamResponse()
  await handler(inviteRequest(body, { authorization: 'Bearer synthetic-token', ...headers }, method), out.response)
  return { status: out.captured.status, raw: out.captured.body, headers: out.captured.headers, body: out.json(), calls: delegates.calls, logs }
}

const submit = (backend: Backend, email: unknown, headers: Record<string, string> = {}) => call(backend, { action: 'submit', email }, { headers })
const requestFor = (backend: Backend, email: string) => backend.state.requests.find((row) => row.target_email === email)

test('submit answers with the one generic confirmation, byte for byte, whatever the email is', async () => {
  const backend = seed()
  const cases: unknown[] = ['a.pending@synthetic.test', 'A.PENDING@synthetic.test', 'nobody@synthetic.test', 'a.admin@synthetic.test',
    'stray@synthetic.test', 'off.pending@synthetic.test', 'not-an-email', '', undefined, 42, 'x'.repeat(5000)]
  const answers = new Set<string>()
  for (const email of cases) {
    const result = await submit(backend, email, { 'x-forwarded-for': `198.51.100.${answers.size + cases.indexOf(email)}` })
    assert.equal(result.status, 200)
    assert.equal(result.headers['cache-control'], 'private, no-store, max-age=0')
    answers.add(result.raw)
  }
  assert.deepEqual([...answers], [JSON.stringify({ message: GENERIC_CONFIRMATION })])
  assert.equal(GENERIC_CONFIRMATION, INVITE_REQUEST_COPY.confirmation)
})

test('malformed bodies, a broken database and a missing setup still give the same answer', async () => {
  const expected = JSON.stringify({ message: GENERIC_CONFIRMATION })
  const backend = seed()
  assert.equal((await call(backend, '{not json')).raw, expected)
  assert.equal((await call(backend, undefined)).raw, expected)
  assert.equal((await call(backend, ['a.pending@synthetic.test'])).raw, expected)
  backend.state.submitError = { code: '57014', message: 'canceling statement' }
  assert.equal((await submit(backend, 'a.pending@synthetic.test')).raw, expected)
  backend.state.submitError = null
  backend.state.missing = true
  assert.equal((await submit(backend, 'a.pending@synthetic.test')).raw, expected)
  assert.equal(backend.state.requests.length, 0)
})

test('submit records a request only for a pending invited person with a membership, and never sends anything or signs anyone in', async () => {
  const backend = seed()
  const delegates = fakeDelegates()
  for (const email of ['a.pending@synthetic.test', 'nobody@synthetic.test', 'a.admin@synthetic.test', 'stray@synthetic.test', 'off.pending@synthetic.test']) {
    const result = await call(backend, { action: 'submit', email }, { delegates, headers: { 'x-forwarded-for': `192.0.2.${email.length}` } })
    assert.equal(result.headers['set-cookie'], undefined)
    assert.doesNotMatch(result.raw, /token|session|user_id|created|deduped|ignored|throttled/i)
  }
  assert.deepEqual(backend.state.requests.map((row) => row.target_email), ['a.pending@synthetic.test'])
  assert.equal(delegates.calls.length, 0, 'no invitation is sent by a public request')
  const row = requestFor(backend, 'a.pending@synthetic.test')!
  assert.deepEqual([row.scope, row.dealer_id, row.target_role], ['dealer', A, 'dealer_member'])
})

test('repeat requests are deduplicated into one open request, so admins get one notification', async () => {
  const backend = seed()
  await submit(backend, 'a.pending@synthetic.test', { 'x-forwarded-for': '192.0.2.1' })
  await submit(backend, ' A.Pending@Synthetic.TEST ', { 'x-forwarded-for': '192.0.2.2' })
  await submit(backend, 'a.pending@synthetic.test', { 'x-forwarded-for': '192.0.2.3' })
  const rows = backend.state.requests.filter((row) => row.target_email === 'a.pending@synthetic.test')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].request_count, 3)
  assert.deepEqual(backend.state.events.map((event) => event.action), ['requested', 'repeat_request', 'repeat_request'])
})

test('rate limits: 3 per email per hour and 10 per IP per 15 minutes, silently, with keyed hashes only', async () => {
  const backend = seed()
  for (let index = 0; index < 4; index += 1) await submit(backend, 'a.pending@synthetic.test', { 'x-forwarded-for': `192.0.2.${index}` })
  assert.equal(requestFor(backend, 'a.pending@synthetic.test')!.request_count, 3, 'the fourth email hit is dropped')
  for (let index = 0; index < 10; index += 1) await submit(backend, `nobody${index}@synthetic.test`, { 'x-forwarded-for': '203.0.113.50' })
  const blocked = await submit(backend, 'b.pending@synthetic.test', { 'x-forwarded-for': '203.0.113.50' })
  assert.equal(blocked.raw, JSON.stringify({ message: GENERIC_CONFIRMATION }), 'a throttled caller cannot tell')
  assert.equal(requestFor(backend, 'b.pending@synthetic.test'), undefined, 'the eleventh IP hit is dropped')
  assert.ok(blocked.logs.includes('Invite link request throttled.'))
  // Real keys are HMACs: stable, separate per kind, and never contain the raw value.
  const ipKey = hmacThrottleKey('synthetic-secret', 'ip', '203.0.113.50')
  const emailKey = hmacThrottleKey('synthetic-secret', 'email', 'b.pending@synthetic.test')
  assert.equal(ipKey, hmacThrottleKey('synthetic-secret', 'ip', '203.0.113.50'))
  assert.notEqual(hmacThrottleKey('synthetic-secret', 'email', '203.0.113.50'), ipKey.replace(/^ip:/, 'email:'))
  assert.match(ipKey, /^ip:[0-9a-f]{40}$/)
  assert.doesNotMatch(emailKey, /synthetic|pending|@/)
})

test('the client IP is the first forwarded hop (x-real-ip wins)', () => {
  assert.equal(clientIp(inviteRequest({}, { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })), '203.0.113.7')
  assert.equal(clientIp(inviteRequest({}, { 'x-real-ip': '198.51.100.9', 'x-forwarded-for': '203.0.113.7' })), '198.51.100.9')
})

test('only POST is accepted', async () => {
  const result = await call(seed(), undefined, { method: 'GET' })
  assert.equal(result.status, 405)
})

async function seededRequests() {
  const backend = seed()
  let ip = 0
  for (const email of ['a.pending@synthetic.test', 'b.pending@synthetic.test', 'int.pending@synthetic.test', 'client.pending@synthetic.test']) {
    await submit(backend, email, { 'x-forwarded-for': `192.0.2.${++ip}` })
  }
  const ids = Object.fromEntries(backend.state.requests.map((row) => [row.target_email.split('@')[0], row.id])) as Record<string, string>
  return { backend, ids }
}

test('admin actions need a signed-in caller and a valid request id', async () => {
  const { backend, ids } = await seededRequests()
  assert.equal((await call(backend, { action: 'resend', requestId: ids['a.pending'] })).status, 401)
  assert.equal((await call(backend, { action: 'resend', requestId: 'not-a-uuid' }, { actor: SUPER })).status, 400)
  assert.equal((await call(backend, { action: 'dismiss', requestId: '00000000-0000-4000-8000-00000000ffff' }, { actor: SUPER })).status, 404)
})

test('unauthorized: other dealerships, Dealer Members, HGI Reps and Billing Admins outside billing clients get 404 and nothing is sent', async () => {
  const { backend, ids } = await seededRequests()
  const delegates = fakeDelegates()
  const attempts: Array<[string, string]> = [
    [ADMIN_B, ids['a.pending']], [ADMIN_A, ids['b.pending']], [MEMBER_A, ids['a.pending']], [MEMBER_A, ids['b.pending']],
    [BILLING, ids['a.pending']], [BILLING, ids['b.pending']], [BILLING, ids['int.pending']],
    [REP, ids['int.pending']], [REP, ids['a.pending']], [REP, ids['client.pending']],
    [ADMIN_A, ids['int.pending']], [ADMIN_A, ids['client.pending']],
  ]
  for (const [actor, requestId] of attempts) {
    for (const action of ['check', 'resend', 'dismiss']) {
      const result = await call(backend, { action, requestId }, { actor, delegates })
      assert.equal(result.status, 404, `${actor} ${action}`)
      assert.equal(result.body.code, 'not_found')
      assert.doesNotMatch(result.raw, /synthetic\.test/, 'nothing about the request leaks')
    }
  }
  assert.equal(delegates.calls.length, 0)
  assert.ok(backend.state.requests.every((row) => row.status === 'open' && !row.resend_started_by), 'no lock taken, nothing closed')
  assert.ok(backend.state.events.every((event) => event.action === 'requested'), 'nothing logged for refused callers')
})

test('resend goes through the existing resend endpoint for that person, with the caller’s own token', async () => {
  const { backend, ids } = await seededRequests()
  const delegates = fakeDelegates()
  const cases: Array<[string, string, string, Record<string, unknown>, string]> = [
    [ADMIN_A, ids['a.pending'], 'dealerTeam', { action: 'resend', email: 'a.pending@synthetic.test' }, '/api/dealer-user-access?resource=team'],
    [SUPER, ids['b.pending'], 'dealerAccess', { action: 'resend', dealerId: B, email: 'b.pending@synthetic.test' }, `/api/dealer-user-access?dealerId=${B}`],
    [SUPER, ids['int.pending'], 'internalUsers', { action: 'resend', email: 'int.pending@synthetic.test' }, '/api/billing-access-management?resource=internal-users'],
    [SUPER, ids['client.pending'], 'billingAccess', { action: 'resend_client', email: 'client.pending@synthetic.test' }, '/api/billing-access-management'],
  ]
  for (const [actor, requestId, name, body, url] of cases) {
    const result = await call(backend, { action: 'resend', requestId }, { actor, delegates })
    assert.equal(result.status, 200, name)
    assert.equal(result.body.status, 'resolved')
    assert.equal(result.body.notice, 'A new invitation has been sent successfully.')
    const last = delegates.calls.at(-1)!
    assert.deepEqual([last.name, last.body, last.url, last.authorization], [name, body, url, 'Bearer synthetic-token'])
  }
  assert.ok(backend.state.requests.every((row) => row.status === 'resolved'))
  assert.equal(backend.state.events.filter((event) => event.action === 'resent').length, 4)
})

test('a failed resend keeps the request open with the error, can be retried, and is resolved only after success', async () => {
  const { backend, ids } = await seededRequests()
  let fail = true
  const delegates = fakeDelegates(() => fail
    ? { status: 502, body: { error: 'The email service is busy. Try again shortly.', code: 'invitation_delivery_failed' } }
    : { status: 200, body: { notice: 'sent' } })
  const failed = await call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: ADMIN_A, delegates })
  assert.equal(failed.status, 502)
  assert.equal(failed.body.code, 'resend_failed')
  assert.equal(failed.body.retryable, true)
  assert.equal(failed.body.error, INVITE_REQUEST_COPY.resendFailed('The email service is busy. Try again shortly.'))
  const row = requestFor(backend, 'a.pending@synthetic.test')!
  assert.equal(row.status, 'open')
  assert.equal(row.last_error, 'The email service is busy. Try again shortly.')
  fail = false
  const retried = await call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: ADMIN_A, delegates })
  assert.equal(retried.status, 200)
  assert.equal(row.status, 'resolved')
  assert.equal(row.last_error, null)
  assert.deepEqual(backend.state.events.filter((event) => event.request_id === row.id).map((event) => event.action), ['requested', 'resend_failed', 'resent'])
  const again = await call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: ADMIN_A, delegates })
  assert.equal(again.status, 409)
  assert.equal(delegates.calls.length, 2, 'a resolved request is never resent again')
})

test('a resend endpoint that throws is reported as a failure, not a success', async () => {
  const { backend, ids } = await seededRequests()
  const throwing = fakeDelegates()
  throwing.delegates.internalUsers = async () => { throw new Error('boom') }
  const result = await call(backend, { action: 'resend', requestId: ids['int.pending'] }, { actor: SUPER, delegates: throwing })
  assert.equal(result.status, 500)
  assert.equal(requestFor(backend, 'int.pending@synthetic.test')!.status, 'open')
})

test('dismiss closes the request without sending, and keeps the history', async () => {
  const { backend, ids } = await seededRequests()
  const delegates = fakeDelegates()
  const result = await call(backend, { action: 'dismiss', requestId: ids['b.pending'] }, { actor: ADMIN_B, delegates })
  assert.equal(result.status, 200)
  assert.equal(result.body.status, 'dismissed')
  assert.equal(delegates.calls.length, 0)
  assert.equal(requestFor(backend, 'b.pending@synthetic.test')!.status, 'dismissed')
  assert.equal((await call(backend, { action: 'dismiss', requestId: ids['b.pending'] }, { actor: SUPER })).status, 409)
  // A new request afterwards opens a fresh one; the dismissed one stays as history.
  await submit(backend, 'b.pending@synthetic.test', { 'x-forwarded-for': '192.0.2.99' })
  assert.deepEqual(backend.state.requests.filter((row) => row.target_email === 'b.pending@synthetic.test').map((row) => row.status), ['dismissed', 'open'])
})

test('end to end with the real Team Management handler: one invitation email, membership and role unchanged', async () => {
  const { backend, ids } = await seededRequests()
  const team = createDealerTeamBackend([
    { id: ADMIN_A, email: 'a.admin@synthetic.test', dealer: A, role: 'dealer_admin' },
    { id: PENDING_A, email: 'a.pending@synthetic.test', confirmed: false, lastSignIn: null, dealer: A, role: 'dealer_member' },
  ], [{ id: A, company_name: 'Alpha Doors (TEST ONLY)' }])
  const before = JSON.stringify(team.state.tables.dealer_users)
  const delegates = fakeDelegates()
  delegates.delegates.dealerTeam = createDealerTeamHandler(teamDepsFor(team, ADMIN_A))
  const result = await call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: ADMIN_A, delegates })
  assert.equal(result.status, 200, result.raw)
  assert.deepEqual(team.state.emails, ['a.pending@synthetic.test'])
  assert.equal(JSON.stringify(team.state.tables.dealer_users), before)
  assert.equal(team.state.users.length, 2, 'no account created or deleted')
  assert.equal(requestFor(backend, 'a.pending@synthetic.test')!.status, 'resolved')
})

test('the real Team Management handler refusing (another dealership’s person) leaves the request open', async () => {
  const { backend, ids } = await seededRequests()
  const team = createDealerTeamBackend([
    { id: ADMIN_A, email: 'a.admin@synthetic.test', dealer: A, role: 'dealer_admin' },
    { id: PENDING_A, email: 'a.pending@synthetic.test', confirmed: false, lastSignIn: null, dealer: B, role: 'dealer_member' },
  ], [{ id: A, company_name: 'Alpha Doors (TEST ONLY)' }, { id: B, company_name: 'Bravo Doors (TEST ONLY)' }])
  const delegates = fakeDelegates()
  delegates.delegates.dealerTeam = createDealerTeamHandler(teamDepsFor(team, ADMIN_A))
  const result = await call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: ADMIN_A, delegates })
  assert.notEqual(result.status, 200)
  assert.equal(result.body.code, 'resend_failed')
  assert.deepEqual(team.state.emails, [])
  assert.equal(requestFor(backend, 'a.pending@synthetic.test')!.status, 'open')
})

test('routing: one rewrite into an existing function, the function count is unchanged, nothing else is routed', () => {
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: Array<{ source: string; destination: string }> }
  assert.ok(vercel.rewrites.some((rewrite) => rewrite.source === '/api/invite-link-requests' && rewrite.destination === '/api/dealer-user-access?resource=invite-requests'))
  assert.equal(vercel.rewrites.at(-1)!.source, '/(.*)', 'the SPA fallback stays last')
  assert.equal(readdirSync('api').filter((name) => name.endsWith('.ts')).length, 12)
  const source = readFileSync('api/dealer-user-access.ts', 'utf8')
  assert.match(source, /get\('resource'\) === 'invite-requests'\) return handleInviteLinkRequests\(request, response\)/)
})

test('the server code never creates users, changes roles or memberships, or reads a token from a link', () => {
  const source = readFileSync('api/_lib/inviteLinkRequests.ts', 'utf8')
  assert.doesNotMatch(source, /inviteUserByEmail|createUser|deleteUser|updateUserById|generateLink|verifyOtp|setSession|exchangeCode/)
  assert.doesNotMatch(source, /from\('(dealer_users|home_guard_admins|billing_internal_admins|billing_access_managers|billing_account_users)'\)/)
  assert.doesNotMatch(source, /\.(insert|delete|upsert)\(|from\([^)]*\)\s*\.update\(/, 'writes go only through the two reviewed functions')
  assert.deepEqual([...source.matchAll(/admin\.rpc\((\w+)/g)].map((match) => match[1]).filter((name, index, all) => all.indexOf(name) === index), ['SUBMIT_RPC', 'OUTCOME_RPC'])
})

test('a Billing Admin can resend a billing-client request through Billing Access, and only that', async () => {
  const { backend, ids } = await seededRequests()
  const delegates = fakeDelegates()
  const checked = await call(backend, { action: 'check', requestId: ids['client.pending'] }, { actor: BILLING, delegates })
  assert.deepEqual([checked.status, checked.body.status], [200, 'open'])
  const result = await call(backend, { action: 'resend', requestId: ids['client.pending'] }, { actor: BILLING, delegates })
  assert.equal(result.status, 200, result.raw)
  assert.equal(result.body.notice, INVITE_REQUEST_COPY.resentNotice)
  const last = delegates.calls.at(-1)!
  assert.deepEqual([last.name, last.body, last.url, last.authorization], ['billingAccess', { action: 'resend_client', email: 'client.pending@synthetic.test' }, '/api/billing-access-management', 'Bearer synthetic-token'])
  assert.equal(delegates.calls.length, 1)
  assert.equal(requestFor(backend, 'client.pending@synthetic.test')!.status, 'resolved')
})

test('double click: simultaneous resends send one invitation; the others are refused as in progress', async () => {
  const { backend, ids } = await seededRequests()
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const delegates = fakeDelegates(async () => { await gate; return { status: 200, body: { notice: 'sent' } } })
  const first = call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: ADMIN_A, delegates })
  await new Promise((resolve) => setTimeout(resolve, 20))
  const second = await call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: ADMIN_A, delegates })
  const third = await call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: SUPER, delegates })
  const dismiss = await call(backend, { action: 'dismiss', requestId: ids['a.pending'] }, { actor: SUPER, delegates })
  for (const refused of [second, third, dismiss]) {
    assert.equal(refused.status, 409)
    assert.equal(refused.body.code, 'in_progress')
    assert.equal(refused.body.error, INVITE_REQUEST_COPY.inProgress)
  }
  release()
  const done = await first
  assert.equal(done.status, 200)
  assert.equal(done.body.notice, 'A new invitation has been sent successfully.')
  assert.equal(delegates.calls.length, 1, 'exactly one invitation')
  const after = await call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: ADMIN_A, delegates })
  assert.deepEqual([after.status, after.body.code], [409, 'not_open'])
  assert.equal(delegates.calls.length, 1)
})

test('audit: who resent (and who dismissed) and when is logged; resolved only on success', async () => {
  const { backend, ids } = await seededRequests()
  let fail = true
  const delegates = fakeDelegates(() => fail ? { status: 502, body: { error: 'Busy.' } } : { status: 200, body: {} })
  await call(backend, { action: 'resend', requestId: ids['b.pending'] }, { actor: ADMIN_B, delegates })
  const row = requestFor(backend, 'b.pending@synthetic.test')!
  assert.equal(row.status, 'open', 'a failure does not resolve')
  assert.equal(row.resolved_by, null)
  fail = false
  await call(backend, { action: 'resend', requestId: ids['b.pending'] }, { actor: SUPER, delegates })
  assert.deepEqual([row.status, row.resolved_by, row.resolved_by_email], ['resolved', SUPER, 'super@synthetic.test'])
  const log = backend.state.events.filter((event) => event.request_id === row.id && event.action !== 'requested')
  assert.deepEqual(log.map((event) => [event.action, event.actor_user_id, event.actor_email]), [
    ['resend_failed', ADMIN_B, 'b.admin@synthetic.test'], ['resent', SUPER, 'super@synthetic.test']])
  assert.ok(log.every((event) => typeof event.created_at === 'string'))
  await call(backend, { action: 'dismiss', requestId: ids['int.pending'] }, { actor: SUPER, delegates })
  assert.equal(backend.state.events.find((event) => event.action === 'dismissed')!.actor_email, 'super@synthetic.test')
  assert.doesNotMatch(JSON.stringify(backend.state.events), /token|password/i)
})

test('auto-close: a person who finished setup or lost access is closed as no longer pending on view or resend, logged, nothing sent', async () => {
  const { backend, ids } = await seededRequests()
  const delegates = fakeDelegates()
  // Finished setup -> resend closes it instead of erroring.
  backend.state.people.find((person) => person.email === 'a.pending@synthetic.test')!.confirmed = true
  const resend = await call(backend, { action: 'resend', requestId: ids['a.pending'] }, { actor: ADMIN_A, delegates })
  assert.equal(resend.status, 200)
  assert.deepEqual([resend.body.status, resend.body.notice], ['no_longer_pending', INVITE_REQUEST_COPY.noLongerPendingNotice])
  assert.equal(requestFor(backend, 'a.pending@synthetic.test')!.status, 'no_longer_pending')
  // Removed from the dealership -> viewing closes it.
  backend.state.people.find((person) => person.email === 'b.pending@synthetic.test')!.dealer = undefined
  const view = await call(backend, { action: 'check', requestId: ids['b.pending'] }, { actor: ADMIN_B, delegates })
  assert.deepEqual([view.status, view.body.status], [200, 'no_longer_pending'])
  assert.equal(delegates.calls.length, 0, 'no email for people who are no longer pending')
  const closed = backend.state.events.filter((event) => event.action === 'no_longer_pending')
  assert.deepEqual(closed.map((event) => [event.actor_email, event.detail]), [
    ['a.admin@synthetic.test', 'Account setup already completed.'], ['b.admin@synthetic.test', 'Invited access was removed.']])
  // Still pending -> view leaves it open.
  const open = await call(backend, { action: 'check', requestId: ids['int.pending'] }, { actor: SUPER, delegates })
  assert.deepEqual([open.status, open.body.status], [200, 'open'])
  assert.equal(requestFor(backend, 'int.pending@synthetic.test')!.status, 'open')
})

test('auto-close also covers the existing endpoint refusing a person who stopped being pending mid-flight', async () => {
  const { backend, ids } = await seededRequests()
  const delegates = fakeDelegates(() => {
    backend.state.people.find((person) => person.email === 'int.pending@synthetic.test')!.confirmed = true
    return { status: 409, body: { error: 'Only pending invitations can be resent.' } }
  })
  const result = await call(backend, { action: 'resend', requestId: ids['int.pending'] }, { actor: SUPER, delegates })
  assert.deepEqual([result.status, result.body.status], [200, 'no_longer_pending'])
  assert.equal(requestFor(backend, 'int.pending@synthetic.test')!.status, 'no_longer_pending')
  assert.deepEqual(backend.state.events.filter((event) => event.request_id === ids['int.pending']).map((event) => event.action), ['requested', 'resend_failed', 'no_longer_pending'])
})
