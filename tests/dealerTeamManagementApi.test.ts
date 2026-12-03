import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createDealerTeamHandler } from '../api/_lib/dealerTeamManagement.ts'
import { createDealerTeamBackend, teamDepsFor, teamRequest, teamResponse, type FakePerson } from './support/dealerTeamBackend.ts'

// Team Management server: every check here runs against an in-memory fake with synthetic people.
// No real Supabase project, email, or person is involved.

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const C = 'cccccccc-0000-4000-8000-000000000001'
const ADMIN_A = '00000000-0000-4000-8000-0000000000a1'
const ADMIN_A2 = '00000000-0000-4000-8000-0000000000a2'
const MEMBER_A = '00000000-0000-4000-8000-0000000000a3'
const PENDING_A = '00000000-0000-4000-8000-0000000000a4'
const ADMIN_B = '00000000-0000-4000-8000-0000000000b1'
const MEMBER_B = '00000000-0000-4000-8000-0000000000b2'
const ADMIN_C = '00000000-0000-4000-8000-0000000000c1'
const INTERNAL = '00000000-0000-4000-8000-0000000000e1'
const CLIENT = '00000000-0000-4000-8000-0000000000e2'
const FREE = '00000000-0000-4000-8000-0000000000f1'
const FREE_PENDING = '00000000-0000-4000-8000-0000000000f2'

const dealers = [
  { id: A, company_name: 'Alpha Doors (TEST ONLY)' },
  { id: B, company_name: 'Bravo Doors (TEST ONLY)' },
  { id: C, company_name: 'Charlie Doors (TEST ONLY)', is_active: false },
]

function seed(extra: FakePerson[] = []) {
  return createDealerTeamBackend([
    { id: ADMIN_A, email: 'admin.a@synthetic.test', name: 'Avery Alpha', dealer: A, role: 'dealer_admin' },
    { id: ADMIN_A2, email: 'admin2.a@synthetic.test', dealer: A, role: 'dealer_admin' },
    { id: MEMBER_A, email: 'member.a@synthetic.test', dealer: A, role: 'dealer_member' },
    { id: PENDING_A, email: 'pending.a@synthetic.test', confirmed: false, lastSignIn: null, dealer: A, role: 'dealer_member' },
    { id: ADMIN_B, email: 'admin.b@synthetic.test', dealer: B, role: 'dealer_admin' },
    { id: MEMBER_B, email: 'member.b@synthetic.test', dealer: B, role: 'dealer_member' },
    { id: ADMIN_C, email: 'admin.c@synthetic.test', dealer: C, role: 'dealer_admin' },
    { id: INTERNAL, email: 'staff@synthetic.test', internal: true },
    { id: CLIENT, email: 'client@synthetic.test', billingClient: true },
    { id: FREE, email: 'existing@synthetic.test' },
    { id: FREE_PENDING, email: 'waiting@synthetic.test', confirmed: false, lastSignIn: null },
    ...extra,
  ], dealers)
}

async function call(backend: ReturnType<typeof seed>, method: string, body?: unknown, actor: string | null = ADMIN_A, url?: string) {
  const handler = createDealerTeamHandler(teamDepsFor(backend, actor))
  const out = teamResponse()
  await handler(teamRequest(method, body, url), out.response)
  return { status: out.captured.status, body: out.json(), raw: out.captured.body }
}

const membershipOf = (backend: ReturnType<typeof seed>, id: string) => backend.state.tables.dealer_users.filter((row) => row.user_id === id)
const emailsOf = (body: Record<string, any>) => (body.members as Array<{ email: string }>).map((member) => member.email)

