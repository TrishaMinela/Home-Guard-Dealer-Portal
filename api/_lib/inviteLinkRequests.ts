import { createHmac } from 'node:crypto'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { INVITE_REQUEST_COPY } from '../../src/features/invite-requests/inviteRequestCopy.js'
import type { TeamAuthentication } from './dealerTeamManagement.js'

// Expired-invitation link requests (/api/invite-link-requests, rewritten to
// /api/dealer-user-access?resource=invite-requests so no new serverless function is needed).
//
// submit  (public): records a request for a pending invited person. Always answers 200 with the same
//                   generic confirmation, whatever happened, so it cannot be used to find accounts.
//                   It never creates a user, membership or session.
// check   (signed in): authority + still-pending check when an admin views a request. A person who has
//                   finished setup or lost the invited access is closed as "no longer pending" (logged).
// resend  (signed in): Super Admin; a Dealer Admin of that dealership; or a Billing Admin for billing-client
//                   requests. Takes a server lock (one resend at a time per request, so repeated clicks
//                   send one invitation), runs the EXISTING resend endpoint for that person with the
//                   caller's own token (so that endpoint's own permission checks still apply), and
//                   resolves the request only if it succeeds. Who resent and when is logged.
// dismiss (signed in): same authority; closes the request without sending anything.

type JsonResponse = ServerResponse<IncomingMessage> & { json?: (value: unknown) => void }
export type Delegate = (request: IncomingMessage, response: JsonResponse) => Promise<unknown>

export type InviteRequestRow = {
  id: string
  scope: 'dealer' | 'internal' | 'billing_client'
  dealer_id: string | null
  target_email: string
  status: string
}

export type InviteLinkRequestsDeps = {
  authenticate: (authorization: string | undefined) => Promise<TeamAuthentication>
  createAdminClient: () => SupabaseClient | null
  /** Keyed hash so the throttle table never holds raw IPs or emails. */
  throttleKey: (kind: 'ip' | 'email', value: string) => string | null
  delegates: {
    /** Super Admin > Dealer Details > Access (api/dealer-user-access.ts, no resource). */
    dealerAccess: Delegate
    /** Dealer Admin > Company Profile > Team Management (api/_lib/dealerTeamManagement.ts). */
    dealerTeam: Delegate
    /** Super Admin > User Management (api/_lib/internalUserManagement.ts). */
    internalUsers: Delegate
    /** Super Admin > Billing > Access, billing clients (api/billing-access-management.ts). */
    billingAccess: Delegate
  }
  log: (message: string, detail?: Record<string, unknown>) => void
}

const SUBMIT_RPC = 'submit_invite_link_request'
const OUTCOME_RPC = 'record_invite_link_request_outcome'
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_BODY = 4096

function send(response: JsonResponse, status: number, value: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'private, no-store, max-age=0')
  if (response.json) response.json(value); else response.end(JSON.stringify(value))
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY) return {}
    chunks.push(buffer)
  }
  if (!chunks.length) return {}
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function header(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name]
  return Array.isArray(value) ? value[0] : value
}

