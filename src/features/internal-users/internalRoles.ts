// Internal Home Guard Industries roles.
//
// There is no separate "role" column. A person's internal role is the
// combination of three existing membership tables, exactly as the Billing
// Access page already writes them:
//
//   Super Admin        home_guard_admins + billing_internal_admins + billing_access_managers
//   Billing Admin      home_guard_admins + billing_internal_admins
//   HGI Representative home_guard_admins
//
// This module is pure so the server, the database test and the screen all use
// one definition of the roles and one set of safety rules.

export const INTERNAL_ROLES = ['super_admin', 'billing_admin', 'hgi_representative'] as const
export type InternalRole = (typeof INTERNAL_ROLES)[number]

export const DEFAULT_INVITE_ROLE: InternalRole = 'hgi_representative'

export const INTERNAL_ROLE_LABELS: Record<InternalRole, string> = {
  super_admin: 'Super Admin',
  billing_admin: 'Billing Admin',
  hgi_representative: 'HGI Representative',
}

export const INTERNAL_ROLE_SUMMARIES: Record<InternalRole, string> = {
  super_admin: 'Full system access, including billing, settings and managing internal users.',
  billing_admin: 'Billing and the usual Home Guard admin tools. Cannot manage internal users.',
  hgi_representative: 'The usual Home Guard admin tools. No billing administration and no user management.',
}

export type InternalUserStatus = 'active' | 'pending' | 'disabled'

export type InternalMemberships = {
  homeGuardAdmin: boolean
  internalBillingAdmin: boolean
  accessManager: boolean
}

export function isInternalRole(value: unknown): value is InternalRole {
  return typeof value === 'string' && (INTERNAL_ROLES as readonly string[]).includes(value)
}

/** A person is internal only if they are in home_guard_admins. Stray rows elsewhere never grant a role. */
export function roleFromMemberships(memberships: InternalMemberships): InternalRole | null {
  if (!memberships.homeGuardAdmin) return null
  if (memberships.accessManager) return 'super_admin'
  if (memberships.internalBillingAdmin) return 'billing_admin'
  return 'hgi_representative'
}

export function membershipsForRole(role: InternalRole): InternalMemberships {
  return {
    homeGuardAdmin: true,
    internalBillingAdmin: role !== 'hgi_representative',
    accessManager: role === 'super_admin',
  }
}

export type InternalOperation =
  | 'assign'
  | 'change_role'
  | 'revoke'
  | 'disable'
  | 'reactivate'
  | 'resend'
  | 'cancel_invite'

export type InternalGuardCode =
  | 'invalid_role'
  | 'self_change_forbidden'
  | 'duplicate_membership'
  | 'no_internal_access'
  | 'role_unchanged'
  | 'incompatible_portal_role'
  | 'last_usable_super_admin'
  | 'not_pending'
  | 'not_disabled'
  | 'already_disabled'

export type InternalGuardInput = {
  operation: InternalOperation
  actorId: string
  targetId: string
  /** The target's current internal role, or null when they have none. */
  currentRole: InternalRole | null
  currentStatus: InternalUserStatus | null
  /** Role being assigned or changed to. */
  newRole?: unknown
  /** True when the target already holds a dealer or billing-client membership. */
  hasDealerOrBillingClientRole?: boolean
  /** Active Super Admins other than the target (confirmed, signed in at least once, not disabled). */
  otherUsableSuperAdmins: number
}

export type InternalGuardResult = { ok: true } | { ok: false; code: InternalGuardCode; message: string }

export const INTERNAL_GUARD_MESSAGES: Record<InternalGuardCode, string> = {
  invalid_role: 'Choose Super Admin, Billing Admin or HGI Representative.',
  self_change_forbidden: 'You cannot change your own access. Ask another Super Admin.',
  duplicate_membership: 'This person already has internal access. Change their role instead of inviting them again.',
  no_internal_access: 'This person does not have internal Home Guard access.',
  role_unchanged: 'This person already has that role.',
  incompatible_portal_role: 'This account belongs to a dealer or billing client, so it cannot also be internal Home Guard staff.',
  last_usable_super_admin: 'At least one other active Super Admin who has signed in must remain. Add or activate another Super Admin first.',
  not_pending: 'Only pending invitations can be resent or canceled.',
  not_disabled: 'Only disabled accounts can be reactivated.',
  already_disabled: 'This account is already disabled.',
}

function deny(code: InternalGuardCode): InternalGuardResult {
  return { ok: false, code, message: INTERNAL_GUARD_MESSAGES[code] }
}

/**
 * The single rulebook for internal access changes. The database function
 * repeats the same rules, so a bug here cannot grant anything on its own.
 * The caller has already proved the actor is a Super Admin.
 */
export function evaluateInternalAccessChange(input: InternalGuardInput): InternalGuardResult {
  const { operation, actorId, targetId, currentRole, currentStatus } = input
  const isSelf = actorId === targetId

  if (operation === 'assign') {
    if (!isInternalRole(input.newRole)) return deny('invalid_role')
    if (currentRole) return deny('duplicate_membership')
    if (input.hasDealerOrBillingClientRole) return deny('incompatible_portal_role')
    if (isSelf) return deny('self_change_forbidden')
    return { ok: true }
  }

  if (!currentRole) return deny('no_internal_access')
  if (isSelf) return deny('self_change_forbidden')

  if (operation === 'resend') return currentStatus === 'pending' ? { ok: true } : deny('not_pending')
  if (operation === 'reactivate') return currentStatus === 'disabled' ? { ok: true } : deny('not_disabled')
  if (operation === 'cancel_invite' && currentStatus !== 'pending') return deny('not_pending')
  if (operation === 'disable' && currentStatus === 'disabled') return deny('already_disabled')

  if (operation === 'change_role') {
    if (!isInternalRole(input.newRole)) return deny('invalid_role')
    if (input.newRole === currentRole) return deny('role_unchanged')
  }

  const losesSuperAdmin = currentRole === 'super_admin'
    && (operation === 'revoke' || operation === 'disable' || operation === 'cancel_invite'
      || (operation === 'change_role' && input.newRole !== 'super_admin'))
  if (losesSuperAdmin && input.otherUsableSuperAdmins < 1) return deny('last_usable_super_admin')

  return { ok: true }
}

export type InternalUserSummary = { total: number; active: number; pending: number; disabled: number }

export function summarizeInternalUsers(users: ReadonlyArray<{ status: InternalUserStatus }>): InternalUserSummary {
  return {
    total: users.length,
    active: users.filter((user) => user.status === 'active').length,
    pending: users.filter((user) => user.status === 'pending').length,
    disabled: users.filter((user) => user.status === 'disabled').length,
  }
}

export function internalUserStatus(user: { emailConfirmedAt: string | null; bannedUntil: string | null }, now = Date.now()): InternalUserStatus {
  if (user.bannedUntil && Date.parse(user.bannedUntil) > now) return 'disabled'
  return user.emailConfirmedAt ? 'active' : 'pending'
}

/** Mirrors the database rule: confirmed, has signed in, and not disabled. */
export function isUsableSuperAdmin(user: { emailConfirmedAt: string | null; lastSignInAt: string | null; bannedUntil: string | null }, now = Date.now()): boolean {
  return Boolean(user.emailConfirmedAt && user.lastSignInAt) && !(user.bannedUntil && Date.parse(user.bannedUntil) > now)
}
