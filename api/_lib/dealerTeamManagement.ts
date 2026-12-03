import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import {
  DEFAULT_TEAM_ROLE,
  TEAM_GUARD_MESSAGES,
  TEAM_GUARD_STATUS,
  TEAM_ROLES,
  TEAM_ROLE_LABELS,
  isActiveTeamAdmin,
  isTeamRole,
  summarizeTeam,
  teamMemberStatus,
  teamRoleFromStored,
  type TeamGuardCode,
  type TeamMember,
  type TeamRole,
} from '../../src/features/dealer-team/dealerTeam.js'
import { DEALER_UNAVAILABLE_MESSAGE } from '../../src/utils/dealerUnavailable.js'
import { classifyInvitationFailure, type InvitationFailure } from './invitationDelivery.js'

// Company Profile > Team Management. Dealer Admins manage Dealer Admins and Dealer Members
// of their OWN dealership only.
//
// Security model:
//  * The browser sends only its own sign-in token. It never sends (and may not send) a dealer id.
//  * The dealership is decided by the database function manage_dealer_team_member
//    (supabase/proposed/NOT_APPLIED_20261203210000_*), from the caller's single dealer membership.
//    Every write goes through that function, which re-checks every rule in one transaction.
//  * The service-role key stays on the server. It is used for that function, for reading this one
//    dealership's members, and for the existing Supabase invitation email (Personify SMTP template),
//    exactly like the Super Admin Dealer Details > Access flow.
//  * Dealer Admins cannot write dealer_users through PostgREST: the existing RLS has no write policy.

type JsonResponse = ServerResponse<IncomingMessage> & { json?: (value: unknown) => void }
type Body = { action?: unknown; email?: unknown; role?: unknown; dealerId?: unknown; dealer_id?: unknown }
type Feedback = { notice?: string; warning?: string }

export type TeamAuthentication =
  | { authenticated: true; userId: string }
  | { authenticated: false; status: 401 | 500; message: string }

export type DealerTeamDeps = {
  authenticate: (authorization: string | undefined) => Promise<TeamAuthentication>
  createAdminClient: () => SupabaseClient | null
  inviteRedirectUrl: () => string
  now: () => number
}

const RPC = 'manage_dealer_team_member'
const emailPattern = /^\S+@\S+\.\S+$/
const ACTIONS = ['invite', 'resend', 'cancel_invite', 'change_role', 'remove'] as const
type Action = (typeof ACTIONS)[number]

class HandledError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function guard(code: TeamGuardCode): HandledError {
  const message = code === 'dealer_unavailable' ? DEALER_UNAVAILABLE_MESSAGE : TEAM_GUARD_MESSAGES[code]
  return new HandledError(TEAM_GUARD_STATUS[code], code, message)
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
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Body : {}
  } catch {
    throw new HandledError(400, 'invalid_request', 'The request could not be read.')
  }
}

function bearerToken(authorization: string | undefined): string | null {
  return authorization?.match(/^Bearer\s+([^\s]+)$/i)?.[1] ?? null
}

async function authenticateFromEnvironment(authorization: string | undefined): Promise<TeamAuthentication> {
  const token = bearerToken(authorization)
  if (!token) return { authenticated: false, status: 401, message: 'Authentication required.' }
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return { authenticated: false, status: 500, message: 'Server authentication is not configured.' }
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data.user) return { authenticated: false, status: 401, message: 'Authentication required.' }
  return { authenticated: true, userId: data.user.id }
}

function adminClientFromEnvironment(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) return null
  return createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** Same redirect as the Super Admin dealer invite (api/dealer-user-access.ts), so the same /auth/invite setup page opens. */
function inviteRedirectUrlFromEnvironment(): string {
  const configured = process.env.PORTAL_INVITE_REDIRECT_URL?.trim()
  if (configured) return configured
  return new URL('/auth/invite', process.env.PORTAL_URL?.trim() || 'https://home-guard-dealer-portal.vercel.app').toString()
}

export const defaultDealerTeamDeps: DealerTeamDeps = {
  authenticate: authenticateFromEnvironment,
  createAdminClient: adminClientFromEnvironment,
  inviteRedirectUrl: inviteRedirectUrlFromEnvironment,
  now: () => Date.now(),
}

function isMissingFunction(error: { code?: string; message?: string }): boolean {
  return error.code === 'PGRST202' || error.code === '42883' || /could not find the function|function .* does not exist/i.test(error.message ?? '')
}