test('GET lists only the caller’s own dealership, with role, status, dates and no ids', async () => {
  const backend = seed()
  const { status, body, raw } = await call(backend, 'GET')
  assert.equal(status, 200)
  assert.equal(body.dealer.name, 'Alpha Doors (TEST ONLY)')
  assert.deepEqual(emailsOf(body).sort(), ['admin.a@synthetic.test', 'admin2.a@synthetic.test', 'member.a@synthetic.test', 'pending.a@synthetic.test'])
  const avery = body.members.find((member: { email: string }) => member.email === 'admin.a@synthetic.test')
  assert.deepEqual([avery.name, avery.role, avery.status, avery.isSelf], ['Avery Alpha', 'dealer_admin', 'active', true])
  assert.equal(body.members.find((member: { email: string }) => member.email === 'pending.a@synthetic.test').status, 'pending')
  for (const member of body.members) for (const key of ['email', 'name', 'role', 'status', 'invitedAt', 'addedAt', 'lastActiveAt', 'isSelf', 'isLastActiveAdmin']) assert.ok(key in member, key)
  assert.deepEqual(body.summary, { total: 4, admins: 2, members: 2, pending: 1 })
  assert.deepEqual(body.capabilities, { canChange: true, roles: ['dealer_admin', 'dealer_member'], defaultRole: 'dealer_member' })
  assert.doesNotMatch(raw, /00000000-0000-4000|aaaaaaaa-|bbbbbbbb-/)
  assert.doesNotMatch(raw, /member\.b@|admin\.b@/)
  assert.equal(backend.state.rpcCalls[0].operation, 'preflight')
  assert.equal(backend.state.rpcCalls[0].actor, ADMIN_A)
  assert.equal(backend.state.emails.length, 0)
})

test('1. a Dealer Admin can invite another Dealer Admin (mocked email)', async () => {
  const backend = seed()
  const { status, body } = await call(backend, 'POST', { action: 'invite', email: '  New.Admin@Synthetic.Test ', role: 'dealer_admin' })
  assert.equal(status, 200)
  assert.deepEqual(backend.state.emails, ['new.admin@synthetic.test'])
  const invited = body.members.find((member: { email: string }) => member.email === 'new.admin@synthetic.test')
  assert.deepEqual([invited.role, invited.status], ['dealer_admin', 'pending'])
  assert.match(body.notice, /Invitation sent to new\.admin@synthetic\.test.*Dealer Admin/)
  const add = backend.state.rpcCalls.find((entry) => entry.operation === 'add')
  assert.deepEqual([add?.actor, add?.role, add?.invited], [ADMIN_A, 'dealer_admin', true])
})

test('2. a Dealer Admin can invite a Dealer Member, and Dealer Member is the default', async () => {
  const backend = seed()
  const explicit = await call(backend, 'POST', { action: 'invite', email: 'member.one@synthetic.test', role: 'dealer_member' })
  assert.equal(explicit.status, 200)
  const implicit = await call(backend, 'POST', { action: 'invite', email: 'member.two@synthetic.test' })
  assert.equal(implicit.status, 200)
  for (const email of ['member.one@synthetic.test', 'member.two@synthetic.test']) {
    assert.equal(implicit.body.members.find((member: { email: string }) => member.email === email).role, 'dealer_member', email)
  }
})

test('3. a Dealer Member cannot invite, list or manage anyone, and nothing is sent', async () => {
  const backend = seed()
  for (const body of [undefined, { action: 'invite', email: 'x@synthetic.test', role: 'dealer_member' }, { action: 'change_role', email: 'admin.a@synthetic.test', role: 'dealer_member' }, { action: 'remove', email: 'admin.a@synthetic.test' }]) {
    const response = await call(backend, body ? 'POST' : 'GET', body, MEMBER_A)
    assert.equal(response.status, 403)
    assert.equal(response.body.code, 'permission_denied')
    assert.equal(response.body.members, undefined)
  }
  assert.equal(backend.state.emails.length, 0)
  assert.deepEqual(backend.state.rpcCalls.map((entry) => entry.operation), ['preflight', 'preflight', 'preflight', 'preflight'])
  assert.equal(membershipOf(backend, ADMIN_A)[0].role, 'dealer_admin')
})

