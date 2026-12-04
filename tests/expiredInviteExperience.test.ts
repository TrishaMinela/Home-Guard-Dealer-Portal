import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createDealerTeamHandler } from '../api/_lib/dealerTeamManagement.ts'
import {
  classifyInviteLinkError,
  HGI_CONTACT_EMAIL,
  HGI_CONTACT_HREF,
  readInviteLinkProblem,
} from '../src/utils/inviteLinkProblem.ts'
import { createDealerTeamBackend, teamDepsFor, teamRequest, teamResponse } from './support/dealerTeamBackend.ts'

// Expired invitation experience. Everything here is synthetic: no real Supabase project, email or person.

const page = readFileSync('src/components/InviteSetupPage.tsx', 'utf8')

test('Supabase expired-link errors are recognised in the hash and in the query', () => {
  const hash = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
  assert.equal(readInviteLinkProblem('', hash), 'expired')
  assert.equal(readInviteLinkProblem('?error=access_denied&error_code=otp_expired', ''), 'expired')
  assert.equal(readInviteLinkProblem('', '#error_code=otp_expired'), 'expired')
  assert.equal(classifyInviteLinkError('', 'Email link is invalid or has expired'), 'expired')
})

test('an explicit already-used answer is its own state, and anything else is invalid', () => {
  assert.equal(readInviteLinkProblem('', '#error=access_denied&error_description=This+link+was+already+used'), 'used')
  assert.equal(readInviteLinkProblem('', '#error=access_denied&error_description=Token+has+already+been+consumed'), 'used')
  assert.equal(readInviteLinkProblem('', '#error=server_error&error_code=unexpected_failure'), 'invalid')
  assert.equal(readInviteLinkProblem('?error=access_denied', ''), 'invalid')
})

test('a normal invitation, a plain visit and a signed-in revisit carry no problem', () => {
  assert.equal(readInviteLinkProblem('', '#access_token=a&refresh_token=b&expires_in=3600&token_type=bearer&type=invite'), null)
  assert.equal(readInviteLinkProblem('?type=invite', ''), null)
  assert.equal(readInviteLinkProblem('', ''), null)
})

test('the remembered status survives a refresh, ignores junk and never beats a real invitation link', () => {
  assert.equal(readInviteLinkProblem('?invite_status=expired', ''), 'expired')
  assert.equal(readInviteLinkProblem('?invite_status=used', ''), 'used')
  assert.equal(readInviteLinkProblem('?invite_status=invalid', ''), 'invalid')
  assert.equal(readInviteLinkProblem('?invite_status=<script>', ''), null)
  assert.equal(readInviteLinkProblem('?invite_status=expired', '#access_token=a&refresh_token=b&type=invite'), null)
})

test('the expired page shows the request copy, one Request New Invitation Link form, and no Contact or Sign In buttons', () => {
  const expired = page.slice(page.indexOf("step === 'expired'"), page.indexOf("step === 'used'"))
  assert.match(expired, /INVITE_REQUEST_COPY\.expiredTitle/)
  assert.match(expired, /INVITE_REQUEST_COPY\.expiredBody/)
  assert.match(expired, /<InviteLinkRequestForm \/>/)
  assert.doesNotMatch(expired, /InviteContactActions|Return to Portal Sign In|Contact Your HGI Representative|mailto:/)
  // The 24-hour sentence only appears behind the off-by-default switch.
  assert.match(expired, /inviteLink24hConfirmed\(import\.meta\.env\) \? ` \$\{INVITE_REQUEST_COPY\.expired24h\}` : ''/)
  assert.doesNotMatch(page, /expire 24 hours/)
})

test('no invitation state sends anyone to Forgot Password, and Request a New Link is gone', () => {
  assert.doesNotMatch(page, /forgot-password|Request a new link|resetPasswordForEmail/i)
  assert.doesNotMatch(readFileSync('src/features/invite-requests/InviteLinkRequestForm.tsx', 'utf8'), /forgot-password|resetPasswordForEmail|signIn|setSession/i)
  assert.match(page, /href="\/">Return to Portal Sign In/)
})

