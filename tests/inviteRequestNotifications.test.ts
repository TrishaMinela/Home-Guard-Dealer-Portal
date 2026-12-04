import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { inviteLink24hConfirmed } from '../src/features/invite-requests/inviteRequestConfig.ts'
import { INVITE_REQUEST_COPY } from '../src/features/invite-requests/inviteRequestCopy.ts'
import {
  inviteRequestIdFromNotification, inviteRequestNotifications, inviteRequestPath, type InviteLinkRequest,
} from '../src/features/invite-requests/inviteRequestNotifications.ts'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const row = (id: string, overrides: Partial<InviteLinkRequest>): InviteLinkRequest => ({
  id, scope: 'dealer', dealer_id: A, target_email: `${id.slice(-4)}@synthetic.test`, target_role: 'dealer_member', status: 'open',
  request_count: 1, first_requested_at: '2026-12-04T15:00:00Z', last_requested_at: '2026-12-04T15:00:00Z',
  last_attempt_at: null, last_error: null, resolved_at: null, dealer: { company_name: 'Alpha Doors (TEST)' }, ...overrides,
})
const rows = [
  row('00000000-0000-4000-8000-000000000001', {}),
  row('00000000-0000-4000-8000-000000000002', { dealer_id: B, dealer: { company_name: 'Bravo Doors (TEST)' } }),
  row('00000000-0000-4000-8000-000000000003', { scope: 'internal', dealer_id: null, dealer: null, target_role: 'hgi_representative' }),
  row('00000000-0000-4000-8000-000000000004', { scope: 'billing_client', dealer_id: null, dealer: null, target_role: 'billing_client' }),
  row('00000000-0000-4000-8000-000000000005', { status: 'resolved', request_count: 3 }),
  row('00000000-0000-4000-8000-000000000006', { status: 'dismissed' }),
]

test('View User opens the record’s own management page', () => {
  const admin = { kind: 'admin' } as const
  assert.equal(inviteRequestPath(rows[0], admin), `/admin/dealers/${A}/access?inviteRequest=${rows[0].id}`)
  assert.equal(inviteRequestPath(rows[2], admin), `/admin/users?inviteRequest=${rows[2].id}`)
  assert.equal(inviteRequestPath(rows[3], admin), `/admin/billing/access?inviteRequest=${rows[3].id}`)
  assert.equal(inviteRequestPath(rows[0], { kind: 'dealer', dealerId: A }), `/company/team?inviteRequest=${rows[0].id}`)
})

test('the dealer bell never lists another dealership’s request, or internal and billing requests', () => {
  const items = inviteRequestNotifications(rows, new Set(), { kind: 'dealer', dealerId: A })
  assert.deepEqual(items.map((item) => item.id), [rows[0].id, rows[4].id, rows[5].id].map((id) => `invite-request-${id}`))
  assert.ok(items.every((item) => item.path.startsWith('/company/team?')))
})

test('unread = open and not yet opened by this admin; resolved and dismissed stay as read history', () => {
  const items = inviteRequestNotifications(rows, new Set([rows[2].id]), { kind: 'admin' })
  assert.equal(items.length, 6)
  assert.deepEqual(items.filter((item) => !item.isRead).map((item) => item.id), [rows[0].id, rows[1].id, rows[3].id].map((id) => `invite-request-${id}`))
  const first = items[0]
  assert.equal(first.type, 'invite_request')
  assert.equal(first.title, INVITE_REQUEST_COPY.notificationTitle)
  assert.equal(first.title, 'New Invitation Link Requested')
  assert.equal(first.message, 'A pending user has requested a new Dealer Portal invitation.')
  assert.equal(first.actionLabel, 'View User')
  assert.ok(items.every((item) => item.message === first.message))
  assert.equal(items[4].occurrenceCount, 3)
  assert.equal(inviteRequestIdFromNotification(first.id), rows[0].id)
  assert.equal(inviteRequestIdFromNotification('lead-1'), null)
})

