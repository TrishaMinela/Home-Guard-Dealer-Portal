import { Readable } from 'node:stream'
import type { IncomingMessage } from 'node:http'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Delegate, InviteLinkRequestsDeps } from '../../api/_lib/inviteLinkRequests.ts'

// In-memory stand-in for the proposed invite_link_requests tables and their two service-role functions,
// with synthetic people only. It mirrors supabase/proposed/NOT_APPLIED_20261204200000_invite_link_requests.sql,
// which is itself tested on a throwaway Postgres by scripts/run-invite-link-requests-test.sh.
// Nothing here can reach the network, send email or touch a real database.

export type FakeInvitee = {
  id: string
  email: string
  confirmed?: boolean
  invited?: boolean
  banned?: boolean
  dealer?: string
  dealerRole?: string
  internalRole?: 'super_admin' | 'billing_admin' | 'hgi_representative'
  billingClient?: boolean
}

type Row = Record<string, any>

export function createInviteRequestsBackend(people: FakeInvitee[], dealers: Array<{ id: string; is_active?: boolean }>) {
  const dealerActive = new Map(dealers.map((dealer) => [dealer.id, dealer.is_active ?? true]))
  let seq = 0
  const id = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`
  const state = {
    requests: [] as Row[],
    events: [] as Row[],
    throttle: new Map<string, number>(),
    rpcCalls: [] as Array<{ name: string; args: Row }>,
    submitError: null as null | { code: string; message: string },
    missing: false,
    people,
  }
  const isSuper = (userId: string) => people.some((person) => person.id === userId && person.internalRole === 'super_admin')
  const isDealerAdminOf = (userId: string, dealerId: string | null) => people.some((person) => person.id === userId
    && person.dealer === dealerId && person.dealerRole === 'dealer_admin' && dealerActive.get(person.dealer!) === true)

  function submit(args: Row) {
    const email = String(args.p_email ?? '').trim().toLowerCase()
    if (!args.p_ip_key || !args.p_email_key || String(args.p_ip_key).length < 8 || String(args.p_email_key).length < 8) throw new Error('invalid_keys')
    const ipHits = (state.throttle.get(args.p_ip_key) ?? 0) + 1
    const emailHits = (state.throttle.get(args.p_email_key) ?? 0) + 1
    state.throttle.set(args.p_ip_key, ipHits)
    state.throttle.set(args.p_email_key, emailHits)
    if (ipHits > 10 || emailHits > 3) return 'throttled'
    if (!/^\S+@\S+\.\S+$/.test(email)) return 'ignored'
    const person = people.find((candidate) => candidate.email.toLowerCase() === email)
    if (!person || person.confirmed || person.invited === false || person.banned) return 'ignored'
    let scope: string
    let role: string
    let dealerId: string | null = null
    if (person.dealer && dealerActive.get(person.dealer)) { scope = 'dealer'; role = person.dealerRole ?? 'dealer_member'; dealerId = person.dealer }
    else if (person.internalRole) { scope = 'internal'; role = person.internalRole }
    else if (person.billingClient) { scope = 'billing_client'; role = 'billing_client' }
    else return 'ignored'
    const open = state.requests.find((row) => row.target_user_id === person.id && row.status === 'open')
    if (open) {
      open.request_count += 1
      state.events.push({ request_id: open.id, action: 'repeat_request' })
      return 'deduped'
    }
    const row = { id: id(), target_user_id: person.id, scope, dealer_id: dealerId, target_email: email, target_role: role, status: 'open', request_count: 1, last_error: null, resolved_by: null, resend_started_by: null as string | null }
    state.requests.push(row)
    state.events.push({ request_id: row.id, action: 'requested' })
    return 'created'
  }

  const isBillingAdmin = (userId: string) => people.some((person) => person.id === userId && person.internalRole === 'billing_admin')
  const emailOf = (userId: string) => people.find((person) => person.id === userId)?.email ?? null
  function stillInvited(row: Row) {
    const person = people.find((candidate) => candidate.id === row.target_user_id)
    if (!person || person.confirmed) return { pending: false, detail: 'Account setup already completed.' }
    const has = row.scope === 'dealer' ? person.dealer === row.dealer_id : row.scope === 'internal' ? Boolean(person.internalRole) : Boolean(person.billingClient)
    return has ? { pending: true, detail: '' } : { pending: false, detail: 'Invited access was removed.' }
  }
  function log(row: Row, action: string, actor: string, detail: string | null) {
    state.events.push({ request_id: row.id, action, actor_user_id: actor, actor_email: emailOf(actor), detail, created_at: new Date().toISOString() })
  }

  function outcome(args: Row) {
    if (!['check', 'claim', 'resent', 'resend_failed', 'dismissed'].includes(args.p_outcome)) throw new Error('unsupported_outcome')
    const row = state.requests.find((candidate) => candidate.id === args.p_request_id)
    if (!row) throw new Error('not_found')
    const actorId = args.p_actor_user_id as string
    const actor = isSuper(actorId) ? 'super_admin'
      : row.scope === 'billing_client' && isBillingAdmin(actorId) ? 'billing_admin'
      : row.scope === 'dealer' && isDealerAdminOf(actorId, row.dealer_id) ? 'dealer_admin' : null
    if (!actor) throw new Error('permission_denied')
    if (row.status !== 'open') throw new Error('not_open')
    const lockHeld = row.resend_started_by !== null && row.resend_started_by !== undefined
    if (args.p_outcome === 'resent' || args.p_outcome === 'resend_failed') {
      if (row.resend_started_by !== actorId) throw new Error('not_claimed')
      if (args.p_outcome === 'resent') Object.assign(row, { status: 'resolved', resolved_by: actorId, resolved_by_email: emailOf(actorId), last_error: null })
      else row.last_error = args.p_detail
      row.resend_started_by = null
      log(row, args.p_outcome, actorId, args.p_detail ?? null)
      return 'ok'
    }
    if (args.p_outcome === 'dismissed') {
      if (lockHeld) throw new Error('in_progress')
      Object.assign(row, { status: 'dismissed', resolved_by: actorId, resolved_by_email: emailOf(actorId), last_error: null })
      log(row, 'dismissed', actorId, args.p_detail ?? null)
      return 'ok'
    }
    const invited = stillInvited(row)
    if (!invited.pending) {
      Object.assign(row, { status: 'no_longer_pending', resolved_by: actorId, resolved_by_email: emailOf(actorId), last_error: null, resend_started_by: null })
      log(row, 'no_longer_pending', actorId, invited.detail)
      return 'no_longer_pending'
    }
    if (args.p_outcome === 'check') return actor
    if (lockHeld) throw new Error('in_progress')
    row.resend_started_by = actorId
    return actor
  }

  const admin = {
    async rpc(name: string, args: Row) {
      state.rpcCalls.push({ name, args })
      if (state.missing) return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name}` } }
      if (name === 'submit_invite_link_request' && state.submitError) return { data: null, error: state.submitError }
      try {
        const data = name === 'submit_invite_link_request' ? submit(args) : name === 'record_invite_link_request_outcome' ? outcome(args) : null
        return { data, error: null }
      } catch (error) {
        return { data: null, error: { code: 'P0001', message: (error as Error).message } }
      }
    },
    from(table: string) {
      if (table !== 'invite_link_requests') throw new Error(`unexpected table ${table}`)
      let requestId = ''
      const builder = {
        select() { return builder },
        eq(_column: string, value: string) { requestId = value; return builder },
        async maybeSingle() {
          const row = state.requests.find((candidate) => candidate.id === requestId)
          return { data: row ? { id: row.id, scope: row.scope, dealer_id: row.dealer_id, target_email: row.target_email, status: row.status } : null, error: null }
        },
      }
      return builder
    },
  }
  return { state, admin: admin as unknown as SupabaseClient }
}

