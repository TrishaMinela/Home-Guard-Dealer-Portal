import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import {
  DEFAULT_INVITE_ROLE,
  INTERNAL_GUARD_MESSAGES,
  INTERNAL_ROLE_LABELS,
  evaluateInternalAccessChange,
  internalUserStatus,
  isInternalRole,
  isUsableSuperAdmin,
  roleFromMemberships,
  summarizeInternalUsers,
  type InternalGuardCode,
  type InternalOperation,
  type InternalRole,
  type InternalUserStatus,
} from '../../src/features/internal-users/internalRoles.js'
import { authorizeBillingAccessManager, type BillingAccessAuthorization } from './authorizeBillingAccessManager.js'
import { classifyInvitationFailure, type InvitationFailure } from './invitationDelivery.js'

// Internal Home Guard user management. Super Admins only.
//
// Everything sensitive happens here, on the server. The browser only sends its
// own sign-in token. The service-role key is read from the server environment
// and never reaches the browser. Role writes go through one database function,
// manage_internal_user_access (see supabase/proposed/NOT_APPLIED_20261202160000_*),
// which repeats every safety rule below inside a single transaction.

type JsonResponse = ServerResponse<IncomingMessage> & { json?: (value: unknown) => void }

type Action = 'invite' | 'resend' | 'cancel_invite' | 'change_role' | 'disable' | 'reactivate' | 'revoke'
type Body = { action?: Action; email?: string; role?: string }

export type InternalUserRow = {
  email: string
  name: string | null
  role: InternalRole
  status: InternalUserStatus
  invitedAt: string | null
  createdAt: string
  lastActiveAt: string | null
  isSelf: boolean
}

type Feedback = { notice?: string; warning?: string }

export type InternalUsersDeps = {
  authorize: (authorization: string | undefined) => Promise<BillingAccessAuthorization>
  createAdminClient: () => SupabaseClient | null
  inviteRedirectUrl: () => string
  now: () => number
}

const RPC = 'manage_internal_user_access'
const BAN_DURATION = '876000h'
const emailPattern = /^\S+@\S+\.\S+$/

const HTTP_STATUS: Record<InternalGuardCode | 'permission_denied' | 'target_not_found' | 'target_required' | 'target_email_required' | 'unsupported_operation', number> = {
  permission_denied: 403,
  invalid_role: 400,
  target_required: 400,
  target_email_required: 400,
  unsupported_operation: 400,
  target_not_found: 404,
  self_change_forbidden: 409,
  duplicate_membership: 409,
  no_internal_access: 409,
  role_unchanged: 409,
  incompatible_portal_role: 409,
  last_usable_super_admin: 409,
  not_pending: 409,
  not_disabled: 409,
  already_disabled: 409,
}

class HandledError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function sendJson(response: JsonResponse, status: number, value: unknown): void {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'private, no-store, max-age=0')
  if (response.json) response.json(value)
  else response.end(JSON.stringify(value))
}

async function readBody(request: IncomingMessage): Promise<Body> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  if (!chunks.length) return {}
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return parsed && typeof parsed === 'object' ? parsed as Body : {}
  } catch {
    throw new HandledError(400, 'invalid_request', 'The request could not be read.')
  }
}

function inviteRedirectUrlFromEnvironment(): string {
  const configured = process.env.PORTAL_INVITE_REDIRECT_URL?.trim()
  if (configured) return configured
  return new URL('/auth/invite', process.env.PORTAL_URL?.trim() || 'https://home-guard-dealer-portal.vercel.app').toString()
}

function adminClientFromEnvironment(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) return null
  return createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
}

export const defaultInternalUsersDeps: InternalUsersDeps = {
  authorize: authorizeBillingAccessManager,
  createAdminClient: adminClientFromEnvironment,
  inviteRedirectUrl: inviteRedirectUrlFromEnvironment,
  now: () => Date.now(),
}

async function allAuthUsers(admin: SupabaseClient): Promise<User[]> {
  const users: User[] = []
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    users.push(...data.users)
    if (data.users.length < 1000) return users
  }
}

type Membership = { user_id: string; created_at?: string }

async function userIds(admin: SupabaseClient, table: string, withDates = false): Promise<Membership[]> {
  const { data, error } = await admin.from(table).select(withDates ? 'user_id,created_at' : 'user_id')
  if (error) throw error
  return (data ?? []) as unknown as Membership[]
}

