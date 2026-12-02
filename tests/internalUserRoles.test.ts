import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_INVITE_ROLE,
  INTERNAL_ROLES,
  evaluateInternalAccessChange,
  internalUserStatus,
  isUsableSuperAdmin,
  membershipsForRole,
  roleFromMemberships,
  summarizeInternalUsers,
  type InternalGuardInput,
} from '../src/features/internal-users/internalRoles.ts'

const base: InternalGuardInput = {
  operation: 'change_role',
  actorId: 'actor',
  targetId: 'target',
  currentRole: 'hgi_representative',
  currentStatus: 'active',
  newRole: 'billing_admin',
  otherUsableSuperAdmins: 1,
}

test('the three roles map onto the existing membership tables and back', () => {
  assert.deepEqual(membershipsForRole('super_admin'), { homeGuardAdmin: true, internalBillingAdmin: true, accessManager: true })
  assert.deepEqual(membershipsForRole('billing_admin'), { homeGuardAdmin: true, internalBillingAdmin: true, accessManager: false })
  assert.deepEqual(membershipsForRole('hgi_representative'), { homeGuardAdmin: true, internalBillingAdmin: false, accessManager: false })
  for (const role of INTERNAL_ROLES) assert.equal(roleFromMemberships(membershipsForRole(role)), role)
})

test('a row outside home_guard_admins never counts as an internal role', () => {
  assert.equal(roleFromMemberships({ homeGuardAdmin: false, internalBillingAdmin: true, accessManager: true }), null)
})

test('new invitations default to HGI Representative, never Super Admin', () => {
  assert.equal(DEFAULT_INVITE_ROLE, 'hgi_representative')
})

test('nobody can change, remove or disable their own access', () => {
  for (const operation of ['change_role', 'revoke', 'disable', 'cancel_invite', 'resend', 'reactivate'] as const) {
    const result = evaluateInternalAccessChange({ ...base, operation, targetId: 'actor', currentStatus: 'pending' })
    assert.equal(result.ok, false, operation)
    if (!result.ok) assert.equal(result.code, 'self_change_forbidden')
  }
  const own = evaluateInternalAccessChange({ ...base, operation: 'assign', targetId: 'actor', currentRole: null, newRole: 'super_admin' })
  assert.equal(own.ok, false)
})

test('inviting a person who already has internal access is a duplicate, not a second membership', () => {
  const result = evaluateInternalAccessChange({ ...base, operation: 'assign', currentRole: 'billing_admin', newRole: 'super_admin' })
  assert.deepEqual(result.ok ? null : result.code, 'duplicate_membership')
})

test('dealer and billing-client accounts cannot become internal staff', () => {
  const result = evaluateInternalAccessChange({ ...base, operation: 'assign', currentRole: null, newRole: 'hgi_representative', hasDealerOrBillingClientRole: true })
  assert.deepEqual(result.ok ? null : result.code, 'incompatible_portal_role')
})

test('only the three known roles are accepted', () => {
  for (const newRole of ['owner', '', undefined, 'dealer_admin', 'Super Admin', null]) {
    const result = evaluateInternalAccessChange({ ...base, operation: 'assign', currentRole: null, newRole })
    assert.deepEqual(result.ok ? null : result.code, 'invalid_role', String(newRole))
  }
})

test('the last usable Super Admin cannot be demoted, removed or disabled', () => {
  for (const operation of ['change_role', 'revoke', 'disable'] as const) {
    const blocked = evaluateInternalAccessChange({ ...base, operation, currentRole: 'super_admin', newRole: 'billing_admin', otherUsableSuperAdmins: 0 })
    assert.deepEqual(blocked.ok ? null : blocked.code, 'last_usable_super_admin', operation)
    const allowed = evaluateInternalAccessChange({ ...base, operation, currentRole: 'super_admin', newRole: 'billing_admin', otherUsableSuperAdmins: 1 })
    assert.equal(allowed.ok, true, operation)
  }
  const pending = evaluateInternalAccessChange({ ...base, operation: 'cancel_invite', currentRole: 'super_admin', currentStatus: 'pending', otherUsableSuperAdmins: 0 })
  assert.deepEqual(pending.ok ? null : pending.code, 'last_usable_super_admin')
})

test('changing a role to the same role, or acting on someone without access, is refused', () => {
  assert.deepEqual(evaluateInternalAccessChange({ ...base, newRole: 'hgi_representative' }).ok, false)
  const none = evaluateInternalAccessChange({ ...base, currentRole: null })
  assert.deepEqual(none.ok ? null : none.code, 'no_internal_access')
})

test('resend and cancel need a pending person; reactivate needs a disabled one', () => {
  assert.equal(evaluateInternalAccessChange({ ...base, operation: 'resend', currentStatus: 'active' }).ok, false)
  assert.equal(evaluateInternalAccessChange({ ...base, operation: 'resend', currentStatus: 'pending' }).ok, true)
  assert.equal(evaluateInternalAccessChange({ ...base, operation: 'cancel_invite', currentStatus: 'active' }).ok, false)
  assert.equal(evaluateInternalAccessChange({ ...base, operation: 'reactivate', currentStatus: 'active' }).ok, false)
  assert.equal(evaluateInternalAccessChange({ ...base, operation: 'reactivate', currentStatus: 'disabled' }).ok, true)
  assert.equal(evaluateInternalAccessChange({ ...base, operation: 'disable', currentStatus: 'disabled' }).ok, false)
})

test('status and summary counts', () => {
  const now = Date.parse('2026-12-02T12:00:00Z')
  assert.equal(internalUserStatus({ emailConfirmedAt: null, bannedUntil: null }, now), 'pending')
  assert.equal(internalUserStatus({ emailConfirmedAt: 'x', bannedUntil: null }, now), 'active')
  assert.equal(internalUserStatus({ emailConfirmedAt: 'x', bannedUntil: '2126-01-01T00:00:00Z' }, now), 'disabled')
  assert.equal(internalUserStatus({ emailConfirmedAt: 'x', bannedUntil: '2020-01-01T00:00:00Z' }, now), 'active')
  assert.deepEqual(summarizeInternalUsers([{ status: 'active' }, { status: 'active' }, { status: 'pending' }, { status: 'disabled' }]), { total: 4, active: 2, pending: 1, disabled: 1 })
  assert.equal(isUsableSuperAdmin({ emailConfirmedAt: 'x', lastSignInAt: null, bannedUntil: null }, now), false)
  assert.equal(isUsableSuperAdmin({ emailConfirmedAt: 'x', lastSignInAt: 'y', bannedUntil: null }, now), true)
})