const NOT_ENABLED_MESSAGE = 'Team Management is built but not switched on in the database yet. Home Guard has to approve one database update first. You can still see your team.'

type RpcArgs = { actorId: string; operation: 'preflight' | 'add' | 'change_role' | 'remove' | 'cancel_invite' | 'resend'; targetId?: string | null; email?: string | null; role?: TeamRole | null; invited?: boolean }

class BackendNotEnabled extends Error {}

/** The one door to dealer_users writes. Returns the caller's own dealer id, decided by the database. */
async function callRpc(admin: SupabaseClient, args: RpcArgs): Promise<string> {
  const { data, error } = await admin.rpc(RPC, {
    p_actor_user_id: args.actorId,
    p_operation: args.operation,
    p_target_user_id: args.targetId ?? null,
    p_target_email: args.email ?? null,
    p_role: args.role ?? null,
    p_invited: args.invited ?? false,
  })
  if (error) {
    if (isMissingFunction(error)) throw new BackendNotEnabled(NOT_ENABLED_MESSAGE)
    const code = (Object.keys(TEAM_GUARD_STATUS) as TeamGuardCode[]).find((key) => error.message?.includes(key))
    if (code) throw guard(code)
    throw error
  }
  if (typeof data !== 'string') throw new Error('Team function returned no dealership.')
  return data
}

async function hasRow(admin: SupabaseClient, table: string, userId: string): Promise<boolean> {
  const { data, error } = await admin.from(table).select('user_id').eq('user_id', userId).limit(1)
  if (error) throw error
  return (data ?? []).length > 0
}

/**
 * Read-only stand-in used ONLY while the database function is not installed yet, so a Dealer Admin
 * can still see the team. Same caller rules as the function. Never used to authorize a change.
 */
async function resolveDealerReadOnly(admin: SupabaseClient, actorId: string): Promise<string> {
  const [internal, billing, managers, clients] = await Promise.all([
    hasRow(admin, 'home_guard_admins', actorId),
    hasRow(admin, 'billing_internal_admins', actorId),
    hasRow(admin, 'billing_access_managers', actorId),
    hasRow(admin, 'billing_account_users', actorId),
  ])
  if (internal || billing || managers || clients) throw guard('permission_denied')
  const { data, error } = await admin.from('dealer_users').select('dealer_id,role').eq('user_id', actorId)
  if (error) throw error
  const rows = (data ?? []) as Array<{ dealer_id: string; role: string }>
  if (rows.length !== 1 || rows[0].role !== 'dealer_admin') throw guard('permission_denied')
  const { data: dealer, error: dealerError } = await admin.from('dealers').select('id,is_active').eq('id', rows[0].dealer_id).maybeSingle()
  if (dealerError) throw dealerError
  if (!dealer) throw guard('permission_denied')
  if ((dealer as { is_active?: boolean }).is_active !== true) throw guard('dealer_unavailable')
  return rows[0].dealer_id
}

type MemberRecord = TeamMember & { userId: string; emailConfirmedAt: string | null; lastSignInAt: string | null; bannedUntil: string | null }