test('3b. internal staff, billing clients, people with no dealership, inactive dealerships and signed-out callers are refused', async () => {
  const backend = seed()
  for (const actor of [INTERNAL, CLIENT, FREE]) assert.equal((await call(backend, 'GET', undefined, actor)).status, 403, actor)
  const inactive = await call(backend, 'GET', undefined, ADMIN_C)
  assert.equal(inactive.status, 403)
  assert.equal(inactive.body.code, 'dealer_unavailable')
  assert.equal((await call(backend, 'GET', undefined, null)).status, 401)
  assert.equal(backend.state.emails.length, 0)
})

test('4. internal HGI roles can never be given, by invite or by role change', async () => {
  const backend = seed()
  for (const role of ['super_admin', 'billing_admin', 'hgi_representative', 'member', 'owner', 'service_role', 7]) {
    const invite = await call(backend, 'POST', { action: 'invite', email: 'x@synthetic.test', role })
    assert.equal(invite.status, 400, String(role))
    assert.equal(invite.body.code, 'invalid_role')
    const change = await call(backend, 'POST', { action: 'change_role', email: 'member.a@synthetic.test', role })
    assert.equal(change.status, 400, String(role))
  }
  assert.equal((await call(backend, 'POST', { action: 'change_role', email: 'member.a@synthetic.test' })).status, 400)
  assert.equal(backend.state.emails.length, 0)
  assert.equal(backend.state.rpcCalls.some((entry) => entry.operation !== 'preflight'), false)
  assert.equal(membershipOf(backend, MEMBER_A)[0].role, 'dealer_member')
})

test('5. invited people always land in the caller’s dealership; a dealer id from the browser is refused', async () => {
  const backend = seed()
  for (const [body, url] of [
    [{ action: 'invite', email: 'sneaky@synthetic.test', role: 'dealer_admin', dealerId: B }, undefined],
    [{ action: 'invite', email: 'sneaky@synthetic.test', role: 'dealer_admin', dealer_id: B }, undefined],
    [{ action: 'invite', email: 'sneaky@synthetic.test', role: 'dealer_admin' }, `/api/dealer-user-access?resource=team&dealerId=${B}`],
  ] as const) {
    const response = await call(backend, 'POST', body, ADMIN_A, url)
    assert.equal(response.status, 400)
    assert.equal(response.body.code, 'dealer_id_not_allowed')
  }
  assert.equal((await call(backend, 'GET', undefined, ADMIN_A, `/api/dealer-user-access?resource=team&dealerId=${B}`)).status, 400)
  assert.equal(backend.state.emails.length, 0)
  assert.equal(backend.state.rpcCalls.length, 0)

  const fromB = await call(backend, 'POST', { action: 'invite', email: 'bravo.new@synthetic.test', role: 'dealer_member' }, ADMIN_B)
  assert.equal(fromB.status, 200)
  const created = backend.state.users.find((user) => user.email === 'bravo.new@synthetic.test')!
  assert.deepEqual(membershipOf(backend, created.id).map((row) => row.dealer_id), [B])
  assert.equal(emailsOf((await call(backend, 'GET')).body).includes('bravo.new@synthetic.test'), false)
  for (const entry of backend.state.rpcCalls) assert.equal(Object.keys(entry).some((key) => /dealer/i.test(key)), false)
})

