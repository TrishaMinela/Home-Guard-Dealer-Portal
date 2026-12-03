import { Readable } from 'node:stream'
import type { IncomingMessage } from 'node:http'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { DealerTeamDeps } from '../../api/_lib/dealerTeamManagement.ts'

// In-memory stand-in for Supabase for Team Management, with synthetic people only.
// Nothing here can reach the network, send email or touch a real database.
// manage_dealer_team_member below mirrors the proposed SQL function; the SQL itself is
// tested on a throwaway Postgres by scripts/run-dealer-team-management-test.sh.

export const NOW = Date.parse('2026-12-03T17:00:00Z')

export type FakePerson = {
  id: string
  email: string
  confirmed?: boolean
  lastSignIn?: string | null
  bannedUntil?: string | null
  name?: string
  dealer?: string
  role?: string
  internal?: boolean
  billingClient?: boolean
}

type Row = Record<string, unknown>
export type TeamRpcCall = { operation: string; actor: string; target: string | null; role: string | null; invited: boolean; email: string | null }

export function createDealerTeamBackend(people: FakePerson[], dealers: Array<{ id: string; company_name: string; is_active?: boolean }>) {
  let tick = 0
  const stamp = () => new Date(Date.UTC(2026, 5, 1, 0, tick++)).toISOString()
  const users = people.map((person) => ({
    id: person.id, email: person.email, confirmed: person.confirmed ?? true,
    lastSignIn: person.lastSignIn === undefined ? '2026-12-01T10:00:00Z' : person.lastSignIn,
    bannedUntil: person.bannedUntil ?? null, name: person.name,
  }))
  const tables: Record<string, Row[]> = {
    dealers: dealers.map((dealer) => ({ is_active: true, ...dealer })),
    dealer_users: people.filter((person) => person.dealer).map((person) => ({ user_id: person.id, dealer_id: person.dealer, role: person.role ?? 'dealer_member', created_at: stamp() })),
    home_guard_admins: people.filter((person) => person.internal).map((person) => ({ user_id: person.id })),
    billing_internal_admins: [],
    billing_access_managers: [],
    billing_account_users: people.filter((person) => person.billingClient).map((person) => ({ user_id: person.id })),
    dealer_user_access_audit_log: [],
  }
  const state = {
    emails: [] as string[],
    rpcCalls: [] as TeamRpcCall[],
    rpcMissing: false,
    inviteError: null as null | { status?: number; code?: string; message: string },
    deletedUsers: 0,
    tableWrites: [] as string[],
    users, tables,
  }

  const authUser = (user: typeof users[number]) => ({
    id: user.id, email: user.email,
    email_confirmed_at: user.confirmed ? '2026-11-01T00:00:00Z' : null,
    last_sign_in_at: user.lastSignIn, banned_until: user.bannedUntil,
    invited_at: user.confirmed ? null : '2026-12-02T20:30:00Z', created_at: '2026-10-01T00:00:00Z',
    user_metadata: user.name ? { full_name: user.name } : {},
  })
  const active = (id: string) => {
    const user = users.find((entry) => entry.id === id)
    return Boolean(user && user.confirmed && user.lastSignIn && !(user.bannedUntil && Date.parse(user.bannedUntil) > NOW))
  }
  const has = (table: string, id: string) => tables[table].some((row) => row.user_id === id)
  const fail = (message: string) => ({ data: null, error: { message, code: 'P0001' } })

  function manage(args: Row) {
    const op = String(args.p_operation)
    const actor = args.p_actor_user_id as string | null
    const target = (args.p_target_user_id as string | null) ?? null
    const role = (args.p_role as string | null) ?? null
    const email = String(args.p_target_email ?? '').trim().toLowerCase()
    state.rpcCalls.push({ operation: op, actor: String(actor), target, role, invited: Boolean(args.p_invited), email: (args.p_target_email as string | null) ?? null })
    if (!['preflight', 'add', 'change_role', 'remove', 'cancel_invite', 'resend'].includes(op)) return fail('unsupported_operation')
    const actorUser = users.find((user) => user.id === actor)
    if (!actor || !actorUser || (actorUser.bannedUntil && Date.parse(actorUser.bannedUntil) > NOW)
      || ['home_guard_admins', 'billing_internal_admins', 'billing_access_managers', 'billing_account_users'].some((table) => has(table, actor))) return fail('permission_denied')
    const mine = tables.dealer_users.filter((row) => row.user_id === actor)
    if (mine.length !== 1 || mine[0].role !== 'dealer_admin') return fail('permission_denied')
    const dealerId = String(mine[0].dealer_id)
    if (tables.dealers.find((dealer) => dealer.id === dealerId)?.is_active !== true) return fail('dealer_unavailable')
    if (role !== null && role !== 'dealer_admin' && role !== 'dealer_member') return fail('invalid_role')
    if (op === 'preflight') return { data: dealerId, error: null }
    if (!target) return fail('target_required')
    if (!email) return fail('target_email_required')
    const targetUser = users.find((user) => user.id === target)
    if (!targetUser) return fail('target_not_found')
    if (targetUser.email.toLowerCase() !== email) return fail('target_email_mismatch')
    const audit = (action: string) => tables.dealer_user_access_audit_log.push({ dealer_id: dealerId, actor_user_id: actor, target_user_id: target, target_email: email, action })
    if (op === 'add') {
      if (!role) return fail('invalid_role')
      if (['home_guard_admins', 'billing_internal_admins', 'billing_access_managers', 'billing_account_users'].some((table) => has(table, target))
        || tables.dealer_users.some((row) => row.user_id === target && row.dealer_id !== dealerId)) return fail('incompatible_portal_role')
      if (tables.dealer_users.some((row) => row.user_id === target && row.dealer_id === dealerId)) return fail('already_member')
      tables.dealer_users.push({ user_id: target, dealer_id: dealerId, role, created_at: stamp() })
      if (args.p_invited) audit('team_invited')
      audit('team_granted')
      return { data: dealerId, error: null }
    }
    const membership = tables.dealer_users.find((row) => row.user_id === target && row.dealer_id === dealerId)
    if (!membership) return fail('not_a_member')
    const current = membership.role === 'dealer_admin' ? 'dealer_admin' : 'dealer_member'
    const otherActiveAdmins = tables.dealer_users.filter((row) => row.dealer_id === dealerId && row.role === 'dealer_admin' && row.user_id !== target && active(String(row.user_id))).length
    const lastAdmin = current === 'dealer_admin' && active(target) && otherActiveAdmins < 1
    if (op === 'change_role') {
      if (!role) return fail('invalid_role')
      if (role === current) return fail('role_unchanged')
      if (lastAdmin) return fail('last_active_dealer_admin')
      membership.role = role
      audit(role === 'dealer_admin' ? 'team_role_changed_to_admin' : 'team_role_changed_to_member')
    } else if (op === 'remove' || op === 'cancel_invite') {
      if (op === 'cancel_invite' && targetUser.confirmed) return fail('not_pending')
      if (lastAdmin) return fail('last_active_dealer_admin')
      tables.dealer_users.splice(tables.dealer_users.indexOf(membership), 1)
      audit(op === 'cancel_invite' ? 'team_invite_canceled' : 'team_access_revoked')
    } else if (op === 'resend') {
      if (targetUser.confirmed) return fail('not_pending')
      audit('team_invite_resent')
    }
    return { data: dealerId, error: null }
  }

  function query(table: string) {
    const filters: Array<[string, unknown]> = []
    let single = false
    let limit = Infinity
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => { filters.push([column, value]); return builder },
      order: () => builder,
      limit: (value: number) => { limit = value; return builder },
      maybeSingle: () => { single = true; return builder },
      insert: () => { state.tableWrites.push(`insert ${table}`); return Promise.resolve({ data: null, error: { message: 'direct writes are not allowed in this fake' } }) },
      update: () => { state.tableWrites.push(`update ${table}`); return builder },
      delete: () => { state.tableWrites.push(`delete ${table}`); return builder },
      then: (resolve: (value: unknown) => void) => {
        const rows = (tables[table] ?? []).filter((row) => filters.every(([column, value]) => row[column] === value)).slice(0, limit)
        resolve(tables[table] ? { data: single ? (rows[0] ?? null) : rows.map((row) => ({ ...row })), error: null } : { data: null, error: { message: `unexpected table ${table}` } })
      },
    }
    return builder
  }

  const admin = {
    from: query,
    rpc: async (name: string, args: Row) => {
      if (name !== 'manage_dealer_team_member') return fail('unexpected function')
      if (state.rpcMissing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.manage_dealer_team_member in the schema cache' } }
      return manage(args)
    },
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: users.map(authUser) }, error: null }),
        getUserById: async (id: string) => {
          const user = users.find((entry) => entry.id === id)
          return { data: { user: user ? authUser(user) : null }, error: null }
        },
        inviteUserByEmail: async (email: string) => {
          if (state.inviteError) return { data: { user: null }, error: state.inviteError }
          let user = users.find((entry) => entry.email === email)
          if (!user) {
            user = { id: `00000000-0000-4000-8000-${String(users.length + 500).padStart(12, '0')}`, email, confirmed: false, lastSignIn: null, bannedUntil: null, name: undefined }
            users.push(user)
          }
          state.emails.push(email)
          return { data: { user: authUser(user) }, error: null }
        },
        deleteUser: async () => { state.deletedUsers += 1; return { data: null, error: null } },
        updateUserById: async () => { state.tableWrites.push('auth.updateUserById'); return { data: { user: null }, error: null } },
      },
    },
  }
  return { state, admin: admin as unknown as SupabaseClient }
}

export function teamDepsFor(backend: ReturnType<typeof createDealerTeamBackend>, actorId: string | null): DealerTeamDeps {
  return {
    authenticate: async () => actorId ? { authenticated: true, userId: actorId } : { authenticated: false, status: 401, message: 'Authentication required.' },
    createAdminClient: () => backend.admin,
    inviteRedirectUrl: () => 'https://portal.example.test/auth/invite',
    now: () => NOW,
  }
}

export function teamRequest(method: string, body?: unknown, url = '/api/dealer-user-access?resource=team'): IncomingMessage {
  const stream = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]) as unknown as IncomingMessage
  stream.method = method
  stream.url = url
  stream.headers = { authorization: 'Bearer synthetic-token' }
  return stream
}

export function teamResponse() {
  const captured = { status: 0, body: '', headers: {} as Record<string, string> }
  const response = {
    statusCode: 0,
    setHeader(name: string, value: string) { captured.headers[name.toLowerCase()] = value },
    end(text: string) { captured.status = response.statusCode; captured.body = text },
  }
  return { response: response as never, captured, json: () => JSON.parse(captured.body) as Record<string, any> }
}