/** Vercel sets x-real-ip / x-forwarded-for; the first hop is the client. */
export function clientIp(request: IncomingMessage): string {
  const real = header(request, 'x-real-ip')?.trim()
  if (real) return real
  const forwarded = header(request, 'x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded) return forwarded
  return request.socket?.remoteAddress ?? 'unknown'
}

export const GENERIC_CONFIRMATION = INVITE_REQUEST_COPY.confirmation

function rpcErrorCode(error: { message?: string } | null): string | null {
  const message = error?.message ?? ''
  for (const code of ['permission_denied', 'not_found', 'not_open', 'in_progress', 'not_claimed']) if (message.includes(code)) return code
  return null
}

type Actor = 'super_admin' | 'billing_admin' | 'dealer_admin'
const actors: readonly string[] = ['super_admin', 'billing_admin', 'dealer_admin']

/** Maps a refused check/claim/dismiss to a response. Not found and not allowed look the same. */
function sendRpcRefusal(response: JsonResponse, error: { message?: string; code?: string }, deps: InviteLinkRequestsDeps, failure: string) {
  const code = rpcErrorCode(error)
  if (code === 'permission_denied' || code === 'not_found') return send(response, 404, { error: INVITE_REQUEST_COPY.notFound, code: 'not_found' })
  if (code === 'not_open') return send(response, 409, { error: INVITE_REQUEST_COPY.alreadyHandled, code: 'not_open' })
  if (code === 'in_progress') return send(response, 409, { error: INVITE_REQUEST_COPY.inProgress, code: 'in_progress' })
  deps.log('Invite link request action failed.', { code: error.code ?? 'unknown' })
  return send(response, 500, { error: failure, code: 'action_failed', retryable: true })
}

const noLongerPending = () => ({ status: 'no_longer_pending', notice: INVITE_REQUEST_COPY.noLongerPendingNotice })

type CapturedResponse = { status: number; body: Record<string, unknown> }

/** Calls an existing handler in-process with the caller's own Authorization header. */
async function runDelegate(delegate: Delegate, url: string, authorization: string, body: unknown): Promise<CapturedResponse> {
  const payload = Buffer.from(JSON.stringify(body))
  const request = Object.assign(Readable.from([payload]), {
    method: 'POST', url,
    headers: { authorization, 'content-type': 'application/json', 'content-length': String(payload.length) },
  }) as unknown as IncomingMessage
  let captured = ''
  const headers: Record<string, unknown> = {}
  const response = {
    statusCode: 200,
    setHeader(name: string, value: unknown) { headers[name.toLowerCase()] = value; return this },
    getHeader(name: string) { return headers[name.toLowerCase()] },
    end(chunk?: unknown) { if (chunk !== undefined) captured += String(chunk); return this },
  } as unknown as JsonResponse
  await delegate(request, response)
  let parsed: Record<string, unknown> = {}
  try { parsed = captured ? JSON.parse(captured) as Record<string, unknown> : {} } catch { parsed = {} }
  return { status: response.statusCode, body: parsed }
}

function delegateCall(row: InviteRequestRow, actor: Actor, deps: InviteLinkRequestsDeps) {
  const email = row.target_email
  if (row.scope === 'dealer' && actor === 'dealer_admin') {
    return { delegate: deps.delegates.dealerTeam, url: '/api/dealer-user-access?resource=team', body: { action: 'resend', email } }
  }
  if (row.scope === 'dealer') {
    return { delegate: deps.delegates.dealerAccess, url: `/api/dealer-user-access?dealerId=${encodeURIComponent(row.dealer_id ?? '')}`, body: { action: 'resend', dealerId: row.dealer_id, email } }
  }
  if (row.scope === 'internal') {
    return { delegate: deps.delegates.internalUsers, url: '/api/billing-access-management?resource=internal-users', body: { action: 'resend', email } }
  }
  return { delegate: deps.delegates.billingAccess, url: '/api/billing-access-management', body: { action: 'resend_client', email } }
}

async function handleSubmit(request: IncomingMessage, response: JsonResponse, body: Record<string, unknown>, deps: InviteLinkRequestsDeps) {
  const generic = { message: GENERIC_CONFIRMATION }
  try {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 320) : ''
    const admin = deps.createAdminClient()
    const ipKey = deps.throttleKey('ip', clientIp(request))
    const emailKey = deps.throttleKey('email', email || '(empty)')
    if (!admin || !ipKey || !emailKey) {
      deps.log('Invite link request not recorded: server is not configured.')
    } else {
      const { data, error } = await admin.rpc(SUBMIT_RPC, { p_email: email, p_ip_key: ipKey, p_email_key: emailKey })
      // Outcome is logged without the email; the response never changes.
      if (error) deps.log('Invite link request not recorded.', { code: (error as { code?: string }).code ?? 'unknown' })
      else if (data === 'throttled') deps.log('Invite link request throttled.')
    }
  } catch (error) {
    deps.log('Invite link request failed unexpectedly.', { name: error instanceof Error ? error.name : 'unknown' })
  }
  return send(response, 200, generic)
}

