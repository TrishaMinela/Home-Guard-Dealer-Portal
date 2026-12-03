// Dealer Team Management (Company Profile > Team Management). Shared by the browser and the server.
// Only the two dealership roles exist here. Internal Home Guard roles are never representable.

export const TEAM_ROLES = ['dealer_admin', 'dealer_member'] as const
export type TeamRole = (typeof TEAM_ROLES)[number]
export const DEFAULT_TEAM_ROLE: TeamRole = 'dealer_member'

export const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  dealer_admin: 'Dealer Admin',
  dealer_member: 'Dealer Member',
}

export const TEAM_ROLE_SUMMARIES: Record<TeamRole, string> = {
  dealer_admin: 'Full access to this dealership, including Company Profile, Branding Studio, Settings and Team Management.',
  dealer_member: 'Dashboard, Leads and Marketing Tools for this dealership. Cannot change settings or manage the team.',
}

export type TeamMemberStatus = 'active' | 'pending' | 'disabled'
export const TEAM_STATUS_LABELS: Record<TeamMemberStatus, string> = { active: 'Active', pending: 'Pending', disabled: 'Disabled' }

export type TeamMember = {
  email: string
  name: string | null
  role: TeamRole
  status: TeamMemberStatus
  invitedAt: string | null
  addedAt: string
  lastActiveAt: string | null
  isSelf: boolean
  /** The only active Dealer Admin left: cannot be demoted or removed (the database enforces this too). */
  isLastActiveAdmin: boolean
}

export type TeamSummary = { total: number; admins: number; members: number; pending: number }

export type TeamAction =
  | { action: 'invite'; email: string; role: TeamRole }
  | { action: 'change_role'; email: string; role: TeamRole }
  | { action: 'resend' | 'cancel_invite' | 'remove'; email: string }

/** Strict: only the two dealership roles. Anything else (super_admin, billing_admin, ...) is null. */
export function isTeamRole(value: unknown): value is TeamRole {
  return value === 'dealer_admin' || value === 'dealer_member'
}

/** Stored roles: `dealer_admin` is an admin; `dealer_member` and the legacy `member` are members. */
export function teamRoleFromStored(role: string | null | undefined): TeamRole {
  return role === 'dealer_admin' ? 'dealer_admin' : 'dealer_member'
}

export function teamMemberStatus(user: { emailConfirmedAt: string | null; bannedUntil: string | null }, now: number): TeamMemberStatus {
  if (user.bannedUntil && Date.parse(user.bannedUntil) > now) return 'disabled'
  return user.emailConfirmedAt ? 'active' : 'pending'
}

/** Same rule as the database: confirmed email, has signed in, not disabled. */
export function isActiveTeamAdmin(user: { role: TeamRole; emailConfirmedAt: string | null; lastSignInAt: string | null; bannedUntil: string | null }, now: number): boolean {
  return user.role === 'dealer_admin'
    && Boolean(user.emailConfirmedAt)
    && Boolean(user.lastSignInAt)
    && !(user.bannedUntil && Date.parse(user.bannedUntil) > now)
}

export function summarizeTeam(members: TeamMember[]): TeamSummary {
  return {
    total: members.length,
    admins: members.filter((member) => member.role === 'dealer_admin').length,
    members: members.filter((member) => member.role === 'dealer_member').length,
    pending: members.filter((member) => member.status === 'pending').length,
  }
}

export type TeamGuardCode =
  | 'permission_denied' | 'dealer_unavailable' | 'invalid_role' | 'invalid_email' | 'unsupported_action'
  | 'dealer_id_not_allowed' | 'target_not_found' | 'not_a_member' | 'target_email_mismatch'
  | 'incompatible_portal_role' | 'already_member' | 'role_unchanged' | 'last_active_dealer_admin' | 'not_pending'
  | 'target_required' | 'target_email_required' | 'unsupported_operation'

export const TEAM_GUARD_MESSAGES: Record<TeamGuardCode, string> = {
  permission_denied: 'Only Dealer Admins can manage this dealership’s team.',
  dealer_unavailable: 'This dealership is unavailable.',
  invalid_role: 'Choose Dealer Admin or Dealer Member.',
  invalid_email: 'Enter a valid email address.',
  unsupported_action: 'That team action is not supported.',
  unsupported_operation: 'That team action is not supported.',
  dealer_id_not_allowed: 'The dealership is set from your own account and cannot be chosen.',
  target_required: 'Choose a team member.',
  target_email_required: 'Choose a team member.',
  target_not_found: 'That person is not on your team.',
  not_a_member: 'That person is not on your team.',
  target_email_mismatch: 'That person is not on your team.',
  incompatible_portal_role: 'This email already has a different Portal account type, so it can’t be added to your team. Contact Home Guard if you need help.',
  already_member: 'This person is already on your team.',
  role_unchanged: 'This person already has that role.',
  last_active_dealer_admin: 'Your dealership needs at least one active Dealer Admin. Make someone else a Dealer Admin first.',
  not_pending: 'Only pending invitations can be resent or canceled.',
}

export const TEAM_GUARD_STATUS: Record<TeamGuardCode, number> = {
  permission_denied: 403,
  dealer_unavailable: 403,
  invalid_role: 400,
  invalid_email: 400,
  unsupported_action: 400,
  unsupported_operation: 400,
  dealer_id_not_allowed: 400,
  target_required: 400,
  target_email_required: 400,
  target_not_found: 404,
  not_a_member: 404,
  target_email_mismatch: 404,
  incompatible_portal_role: 409,
  already_member: 409,
  role_unchanged: 409,
  last_active_dealer_admin: 409,
  not_pending: 409,
}