export type DelegateCall = { name: string; url: string; authorization: string | undefined; body: Record<string, unknown> }

/** Records which existing resend endpoint was asked, with what, and answers as told. */
export function fakeDelegates(answer: (name: string) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }> = () => ({ status: 200, body: { notice: 'sent' } })) {
  const calls: DelegateCall[] = []
  const make = (name: string): Delegate => async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    calls.push({ name, url: request.url ?? '', authorization: request.headers.authorization as string | undefined, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) })
    const reply = await answer(name)
    response.statusCode = reply.status
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify(reply.body))
  }
  return { calls, delegates: { dealerAccess: make('dealerAccess'), dealerTeam: make('dealerTeam'), internalUsers: make('internalUsers'), billingAccess: make('billingAccess') } }
}

export function inviteDeps(backend: ReturnType<typeof createInviteRequestsBackend>, actorId: string | null, delegates: InviteLinkRequestsDeps['delegates'], logs: string[] = []): InviteLinkRequestsDeps {
  return {
    authenticate: async () => actorId ? { authenticated: true, userId: actorId } : { authenticated: false, status: 401, message: 'Authentication required.' },
    createAdminClient: () => backend.admin,
    throttleKey: (kind, value) => `${kind}:h${Buffer.from(value).toString('hex').split('').reverse().join('').padEnd(12, '0')}`,
    delegates,
    log: (message) => { logs.push(message) },
  }
}

export function inviteRequest(body: unknown, headers: Record<string, string> = {}, method = 'POST'): IncomingMessage {
  const stream = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]) as unknown as IncomingMessage
  stream.method = method
  stream.url = '/api/dealer-user-access?resource=invite-requests'
  stream.headers = { 'x-forwarded-for': '203.0.113.7, 10.0.0.1', ...headers }
  return stream
}