test('each notification shows email, requested role, dealer/company if applicable, time and status; only open ones are actionable', () => {
  const at = (iso: string) => `T(${iso})`
  const items = inviteRequestNotifications([...rows, row('00000000-0000-4000-8000-000000000007', { status: 'no_longer_pending', resolved_by_email: 'super@synthetic.test', resolved_at: '2026-12-04T16:00:00Z' })], new Set(), { kind: 'admin' }, at)
  assert.deepEqual(items[0].details, [
    { label: 'User email', value: rows[0].target_email },
    { label: 'Requested role', value: 'Dealer Member' },
    { label: 'Dealer / company', value: 'Alpha Doors (TEST)' },
    { label: 'Requested', value: 'T(2026-12-04T15:00:00Z)' },
    { label: 'Request status', value: 'Pending review' },
  ])
  assert.deepEqual(items[2].details.map((field) => field.label), ['User email', 'Requested role', 'Requested', 'Request status'], 'internal: no dealer/company')
  assert.equal(items[2].details[1].value, 'HGI Representative')
  assert.deepEqual(items[6].details.slice(-2), [{ label: 'Request status', value: 'No longer pending' }, { label: 'Handled by', value: 'super@synthetic.test, T(2026-12-04T16:00:00Z)' }])
  assert.deepEqual(items.map((item) => item.inviteRequest.open), [true, true, true, true, false, false, false])
  assert.doesNotMatch(JSON.stringify(items), /token|password|access_token|otp/i)
})

test('the bell offers Resend Invitation (primary), View User and Dismiss inside the drawer, with a client guard', () => {
  const hook = readFileSync('src/features/invite-requests/useInviteLinkRequests.ts', 'utf8')
  assert.match(hook, /key: 'resend', label: COPY\.resend, busyLabel: COPY\.resending, primary: true/)
  assert.match(hook, /key: 'dismiss', label: COPY\.dismiss/)
  assert.match(hook, /inviteRequest\.open \? \[/)
  const launcher = readFileSync('src/components/NotificationLauncher.tsx', 'utf8')
  assert.match(launcher, /if \(inFlight\.current\.has\(notification\.id\)\) return/)
  assert.match(launcher, /disabled=\{Boolean\(busyKey\)\}/)
  assert.equal(INVITE_REQUEST_COPY.resentNotice, 'A new invitation has been sent successfully.')
  assert.deepEqual([INVITE_REQUEST_COPY.resend, INVITE_REQUEST_COPY.viewUser, INVITE_REQUEST_COPY.dismiss], ['Resend Invitation', 'View User', 'Dismiss'])
})

test('the 24-hour sentence switch is off unless VITE_INVITE_LINK_24H_CONFIRMED is exactly "true"', () => {
  assert.equal(inviteLink24hConfirmed({}), false)
  assert.equal(inviteLink24hConfirmed({ VITE_INVITE_LINK_24H_CONFIRMED: 'false' }), false)
  assert.equal(inviteLink24hConfirmed({ VITE_INVITE_LINK_24H_CONFIRMED: '1' }), false)
  assert.equal(inviteLink24hConfirmed({ VITE_INVITE_LINK_24H_CONFIRMED: 'TRUE' }), false)
  assert.equal(inviteLink24hConfirmed({ VITE_INVITE_LINK_24H_CONFIRMED: 'true' }), true)
  assert.doesNotMatch(readFileSync('.env.example', 'utf8').concat(readFileSync('vercel.json', 'utf8')), /VITE_INVITE_LINK_24H_CONFIRMED\s*=\s*true/)
})

test('bells load requests only for Super Admins and Billing Admins (admin console) and Dealer Admins (dealer portal)', () => {
  const adminLayout = readFileSync('src/components/AdminLayout.tsx', 'utf8')
  const portalLayout = readFileSync('src/components/PortalLayout.tsx', 'utf8')
  assert.match(adminLayout, /useInviteLinkRequests\(isBillingAccessManager \|\| isInternalBillingAdmin \? 'admin' : null\)/)
  assert.match(portalLayout, /useInviteLinkRequests\(isAdmin \? 'dealer' : null, dealer\.id\)/)
})

test('every request page shows the request panel', () => {
  for (const file of ['src/pages/InternalUsersPage.tsx', 'src/pages/DealerTeamPage.tsx', 'src/pages/BillingAccessManagementPage.tsx', 'src/pages/DealerDetailPage.tsx']) {
    assert.match(readFileSync(file, 'utf8'), /<InviteLinkRequestPanel /, file)
  }
})