test('Forgot Password stays available separately on sign-in and its own page', () => {
  const login = readFileSync('src/components/LoginPage.tsx', 'utf8')
  const app = readFileSync('src/App.tsx', 'utf8')
  const forgot = readFileSync('src/components/ForgotPasswordPage.tsx', 'utf8')
  const reset = readFileSync('src/components/ResetPasswordPage.tsx', 'utf8')
  assert.match(login, /href="\/auth\/forgot-password"[^>]*>Forgot password\?/)
  assert.match(app, /isForgotPasswordRoute\) return <ForgotPasswordPage/)
  assert.match(forgot, /resetPasswordForEmail/)
  assert.match(reset, /href="\/auth\/forgot-password"/)
})

test('the contact button is the verified HGI address already published on the company site and in the Portal footer', () => {
  assert.equal(HGI_CONTACT_EMAIL, 'getintouch@homeguardindustries.com')
  assert.ok(HGI_CONTACT_HREF.startsWith('mailto:getintouch@homeguardindustries.com'))
  assert.ok(readFileSync('src/components/DoorBuilderAppearancePreview.tsx', 'utf8').includes(HGI_CONTACT_EMAIL))
  assert.match(page, /href=\{HGI_CONTACT_HREF\}>Contact Your HGI Representative/)
})

test('the page still never touches tokens, roles or memberships', () => {
  assert.doesNotMatch(page, /service.role|SUPABASE_SERVICE_ROLE|localStorage\.setItem|\.from\('dealer_users'\)\.(insert|update|delete)/)
  assert.doesNotMatch(page, /\.delete\(|deleteUser|admin\./)
})

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const ADMIN_A = '00000000-0000-4000-8000-0000000000a1'
const PENDING_A = '00000000-0000-4000-8000-0000000000a4'

test('resending after an expired link reuses the same account, role and membership and sends one fresh invitation', async () => {
  const backend = createDealerTeamBackend([
    { id: ADMIN_A, email: 'admin.a@synthetic.test', dealer: A, role: 'dealer_admin' },
    { id: PENDING_A, email: 'pending.a@synthetic.test', confirmed: false, lastSignIn: null, dealer: A, role: 'dealer_admin' },
  ], [{ id: A, company_name: 'Alpha Doors (TEST ONLY)' }])
  const usersBefore = backend.state.users.length
  const membersBefore = backend.state.tables.dealer_users.length
  const out = teamResponse()
  await createDealerTeamHandler(teamDepsFor(backend, ADMIN_A))(teamRequest('POST', { action: 'resend', email: 'pending.a@synthetic.test' }), out.response)
  assert.equal(out.captured.status, 200)
  assert.match(String(out.json().notice), /A new invitation was sent/)
  assert.deepEqual(backend.state.emails, ['pending.a@synthetic.test'])
  assert.equal(backend.state.users.length, usersBefore, 'no second sign-in account')
  assert.equal(backend.state.tables.dealer_users.length, membersBefore, 'no second membership')
  const row = backend.state.tables.dealer_users.find((entry) => entry.user_id === PENDING_A)
  assert.equal(row?.role, 'dealer_admin', 'the assigned role is unchanged')
  const member = (out.json().members as Array<{ email: string; status: string }>).find((entry) => entry.email === 'pending.a@synthetic.test')
  assert.equal(member?.status, 'pending', 'still Pending until account setup finishes')
  assert.equal(backend.state.deletedUsers, 0)
})

test('a member who already finished setup cannot be re-invited, so a used link cannot be revived', async () => {
  const backend = createDealerTeamBackend([
    { id: ADMIN_A, email: 'admin.a@synthetic.test', dealer: A, role: 'dealer_admin' },
    { id: PENDING_A, email: 'done.a@synthetic.test', dealer: A, role: 'dealer_member' },
  ], [{ id: A, company_name: 'Alpha Doors (TEST ONLY)' }])
  const out = teamResponse()
  await createDealerTeamHandler(teamDepsFor(backend, ADMIN_A))(teamRequest('POST', { action: 'resend', email: 'done.a@synthetic.test' }), out.response)
  assert.equal(out.captured.status, 409)
  assert.deepEqual(backend.state.emails, [])
})

test('resend surfaces stay on their existing permission checks (source unchanged)', () => {
  const surfaces: Array<[string, RegExp]> = [
    ['api/dealer-user-access.ts', /authorizeBillingAccessOperator/],
    ['api/_lib/dealerTeamManagement.ts', /manage_dealer_team_member/],
    ['api/_lib/internalUserManagement.ts', /Super Admin/],
    ['api/billing-access-management.ts', /managerOnlyActions/],
  ]
  for (const [file, pattern] of surfaces) assert.match(readFileSync(file, 'utf8'), pattern, file)
})