test('6. invitations reuse the existing Supabase invite (HGI template via Personify SMTP) with the same redirect as the Super Admin flow', async () => {
  const backend = seed()
  const invites: Array<{ email: string; redirectTo: string }> = []
  const original = backend.admin.auth.admin.inviteUserByEmail.bind(backend.admin.auth.admin)
  ;(backend.admin.auth.admin as unknown as { inviteUserByEmail: unknown }).inviteUserByEmail = async (email: string, options: { redirectTo: string }) => {
    invites.push({ email, redirectTo: options.redirectTo })
    return original(email, options)
  }
  assert.equal((await call(backend, 'POST', { action: 'invite', email: 'smtp.check@synthetic.test', role: 'dealer_member' })).status, 200)
  assert.deepEqual(invites, [{ email: 'smtp.check@synthetic.test', redirectTo: 'https://portal.example.test/auth/invite' }])
  const team = readFileSync('api/_lib/dealerTeamManagement.ts', 'utf8')
  const superAdmin = readFileSync('api/dealer-user-access.ts', 'utf8')
  for (const source of [team, superAdmin]) {
    assert.match(source, /auth\.admin\.inviteUserByEmail\(email, \{ redirectTo/)
    assert.match(source, /classifyInvitationFailure/)
    assert.match(source, /PORTAL_INVITE_REDIRECT_URL[\s\S]*new URL\('\/auth\/invite', process\.env\.PORTAL_URL\?\.trim\(\) \|\| 'https:\/\/home-guard-dealer-portal\.vercel\.app'\)/)
  }
  assert.doesNotMatch(team, /generateLink|resend\.com|nodemailer|smtp\.|sendMail/i)
})

test('6b. a failed or rate-limited email adds nobody and never claims success', async () => {
  const backend = seed()
  backend.state.inviteError = { status: 429, message: 'email rate limit exceeded' }
  const { status, body } = await call(backend, 'POST', { action: 'invite', email: 'late@synthetic.test', role: 'dealer_member' })
  assert.equal(status, 429)
  assert.equal(body.code, 'invitation_rate_limited')
  assert.equal(body.notice, undefined)
  assert.equal(backend.state.rpcCalls.some((entry) => entry.operation === 'add'), false)
})

test('7. existing accounts get a membership without a duplicate Auth user; pending accounts get a fresh invitation', async () => {
  const backend = seed()
  const confirmed = await call(backend, 'POST', { action: 'invite', email: 'existing@synthetic.test', role: 'dealer_member' })
  assert.equal(confirmed.status, 200)
  assert.match(confirmed.body.notice, /already has a Portal account, so no email was sent/)
  assert.equal(backend.state.emails.length, 0)
  assert.equal(backend.state.users.filter((user) => user.email === 'existing@synthetic.test').length, 1)
  assert.deepEqual(membershipOf(backend, FREE).map((row) => [row.dealer_id, row.role]), [[A, 'dealer_member']])
  assert.equal(backend.state.rpcCalls.find((entry) => entry.operation === 'add')?.invited, false)

  const waiting = await call(backend, 'POST', { action: 'invite', email: 'waiting@synthetic.test', role: 'dealer_admin' })
  assert.equal(waiting.status, 200)
  assert.deepEqual(backend.state.emails, ['waiting@synthetic.test'])
  assert.equal(backend.state.users.filter((user) => user.email === 'waiting@synthetic.test').length, 1)
  assert.match(waiting.body.notice, /new invitation was sent/)
})

test('7b. access is never granted just because an account exists or signs in', async () => {
  const backend = seed()
  // Signing in is a GET with that person's token: they are refused and no membership appears.
  const visit = await call(backend, 'GET', undefined, FREE)
  assert.equal(visit.status, 403)
  assert.deepEqual(membershipOf(backend, FREE), [])
  assert.equal(backend.state.rpcCalls.some((entry) => entry.operation === 'add'), false)
})

test('7c. other dealerships’ people, internal staff and billing clients cannot be added and are never emailed', async () => {
  const backend = seed()
  for (const email of ['member.b@synthetic.test', 'staff@synthetic.test', 'client@synthetic.test']) {
    const response = await call(backend, 'POST', { action: 'invite', email, role: 'dealer_member' })
    assert.equal(response.status, 409, email)
    assert.equal(response.body.code, 'incompatible_portal_role')
  }
  const duplicate = await call(backend, 'POST', { action: 'invite', email: 'member.a@synthetic.test', role: 'dealer_admin' })
  assert.equal(duplicate.status, 409)
  assert.equal(duplicate.body.code, 'already_member')
  assert.equal(backend.state.emails.length, 0)
  assert.deepEqual(membershipOf(backend, MEMBER_B).map((row) => row.dealer_id), [B])
})

test('8. role changes, resend, cancel and removal work for the caller’s own team', async () => {
  const backend = seed()
  const promote = await call(backend, 'POST', { action: 'change_role', email: 'member.a@synthetic.test', role: 'dealer_admin' })
  assert.equal(promote.status, 200)
  assert.match(promote.body.notice, /is now a Dealer Admin/)
  assert.equal(membershipOf(backend, MEMBER_A)[0].role, 'dealer_admin')
  assert.equal((await call(backend, 'POST', { action: 'change_role', email: 'member.a@synthetic.test', role: 'dealer_member' })).status, 200)
  assert.equal(membershipOf(backend, MEMBER_A)[0].role, 'dealer_member')
  assert.equal((await call(backend, 'POST', { action: 'change_role', email: 'member.a@synthetic.test', role: 'dealer_member' })).body.code, 'role_unchanged')

  const resend = await call(backend, 'POST', { action: 'resend', email: 'pending.a@synthetic.test' })
  assert.equal(resend.status, 200)
  assert.deepEqual(backend.state.emails, ['pending.a@synthetic.test'])
  const notPending = await call(backend, 'POST', { action: 'resend', email: 'member.a@synthetic.test' })
  assert.equal(notPending.status, 409)
  assert.equal(backend.state.emails.length, 1)
  assert.equal((await call(backend, 'POST', { action: 'cancel_invite', email: 'member.a@synthetic.test' })).body.code, 'not_pending')

  const cancel = await call(backend, 'POST', { action: 'cancel_invite', email: 'pending.a@synthetic.test' })
  assert.equal(cancel.status, 200)
  assert.deepEqual(membershipOf(backend, PENDING_A), [])
  const remove = await call(backend, 'POST', { action: 'remove', email: 'member.a@synthetic.test' })
  assert.equal(remove.status, 200)
  assert.match(remove.body.notice, /sign-in account was kept/)
  assert.deepEqual(membershipOf(backend, MEMBER_A), [])
  assert.ok(backend.state.users.some((user) => user.id === MEMBER_A))
  assert.equal(backend.state.deletedUsers, 0)
  assert.deepEqual(backend.state.tables.dealer_user_access_audit_log.map((row) => row.action), [
    'team_role_changed_to_admin', 'team_role_changed_to_member', 'team_invite_resent', 'team_invite_canceled', 'team_access_revoked',
  ])
  assert.deepEqual(backend.state.tableWrites, [])
})

test('9. a Dealer Admin cannot see, change, resend or remove another dealership’s users', async () => {
  const backend = seed([{ id: '00000000-0000-4000-8000-0000000000b3', email: 'pending.b@synthetic.test', confirmed: false, lastSignIn: null, dealer: B, role: 'dealer_member' }])
  for (const body of [
    { action: 'change_role', email: 'member.b@synthetic.test', role: 'dealer_admin' },
    { action: 'remove', email: 'admin.b@synthetic.test' },
    { action: 'resend', email: 'pending.b@synthetic.test' },
    { action: 'cancel_invite', email: 'pending.b@synthetic.test' },
  ]) {
    const response = await call(backend, 'POST', body)
    assert.equal(response.status, 404, body.action)
    assert.equal(response.body.code, 'not_a_member')
  }
  assert.equal(backend.state.emails.length, 0)
  assert.deepEqual(backend.state.tables.dealer_users.filter((row) => row.dealer_id === B).map((row) => row.role).sort(), ['dealer_admin', 'dealer_member', 'dealer_member'])
  assert.equal(backend.state.rpcCalls.some((entry) => entry.operation !== 'preflight'), false)
})

test('10. the last active Dealer Admin cannot be demoted or removed', async () => {
  const backend = seed()
  // Bravo has one admin.
  const list = await call(backend, 'GET', undefined, ADMIN_B)
  assert.equal(list.body.members.find((member: { email: string }) => member.email === 'admin.b@synthetic.test').isLastActiveAdmin, true)
  for (const body of [{ action: 'change_role', email: 'admin.b@synthetic.test', role: 'dealer_member' }, { action: 'remove', email: 'admin.b@synthetic.test' }]) {
    const response = await call(backend, 'POST', body, ADMIN_B)
    assert.equal(response.status, 409)
    assert.equal(response.body.code, 'last_active_dealer_admin')
    assert.match(response.body.error, /at least one active Dealer Admin/)
  }
  assert.equal(membershipOf(backend, ADMIN_B)[0].role, 'dealer_admin')
  // Alpha has two: one can step down, then the other is protected.
  assert.equal((await call(backend, 'GET')).body.members.some((member: { isLastActiveAdmin: boolean }) => member.isLastActiveAdmin), false)
  assert.equal((await call(backend, 'POST', { action: 'change_role', email: 'admin2.a@synthetic.test', role: 'dealer_member' })).status, 200)
  assert.equal((await call(backend, 'POST', { action: 'remove', email: 'admin.a@synthetic.test' })).body.code, 'last_active_dealer_admin')
})

test('11. the Super Admin Dealer Details > Access path is unchanged and still requires its own authorization', () => {
  const source = readFileSync('api/dealer-user-access.ts', 'utf8')
  assert.match(source, /searchParams\.get\('resource'\) === 'team'\) return handleDealerTeam\(request, response\)/)
  assert.match(source, /const access = await authorizeBillingAccessOperator\(authorization\)/)
  assert.match(source, /const dealerId = body\.dealerId \?\? parsedUrl\.searchParams\.get\('dealerId'\) \?\? ''/)
  assert.match(source, /admin\.from\('dealer_users'\)\.insert\(\{ user_id: target\.id, dealer_id: dealerId, role: invitedRole \}\)/)
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: Array<{ source: string; destination: string }> }
  const index = vercel.rewrites.findIndex((entry) => entry.source === '/api/dealer-team')
  assert.ok(index >= 0)
  assert.equal(vercel.rewrites[index].destination, '/api/dealer-user-access?resource=team')
  assert.ok(index < vercel.rewrites.findIndex((entry) => entry.source === '/(.*)'))
})