type Snapshot = {
  authUsers: User[]
  rows: Array<InternalUserRow & { userId: string; emailConfirmedAt: string | null; bannedUntil: string | null }>
  dealerOrBillingClientIds: Set<string>
}

function displayName(user: User): string | null {
  const metadata = user.user_metadata as Record<string, unknown> | undefined
  for (const key of ['full_name', 'name', 'display_name']) {
    const value = metadata?.[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

async function loadSnapshot(admin: SupabaseClient, actorId: string, now: number): Promise<Snapshot> {
  const [homeGuard, billingAdmins, managers, dealerUsers, billingClients, authUsers] = await Promise.all([
    userIds(admin, 'home_guard_admins', true),
    userIds(admin, 'billing_internal_admins'),
    userIds(admin, 'billing_access_managers'),
    userIds(admin, 'dealer_users'),
    userIds(admin, 'billing_account_users'),
    allAuthUsers(admin),
  ])
  const billingIds = new Set(billingAdmins.map((entry) => entry.user_id))
  const managerIds = new Set(managers.map((entry) => entry.user_id))
  const authById = new Map(authUsers.map((user) => [user.id, user]))
  const rows: Snapshot['rows'] = []
  for (const membership of homeGuard) {
    const user = authById.get(membership.user_id)
    if (!user) continue
    const role = roleFromMemberships({
      homeGuardAdmin: true,
      internalBillingAdmin: billingIds.has(membership.user_id),
      accessManager: managerIds.has(membership.user_id),
    })
    if (!role) continue
    const bannedUntil = (user as User & { banned_until?: string | null }).banned_until ?? null
    rows.push({
      userId: user.id,
      email: user.email ?? '',
      name: displayName(user),
      role,
      status: internalUserStatus({ emailConfirmedAt: user.email_confirmed_at ?? null, bannedUntil }, now),
      invitedAt: user.invited_at ?? null,
      createdAt: membership.created_at ?? user.created_at,
      lastActiveAt: user.last_sign_in_at ?? null,
      isSelf: user.id === actorId,
      emailConfirmedAt: user.email_confirmed_at ?? null,
      bannedUntil,
    })
  }
  rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.email.localeCompare(b.email))
  return {
    authUsers,
    rows,
    dealerOrBillingClientIds: new Set([...dealerUsers, ...billingClients].map((entry) => entry.user_id)),
  }
}

function publicRows(snapshot: Snapshot): InternalUserRow[] {
  return snapshot.rows.map((row) => ({
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.status,
    invitedAt: row.invitedAt,
    createdAt: row.createdAt,
    lastActiveAt: row.lastActiveAt,
    isSelf: row.isSelf,
  }))
}

function isMissingFunction(error: { code?: string; message?: string }): boolean {
  const message = error.message ?? ''
  return error.code === 'PGRST202' || error.code === '42883' || /could not find the function|does not exist/i.test(message)
}

const NOT_ENABLED_MESSAGE = 'Internal user management is built but not switched on in the database yet. A Super Admin has to approve one database update first.'

async function callRpc(
  admin: SupabaseClient,
  args: { actorId: string; targetId: string | null; email: string; operation: InternalOperation | 'preflight'; role?: InternalRole | null; invited?: boolean },
): Promise<void> {
  const { error } = await admin.rpc(RPC, {
    p_actor_user_id: args.actorId,
    p_target_user_id: args.targetId,
    p_target_email: args.email,
    p_operation: args.operation,
    p_role: args.role ?? null,
    p_invited: args.invited ?? false,
  })
  if (!error) return
  if (isMissingFunction(error)) throw new HandledError(503, 'backend_not_enabled', NOT_ENABLED_MESSAGE)
  const code = Object.keys(HTTP_STATUS).find((key) => error.message?.includes(key))
  if (code) {
    const message = code in INTERNAL_GUARD_MESSAGES
      ? INTERNAL_GUARD_MESSAGES[code as InternalGuardCode]
      : code === 'permission_denied' ? 'Super Admin permission is required.' : 'The request was not accepted.'
    throw new HandledError(HTTP_STATUS[code as keyof typeof HTTP_STATUS], code, message)
  }
  throw error
}

type InviteResult = { user: User; failure: null } | { user: null; failure: InvitationFailure }

async function sendFreshInvitation(admin: SupabaseClient, email: string, redirectTo: string, expectedUserId?: string): Promise<InviteResult> {
  const result = await admin.auth.admin.inviteUserByEmail(email, { redirectTo })
  if (result.error || !result.data.user) return { user: null, failure: classifyInvitationFailure(result.error) }
  if (expectedUserId && result.data.user.id !== expectedUserId) {
    return { user: null, failure: classifyInvitationFailure(new Error('Auth user identity mismatch.')) }
  }
  return { user: result.data.user, failure: null }
}

function invitationError(failure: InvitationFailure): HandledError {
  console.error('Internal user invitation delivery failed.', { code: failure.code, status: failure.status })
  return new HandledError(failure.status, failure.code, failure.message)
}

function guardOrThrow(result: ReturnType<typeof evaluateInternalAccessChange>): void {
  if (!result.ok) throw new HandledError(HTTP_STATUS[result.code], result.code, result.message)
}

function otherUsableSuperAdmins(snapshot: Snapshot, targetId: string, now: number): number {
  return snapshot.rows.filter((row) => row.role === 'super_admin' && row.userId !== targetId && isUsableSuperAdmin({
    emailConfirmedAt: row.emailConfirmedAt,
    lastSignInAt: row.lastActiveAt,
    bannedUntil: row.bannedUntil,
  }, now)).length
}

async function runAction(
  admin: SupabaseClient,
  deps: InternalUsersDeps,
  actorId: string,
  body: Body,
): Promise<Feedback> {
  const action = body.action
  if (!action || !['invite', 'resend', 'cancel_invite', 'change_role', 'disable', 'reactivate', 'revoke'].includes(action)) {
    throw new HandledError(400, 'unsupported_action', 'Unsupported internal user action.')
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!emailPattern.test(email)) throw new HandledError(400, 'invalid_email', 'Enter a valid email address.')
  const needsRole = action === 'invite' || action === 'change_role'
  if (needsRole && !isInternalRole(body.role)) {
    throw new HandledError(400, 'invalid_role', INTERNAL_GUARD_MESSAGES.invalid_role)
  }
  const role = needsRole ? body.role as InternalRole : null
  // Prove the caller may do this, and that the database function exists, before
  // anything else happens. In particular, before any invitation email can be sent.
  await callRpc(admin, { actorId, targetId: null, email, operation: 'preflight', role })
  const now = deps.now()
  const snapshot = await loadSnapshot(admin, actorId, now)
  const existingAuthUser = snapshot.authUsers.find((user) => user.email?.toLowerCase() === email)
  const existingRow = existingAuthUser ? snapshot.rows.find((row) => row.userId === existingAuthUser.id) : undefined

  if (action === 'invite') {
    // 1. Business rules against existing accounts and memberships.
    if (existingAuthUser) {
      guardOrThrow(evaluateInternalAccessChange({
        operation: 'assign',
        actorId,
        targetId: existingAuthUser.id,
        currentRole: existingRow?.role ?? null,
        currentStatus: existingRow?.status ?? null,
        newRole: role,
        hasDealerOrBillingClientRole: snapshot.dealerOrBillingClientIds.has(existingAuthUser.id),
        otherUsableSuperAdmins: 0,
      }))
    }
    // 2. Reuse the existing Supabase Auth invitation flow only for people with no account yet.
    let target = existingAuthUser
    let invited = false
    if (!target) {
      const invitation = await sendFreshInvitation(admin, email, deps.inviteRedirectUrl())
      if (invitation.failure) throw invitationError(invitation.failure)
      target = invitation.user
      invited = true
    }
    // 3. Assign the role through the single atomic database function.
    await callRpc(admin, { actorId, targetId: target.id, email, operation: 'assign', role, invited })
    const label = INTERNAL_ROLE_LABELS[role as InternalRole]
    if (invited) return { notice: `Invitation sent to ${email}. They will be a ${label} once they finish setting up their account.` }
    if (target.email_confirmed_at) {
      return { notice: `${email} already has a Portal account, so no email was sent. They now have ${label} access and can sign in as usual.` }
    }
    // Existing account whose earlier invitation was never accepted: send a fresh one.
    const invitation = await sendFreshInvitation(admin, email, deps.inviteRedirectUrl(), target.id)
    if (invitation.failure) {
      console.error('Pending internal user re-invitation failed.', { code: invitation.failure.code, status: invitation.failure.status })
      return { warning: `${label} access was granted, but the invitation email could not be sent. Use Resend invitation shortly.` }
    }
    return { notice: `${label} access was granted and a new invitation was sent to ${email}.` }
  }

  // Every other action needs an existing internal person.
  if (!existingAuthUser || !existingRow) {
    throw new HandledError(409, 'no_internal_access', INTERNAL_GUARD_MESSAGES.no_internal_access)
  }
  const operation = action as Exclude<Action, 'invite'>
  guardOrThrow(evaluateInternalAccessChange({
    operation,
    actorId,
    targetId: existingAuthUser.id,
    currentRole: existingRow.role,
    currentStatus: existingRow.status,
    newRole: role,
    otherUsableSuperAdmins: otherUsableSuperAdmins(snapshot, existingAuthUser.id, now),
  }))
  const base = { actorId, targetId: existingAuthUser.id, email }

  if (operation === 'change_role') {
    await callRpc(admin, { ...base, operation, role })
    return { notice: `${email} is now a ${INTERNAL_ROLE_LABELS[role as InternalRole]}.` }
  }
  if (operation === 'revoke' || operation === 'cancel_invite') {
    await callRpc(admin, { ...base, operation })
    return { notice: operation === 'cancel_invite' ? `The invitation for ${email} was canceled.` : `Internal access was removed from ${email}. Their sign-in account was kept.` }
  }
  if (operation === 'resend') {
    const invitation = await sendFreshInvitation(admin, email, deps.inviteRedirectUrl(), existingAuthUser.id)
    if (invitation.failure) throw invitationError(invitation.failure)
    await callRpc(admin, { ...base, operation })
    return { notice: `A new invitation was sent to ${email}.` }
  }
  if (operation === 'disable' || operation === 'reactivate') {
    await callRpc(admin, { ...base, operation })
    const { error } = await admin.auth.admin.updateUserById(existingAuthUser.id, { ban_duration: operation === 'disable' ? BAN_DURATION : 'none' })
    if (error) {
      console.error('Internal user sign-in state change failed; reverting the audit step.', { operation })
      await callRpc(admin, { ...base, operation: operation === 'disable' ? 'reactivate' : 'disable' }).catch(() => undefined)
      throw new HandledError(502, 'auth_update_failed', 'The account could not be updated by the authentication service. Nothing was changed.')
    }
    return { notice: operation === 'disable' ? `${email} is disabled and can no longer sign in. Their role was kept.` : `${email} is active again with their previous role.` }
  }
  throw new HandledError(400, 'unsupported_action', 'Unsupported internal user action.')
}

export function createInternalUsersHandler(deps: InternalUsersDeps) {
  return async function handleInternalUsers(request: IncomingMessage, response: JsonResponse): Promise<void> {
    if (request.method !== 'GET' && request.method !== 'POST') {
      response.setHeader('Allow', 'GET, POST')
      sendJson(response, 405, { error: 'Method not allowed.' })
      return
    }
    const authorization = Array.isArray(request.headers.authorization) ? request.headers.authorization[0] : request.headers.authorization
    // Only a Super Admin (billing access manager) may even list internal users.
    const access = await deps.authorize(authorization)
    if (!access.authorized) {
      const code = access.status === 401 ? 'authentication_required' : access.status === 403 ? 'permission_denied' : 'authorization_unavailable'
      sendJson(response, access.status, {
        error: access.status === 403 ? 'Super Admin permission is required to manage internal users.' : access.message,
        code,
      })
      return
    }
    const admin = deps.createAdminClient()
    if (!admin) {
      sendJson(response, 500, { error: 'Internal user management is not configured.', code: 'configuration_missing' })
      return
    }
    try {
      let feedback: Feedback = {}
      if (request.method === 'POST') {
        try {
          feedback = await runAction(admin, deps, access.userId, await readBody(request))
        } catch (error) {
          if (error instanceof HandledError) {
            sendJson(response, error.status, { error: error.message, code: error.code })
            return
          }
          throw error
        }
      }
      const snapshot = await loadSnapshot(admin, access.userId, deps.now())
      const users = publicRows(snapshot)
      let canChange = true
      try {
        await callRpc(admin, { actorId: access.userId, targetId: null, email: 'status@check.invalid', operation: 'preflight' })
      } catch (error) {
        if (!(error instanceof HandledError)) throw error
        canChange = false
      }
      sendJson(response, 200, {
        users,
        summary: summarizeInternalUsers(users),
        capabilities: { canChange, defaultRole: DEFAULT_INVITE_ROLE },
        ...feedback,
      })
    } catch (error) {
      console.error('Internal user management operation failed.', { message: error instanceof Error ? error.message : 'unknown' })
      sendJson(response, 500, { error: 'Unable to complete the internal user operation.', code: 'server_failure' })
    }
  }
}

export const handleInternalUsers = createInternalUsersHandler(defaultInternalUsersDeps)