function displayName(user: User): string | null {
  const metadata = user.user_metadata as Record<string, unknown> | undefined
  for (const key of ['full_name', 'name', 'display_name']) {
    const value = metadata?.[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

async function loadTeam(admin: SupabaseClient, dealerId: string, actorId: string, now: number): Promise<{ dealerName: string; members: MemberRecord[] }> {
  const [{ data: memberships, error }, { data: dealer, error: dealerError }] = await Promise.all([
    admin.from('dealer_users').select('user_id,role,created_at').eq('dealer_id', dealerId).order('created_at'),
    admin.from('dealers').select('company_name').eq('id', dealerId).maybeSingle(),
  ])
  if (error) throw error
  if (dealerError) throw dealerError
  const rows = (memberships ?? []) as Array<{ user_id: string; role: string; created_at: string }>
  const users = await Promise.all(rows.map(async (row) => {
    const { data, error: userError } = await admin.auth.admin.getUserById(row.user_id)
    if (userError) throw userError
    return data.user
  }))
  const members: MemberRecord[] = []
  rows.forEach((row, index) => {
    const user = users[index]
    if (!user) return
    const bannedUntil = (user as User & { banned_until?: string | null }).banned_until ?? null
    const role = teamRoleFromStored(row.role)
    members.push({
      userId: user.id,
      email: user.email ?? '',
      name: displayName(user),
      role,
      status: teamMemberStatus({ emailConfirmedAt: user.email_confirmed_at ?? null, bannedUntil }, now),
      invitedAt: user.invited_at ?? null,
      addedAt: row.created_at,
      lastActiveAt: user.last_sign_in_at ?? null,
      isSelf: user.id === actorId,
      isLastActiveAdmin: false,
      emailConfirmedAt: user.email_confirmed_at ?? null,
      lastSignInAt: user.last_sign_in_at ?? null,
      bannedUntil,
    })
  })
  const activeAdmins = members.filter((member) => isActiveTeamAdmin(member, now))
  if (activeAdmins.length === 1) activeAdmins[0].isLastActiveAdmin = true
  return { dealerName: (dealer as { company_name?: string } | null)?.company_name ?? '', members }
}

function publicMember(member: MemberRecord): TeamMember {
  return {
    email: member.email,
    name: member.name,
    role: member.role,
    status: member.status,
    invitedAt: member.invitedAt,
    addedAt: member.addedAt,
    lastActiveAt: member.lastActiveAt,
    isSelf: member.isSelf,
    isLastActiveAdmin: member.isLastActiveAdmin,
  }
}

async function findAuthUserByEmail(admin: SupabaseClient, email: string): Promise<User | null> {
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const match = data.users.find((user) => user.email?.toLowerCase() === email)
    if (match) return match
    if (data.users.length < 1000) return null
  }
}

/** Mirrors the database's "add" rules so ineligible people are refused BEFORE any email is sent. */
async function assertAddable(admin: SupabaseClient, dealerId: string, userId: string): Promise<void> {
  const [internal, billing, managers, clients] = await Promise.all([
    hasRow(admin, 'home_guard_admins', userId),
    hasRow(admin, 'billing_internal_admins', userId),
    hasRow(admin, 'billing_access_managers', userId),
    hasRow(admin, 'billing_account_users', userId),
  ])
  const { data, error } = await admin.from('dealer_users').select('dealer_id').eq('user_id', userId)
  if (error) throw error
  const dealerIds = ((data ?? []) as Array<{ dealer_id: string }>).map((row) => row.dealer_id)
  if (internal || billing || managers || clients || dealerIds.some((id) => id !== dealerId)) throw guard('incompatible_portal_role')
  if (dealerIds.includes(dealerId)) throw guard('already_member')
}

type InviteResult = { user: User; failure: null } | { user: null; failure: InvitationFailure }

/** The existing Supabase invitation (HGI-branded template, sent through Personify SMTP). Unchanged. */
async function sendInvitation(admin: SupabaseClient, email: string, redirectTo: string, expectedUserId?: string): Promise<InviteResult> {
  const result = await admin.auth.admin.inviteUserByEmail(email, { redirectTo })
  if (result.error || !result.data.user) return { user: null, failure: classifyInvitationFailure(result.error) }
  if (expectedUserId && result.data.user.id !== expectedUserId) {
    return { user: null, failure: classifyInvitationFailure(new Error('Auth user identity mismatch.')) }
  }
  return { user: result.data.user, failure: null }
}

function invitationError(failure: InvitationFailure): HandledError {
  console.error('Dealer team invitation delivery failed.', { code: failure.code, status: failure.status })
  return new HandledError(failure.status, failure.code, failure.message)
}

async function runAction(admin: SupabaseClient, deps: DealerTeamDeps, actorId: string, dealerId: string, body: Body): Promise<Feedback> {
  const action = body.action as Action
  if (!ACTIONS.includes(action)) throw guard('unsupported_action')
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!emailPattern.test(email)) throw guard('invalid_email')

  if (action === 'invite') {
    // Default is Dealer Member. Anything other than the two dealership roles is refused.
    const role: TeamRole | null = body.role === undefined || body.role === null || body.role === '' ? DEFAULT_TEAM_ROLE : isTeamRole(body.role) ? body.role : null
    if (!role) throw guard('invalid_role')
    let target = await findAuthUserByEmail(admin, email)
    if (target) await assertAddable(admin, dealerId, target.id)
    let invited = false
    if (!target) {
      const invitation = await sendInvitation(admin, email, deps.inviteRedirectUrl())
      if (invitation.failure) throw invitationError(invitation.failure)
      target = invitation.user
      invited = true
    }
    await callRpc(admin, { actorId, operation: 'add', targetId: target.id, email, role, invited })
    const label = TEAM_ROLE_LABELS[role]
    if (invited) return { notice: `Invitation sent to ${email}. They will join as a ${label} after they set up their account.` }
    if (target.email_confirmed_at) return { notice: `${email} already has a Portal account, so no email was sent. They now have ${label} access and can sign in as usual.` }
    const again = await sendInvitation(admin, email, deps.inviteRedirectUrl(), target.id)
    if (again.failure) {
      console.error('Pending dealer team re-invitation failed.', { code: again.failure.code, status: again.failure.status })
      return { warning: `${label} access was added, but the invitation email could not be sent. Use Resend shortly.` }
    }
    return { notice: `${label} access was added and a new invitation was sent to ${email}.` }
  }

  // Every other action is about someone already on THIS dealership's team.
  const team = await loadTeam(admin, dealerId, actorId, deps.now())
  const member = team.members.find((entry) => entry.email.toLowerCase() === email)
  if (!member) throw guard('not_a_member')
  const base = { actorId, targetId: member.userId, email }

  if (action === 'change_role') {
    if (!isTeamRole(body.role)) throw guard('invalid_role')
    await callRpc(admin, { ...base, operation: 'change_role', role: body.role })
    return { notice: `${email} is now a ${TEAM_ROLE_LABELS[body.role]}.` }
  }
  if (action === 'remove' || action === 'cancel_invite') {
    await callRpc(admin, { ...base, operation: action })
    return { notice: action === 'cancel_invite'
      ? `The invitation for ${email} was canceled.`
      : `${email} no longer has access to this dealership. Their sign-in account was kept.` }
  }
  // resend: only pending people; the database re-checks before it records the resend.
  if (member.emailConfirmedAt) throw guard('not_pending')
  const invitation = await sendInvitation(admin, email, deps.inviteRedirectUrl(), member.userId)
  if (invitation.failure) throw invitationError(invitation.failure)
  await callRpc(admin, { ...base, operation: 'resend' })
  return { notice: `A new invitation was sent to ${email}.` }
}

export function createDealerTeamHandler(deps: DealerTeamDeps) {
  return async function handleDealerTeam(request: IncomingMessage, response: JsonResponse): Promise<void> {
    if (request.method !== 'GET' && request.method !== 'POST') {
      response.setHeader('Allow', 'GET, POST')
      sendJson(response, 405, { error: 'Method not allowed.' })
      return
    }
    try {
      const url = new URL(request.url ?? '/', 'https://portal.local')
      const body = request.method === 'POST' ? await readBody(request) : {}
      // The dealership always comes from the caller's own membership. A dealer id from the browser is refused outright.
      if (url.searchParams.has('dealerId') || url.searchParams.has('dealer_id') || 'dealerId' in body || 'dealer_id' in body) throw guard('dealer_id_not_allowed')

      const authorization = Array.isArray(request.headers.authorization) ? request.headers.authorization[0] : request.headers.authorization
      const auth = await deps.authenticate(authorization)
      if (!auth.authenticated) {
        sendJson(response, auth.status, { error: auth.message, code: auth.status === 401 ? 'authentication_required' : 'configuration_missing' })
        return
      }
      const admin = deps.createAdminClient()
      if (!admin) {
        sendJson(response, 500, { error: 'Team Management is not configured.', code: 'configuration_missing' })
        return
      }

      let canChange = true
      let dealerId: string
      try {
        dealerId = await callRpc(admin, { actorId: auth.userId, operation: 'preflight' })
      } catch (error) {
        if (!(error instanceof BackendNotEnabled)) throw error
        canChange = false
        dealerId = await resolveDealerReadOnly(admin, auth.userId)
      }

      let feedback: Feedback = {}
      if (request.method === 'POST') {
        if (!canChange) throw new HandledError(503, 'backend_not_enabled', NOT_ENABLED_MESSAGE)
        feedback = await runAction(admin, deps, auth.userId, dealerId, body)
      }

      const team = await loadTeam(admin, dealerId, auth.userId, deps.now())
      const members = team.members.map(publicMember)
      sendJson(response, 200, {
        dealer: { name: team.dealerName },
        members,
        summary: summarizeTeam(members),
        capabilities: { canChange, roles: TEAM_ROLES, defaultRole: DEFAULT_TEAM_ROLE },
        ...feedback,
      })
    } catch (error) {
      if (error instanceof HandledError) {
        sendJson(response, error.status, { error: error.message, code: error.code })
        return
      }
      console.error('Dealer team management failed.', { message: error instanceof Error ? error.message : 'unknown' })
      sendJson(response, 500, { error: 'Unable to complete the team operation.', code: 'server_failure' })
    }
  }
}

export const handleDealerTeam = createDealerTeamHandler(defaultDealerTeamDeps)