async function handleAdminAction(request: IncomingMessage, response: JsonResponse, body: Record<string, unknown>, deps: InviteLinkRequestsDeps) {
  const action = body.action as 'check' | 'resend' | 'dismiss'
  const requestId = typeof body.requestId === 'string' ? body.requestId : ''
  const authorization = header(request, 'authorization')
  const auth = await deps.authenticate(authorization)
  if (!auth.authenticated) return send(response, auth.status, { error: auth.message, code: auth.status === 401 ? 'authentication_required' : 'authorization_unavailable' })
  if (!uuidPattern.test(requestId)) return send(response, 400, { error: 'A valid request id is required.', code: 'invalid_request' })
  const admin = deps.createAdminClient()
  if (!admin) return send(response, 500, { error: 'Invitation requests are not configured.', code: 'configuration_missing' })
  const outcome = (p_outcome: string, p_detail: string | null = null) =>
    admin.rpc(OUTCOME_RPC, { p_request_id: requestId, p_actor_user_id: auth.userId, p_outcome, p_detail })

  if (action === 'dismiss') {
    const { error } = await outcome('dismissed')
    if (error) return sendRpcRefusal(response, error, deps, 'The request could not be dismissed. Try again.')
    return send(response, 200, { status: 'dismissed', notice: INVITE_REQUEST_COPY.dismissedNotice })
  }

  if (action === 'check') {
    const { data, error } = await outcome('check')
    if (error) return sendRpcRefusal(response, error, deps, 'The request could not be checked. Try again.')
    if (data === 'no_longer_pending') return send(response, 200, noLongerPending())
    if (!actors.includes(String(data))) return send(response, 404, { error: INVITE_REQUEST_COPY.notFound, code: 'not_found' })
    return send(response, 200, { status: 'open' })
  }

  // resend: claim the server lock first. Only one resend per request can run at a time.
  const claim = await outcome('claim')
  if (claim.error) return sendRpcRefusal(response, claim.error, deps, 'The request could not be checked. Try again.')
  if (claim.data === 'no_longer_pending') return send(response, 200, noLongerPending())
  if (!actors.includes(String(claim.data))) return send(response, 404, { error: INVITE_REQUEST_COPY.notFound, code: 'not_found' })
  const actor = claim.data as Actor

  const { data: row, error: loadError } = await admin.from('invite_link_requests')
    .select('id, scope, dealer_id, target_email, status').eq('id', requestId).maybeSingle<InviteRequestRow>()
  if (loadError || !row) {
    await outcome('resend_failed', 'The request could not be loaded.')
    return send(response, 500, { error: INVITE_REQUEST_COPY.resendFailed('The request could not be loaded.'), code: 'resend_failed', retryable: true })
  }

  const call = delegateCall(row, actor, deps)
  let result: CapturedResponse
  try {
    result = await runDelegate(call.delegate, call.url, authorization ?? '', call.body)
  } catch {
    result = { status: 500, body: { error: 'The invitation service did not respond.' } }
  }
  if (result.status === 200) {
    const { error } = await outcome('resent')
    if (error) deps.log('Invitation resent but the request could not be marked resolved.', { code: (error as { code?: string }).code ?? 'unknown' })
    return send(response, 200, { status: 'resolved', notice: INVITE_REQUEST_COPY.resentNotice, resolveRecorded: !error })
  }
  const reason = typeof result.body.error === 'string' && result.body.error ? result.body.error : 'The invitation could not be sent.'
  const failed = await outcome('resend_failed', reason.slice(0, 300))
  if (failed.error) deps.log('Resend failure could not be recorded.')
  // The existing endpoint refuses people who are no longer pending (409). Re-check, and close it if so.
  if (result.status === 409) {
    const recheck = await outcome('check')
    if (!recheck.error && recheck.data === 'no_longer_pending') return send(response, 200, noLongerPending())
  }
  return send(response, result.status >= 400 && result.status < 600 ? result.status : 502, {
    error: INVITE_REQUEST_COPY.resendFailed(reason), code: 'resend_failed', retryable: true,
    upstreamCode: typeof result.body.code === 'string' ? result.body.code : undefined,
  })
}

export function createInviteLinkRequestsHandler(deps: InviteLinkRequestsDeps) {
  return async function handleInviteLinkRequests(request: IncomingMessage, response: JsonResponse) {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST')
      return send(response, 405, { error: 'Method not allowed.' })
    }
    const body = await readBody(request)
    if (body.action === 'check' || body.action === 'resend' || body.action === 'dismiss') return handleAdminAction(request, response, body, deps)
    // Anything else is treated as a public submit, so even malformed calls get the generic answer.
    return handleSubmit(request, response, body, deps)
  }
}

function authenticateFromEnvironment(authorization: string | undefined): Promise<TeamAuthentication> {
  const token = authorization?.match(/^Bearer\s+([^\s]+)$/i)?.[1]
  if (!token) return Promise.resolve({ authenticated: false, status: 401, message: 'Authentication required.' })
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return Promise.resolve({ authenticated: false, status: 500, message: 'Server authentication is not configured.' })
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  return client.auth.getUser(token).then(({ data, error }) => error || !data.user
    ? { authenticated: false as const, status: 401 as const, message: 'Authentication required.' }
    : { authenticated: true as const, userId: data.user.id })
}

function adminClientFromEnvironment(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) return null
  return createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** HMAC with the server-only service-role key; no new secret is needed and raw values are never stored. */
export function hmacThrottleKey(secret: string, kind: 'ip' | 'email', value: string): string {
  return `${kind}:${createHmac('sha256', secret).update(`invite-link-requests:${kind}:${value}`).digest('hex').slice(0, 40)}`
}

function throttleKeyFromEnvironment(kind: 'ip' | 'email', value: string): string | null {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  return secret ? hmacThrottleKey(secret, kind, value) : null
}

export function defaultInviteLinkRequestsDeps(delegates: InviteLinkRequestsDeps['delegates']): InviteLinkRequestsDeps {
  return {
    authenticate: authenticateFromEnvironment,
    createAdminClient: adminClientFromEnvironment,
    throttleKey: throttleKeyFromEnvironment,
    delegates,
    log: (message, detail) => console.warn(message, detail ?? {}),
  }
}
