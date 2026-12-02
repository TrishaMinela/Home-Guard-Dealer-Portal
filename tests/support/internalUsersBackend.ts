import { Readable } from 'node:stream'
import type { IncomingMessage } from 'node:http'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { InternalRole } from '../../src/features/internal-users/internalRoles.ts'
import type { InternalUsersDeps } from '../../api/_lib/internalUserManagement.ts'

// In-memory stand-in for Supabase, with synthetic people only.
// Nothing here can reach the network, send email or touch a real database.

export type FakeUser = {
  id: string
  email: string
  confirmed: boolean
  lastSignIn: string | null
  bannedUntil: string | null
  name?: string
}

export type RpcCall = { operation: string; actor: string; target: string | null; role: string | null; invited: boolean }

const NOW = Date.parse('2026-12-02T12:00:00Z')

export function createInternalUsersBackend(initial: Array<FakeUser & { role?: InternalRole; dealer?: boolean; billingClient?: boolean }>) {
  const users: FakeUser[] = initial.map(({ role: _r, dealer: _d, billingClient: _b, ...user }) => user)
  const homeGuard: Array<{ user_id: string; created_at: string }> = []
  const billing = new Set<string>()
  const managers = new Set<string>()
  const dealers = new Set<string>()
  const billingClients = new Set<string>()
  let tick = 0
  const grant = (id: string, role: InternalRole) => {
    if (!homeGuard.some((row) => row.user_id === id)) {
      tick += 1
      homeGuard.push({ user_id: id, created_at: new Date(Date.UTC(2026, 0, 1, 0, tick)).toISOString() })
    }
    billing.delete(id); managers.delete(id)
    if (role !== 'hgi_representative') billing.add(id)
    if (role === 'super_admin') managers.add(id)
  }
  for (const entry of initial) {
    if (entry.role) grant(entry.id, entry.role)
    if (entry.dealer) dealers.add(entry.id)
    if (entry.billingClient) billingClients.add(entry.id)
  }

  const state = {
    emails: [] as string[],
    rpcCalls: [] as RpcCall[],
    banCalls: [] as Array<{ id: string; ban: string }>,
    deleteUserCalls: 0,
    rpcMissing: false,
    rpcErrors: {} as Record<string, string>,
    inviteError: null as null | { status?: number; code?: string; message: string },
    banError: false,
    users, homeGuard, billing, managers,
  }

  const rpc = async (name: string, args: Record<string, unknown>) => {
    if (name !== 'manage_internal_user_access') return { data: null, error: { message: 'unexpected function' } }
    if (state.rpcMissing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.manage_internal_user_access in the schema cache' } }
    const operation = String(args.p_operation)
    state.rpcCalls.push({ operation, actor: String(args.p_actor_user_id), target: (args.p_target_user_id as string | null) ?? null, role: (args.p_role as string | null) ?? null, invited: Boolean(args.p_invited) })
    const injected = state.rpcErrors[operation]
    if (injected) return { data: null, error: { message: injected } }
    const target = args.p_target_user_id as string | null
    if (target && operation === 'assign') grant(target, args.p_role as InternalRole)
    if (target && operation === 'change_role') grant(target, args.p_role as InternalRole)
    if (target && (operation === 'revoke' || operation === 'cancel_invite')) {
      billing.delete(target); managers.delete(target)
      const index = homeGuard.findIndex((row) => row.user_id === target)
      if (index >= 0) homeGuard.splice(index, 1)
    }
    return { data: null, error: null }
  }

  const toAuthUser = (user: FakeUser) => ({
    id: user.id,
    email: user.email,
    email_confirmed_at: user.confirmed ? '2026-11-01T00:00:00Z' : null,
    last_sign_in_at: user.lastSignIn,
    banned_until: user.bannedUntil,
    invited_at: user.confirmed ? null : '2026-11-30T00:00:00Z',
    created_at: '2026-10-01T00:00:00Z',
    user_metadata: user.name ? { full_name: user.name } : {},
  })

  const tables: Record<string, () => Array<Record<string, string>>> = {
    home_guard_admins: () => homeGuard,
    billing_internal_admins: () => [...billing].map((user_id) => ({ user_id })),
    billing_access_managers: () => [...managers].map((user_id) => ({ user_id })),
    dealer_users: () => [...dealers].map((user_id) => ({ user_id })),
    billing_account_users: () => [...billingClients].map((user_id) => ({ user_id })),
  }

  const admin = {
    from: (table: string) => ({ select: async () => ({ data: tables[table]?.() ?? [], error: tables[table] ? null : { message: `unexpected table ${table}` } }) }),
    rpc,
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: users.map(toAuthUser) }, error: null }),
        inviteUserByEmail: async (email: string) => {
          if (state.inviteError) return { data: { user: null }, error: state.inviteError }
          let user = users.find((entry) => entry.email === email)
          if (!user) {
            user = { id: `00000000-0000-4000-8000-${String(users.length + 100).padStart(12, '0')}`, email, confirmed: false, lastSignIn: null, bannedUntil: null }
            users.push(user)
          }
          state.emails.push(email)
          return { data: { user: toAuthUser(user) }, error: null }
        },
        updateUserById: async (id: string, attributes: { ban_duration?: string }) => {
          if (state.banError) return { data: { user: null }, error: { message: 'boom' } }
          const ban = attributes.ban_duration ?? ''
          state.banCalls.push({ id, ban })
          const user = users.find((entry) => entry.id === id)
          if (user) user.bannedUntil = ban === 'none' ? null : '2126-01-01T00:00:00Z'
          return { data: { user: null }, error: null }
        },
        deleteUser: async () => { state.deleteUserCalls += 1; return { data: null, error: null } },
      },
    },
  }

  return { state, admin: admin as unknown as SupabaseClient }
}

export function depsFor(backend: ReturnType<typeof createInternalUsersBackend>, actorId: string | null, status: 401 | 403 = 403): InternalUsersDeps {
  return {
    authorize: async () => actorId
      ? { authorized: true, userId: actorId }
      : { authorized: false, status, message: status === 401 ? 'Authentication required.' : 'Billing access manager permission required.' },
    createAdminClient: () => backend.admin,
    inviteRedirectUrl: () => 'https://portal.example.test/auth/invite',
    now: () => NOW,
  }
}

export function fakeRequest(method: string, body?: unknown, url = '/api/internal-users'): IncomingMessage {
  const stream = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage
  stream.method = method
  stream.url = url
  stream.headers = { authorization: 'Bearer synthetic-token' }
  return stream
}

export function fakeResponse() {
  const captured = { status: 0, body: '', headers: {} as Record<string, string> }
  const response = {
    statusCode: 0,
    setHeader(name: string, value: string) { captured.headers[name.toLowerCase()] = value },
    end(text: string) { captured.status = response.statusCode; captured.body = text },
  }
  return { response: response as never, captured, json: () => JSON.parse(captured.body) as Record<string, any> }
}