test('12. changes persist: a fresh load after each change returns the saved team', async () => {
  const backend = seed()
  await call(backend, 'POST', { action: 'invite', email: 'persist@synthetic.test', role: 'dealer_admin' })
  await call(backend, 'POST', { action: 'change_role', email: 'member.a@synthetic.test', role: 'dealer_admin' })
  await call(backend, 'POST', { action: 'remove', email: 'admin2.a@synthetic.test' })
  const reload = await call(backend, 'GET')
  const byEmail = Object.fromEntries((reload.body.members as Array<{ email: string; role: string; status: string }>).map((member) => [member.email, `${member.role}/${member.status}`]))
  assert.equal(byEmail['persist@synthetic.test'], 'dealer_admin/pending')
  assert.equal(byEmail['member.a@synthetic.test'], 'dealer_admin/active')
  assert.equal(byEmail['admin2.a@synthetic.test'], undefined)
})

test('before the database update: the team is shown read-only and nothing can be sent', async () => {
  const backend = seed()
  backend.state.rpcMissing = true
  const list = await call(backend, 'GET')
  assert.equal(list.status, 200)
  assert.equal(list.body.capabilities.canChange, false)
  assert.equal(list.body.members.length, 4)
  const memberList = await call(backend, 'GET', undefined, MEMBER_A)
  assert.equal(memberList.status, 403)
  assert.equal((await call(backend, 'GET', undefined, ADMIN_C)).body.code, 'dealer_unavailable')
  const invite = await call(backend, 'POST', { action: 'invite', email: 'x@synthetic.test', role: 'dealer_member' })
  assert.equal(invite.status, 503)
  assert.equal(invite.body.code, 'backend_not_enabled')
  assert.equal(backend.state.emails.length, 0)
  assert.equal(backend.state.tables.dealer_users.length, 7)
})

test('bad input is refused before anything is sent', async () => {
  const backend = seed()
  assert.equal((await call(backend, 'POST', { action: 'invite', email: 'not-an-email' })).body.code, 'invalid_email')
  assert.equal((await call(backend, 'POST', { action: 'delete_everyone', email: 'a@synthetic.test' })).body.code, 'unsupported_action')
  assert.equal((await call(backend, 'POST', '{not json')).status, 400)
  assert.equal((await call(backend, 'DELETE')).status, 405)
  assert.equal(backend.state.emails.length, 0)
})
