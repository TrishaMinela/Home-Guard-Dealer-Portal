// Runs the real Internal User Management server code against the real (unapplied) SQL function
// in a throwaway local Postgres. Supabase Auth and email are replaced by a stub table and a mock mailbox.
// usage: node --import ./scripts/test-module-loader.mjs --experimental-strip-types scripts/verify-internal-users-sql-api.ts <database>
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createInternalUsersHandler } from '../api/_lib/internalUserManagement.ts'
import { fakeRequest, fakeResponse } from '../tests/support/internalUsersBackend.ts'

const db = process.argv[2] ?? 'internal_users_api_it'
const psql = (sql: string) => execFileSync('sudo', ['-u', 'postgres', 'psql', '-d', db, '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const lit = (value: unknown) => value === null || value === undefined ? 'null' : typeof value === 'boolean' ? String(value) : `'${String(value).replaceAll("'", "''")}'`
const rows = (sql: string) => JSON.parse(psql(/^\s*insert/i.test(sql) ? `with t as (${sql}) select coalesce(json_agg(t), '[]'::json) from t` : `select coalesce(json_agg(t), '[]'::json) from (${sql}) t`).trim() || '[]') as Array<Record<string, any>>

const ids = { sa1: 1, sa2: 2, ba: 3, rep: 4, dealer: 5, client: 6, pend: 7, exist: 8 }
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const mailbox: string[] = []
let deleteCalls = 0

const admin = {
  from: (table: string) => ({
    select: async (columns: string) => {
      try { return { data: rows(`select ${columns} from public.${table}`), error: null } } catch (error) { return { data: null, error: { message: String(error) } } }
    },
  }),
  rpc: async (name: string, args: Record<string, unknown>) => {
    const call = `select public.${name}(${[args.p_actor_user_id, args.p_target_user_id, args.p_target_email, args.p_operation, args.p_role, args.p_invited].map(lit).join(', ')})`
    const typed = call.replace(/\(('[^']*'|null), ('[^']*'|null), /, '($1::uuid, $2::uuid, ')
    try { psql(typed); return { data: null, error: null } } catch (error) {
      const text = String((error as { stderr?: string }).stderr ?? error)
      const match = text.match(/ERROR:\s+([^\n]+)/)
      if (/does not exist/.test(text) && !match?.[1].match(/^[a-z_]+$/)) return { data: null, error: { code: '42883', message: text } }
      return { data: null, error: { message: match?.[1].trim() ?? text } }
    }
  },
  auth: {
    admin: {
      listUsers: async () => ({ data: { users: rows(`select id, email, email_confirmed_at, last_sign_in_at, banned_until, now() as created_at, null as invited_at, '{}'::json as user_metadata from auth.users`) }, error: null }),
      inviteUserByEmail: async (email: string) => {
        mailbox.push(email)
        const existing = rows(`select id, email, email_confirmed_at, last_sign_in_at, banned_until, now() as created_at, now() as invited_at, '{}'::json as user_metadata from auth.users where email = ${lit(email)}`)[0]
        if (existing) return { data: { user: existing }, error: null }
        const created = rows(`insert into auth.users (email) values (${lit(email)}) returning id, email, email_confirmed_at, last_sign_in_at, banned_until, now() as created_at, now() as invited_at, '{}'::json as user_metadata`)[0]
        return { data: { user: created }, error: null }
      },
      updateUserById: async (id: string, attributes: { ban_duration?: string }) => {
        psql(`update auth.users set banned_until = ${attributes.ban_duration === 'none' ? 'null' : "now() + interval '100 years'"} where id = ${lit(id)}`)
        return { data: { user: null }, error: null }
      },
      deleteUser: async () => { deleteCalls += 1; return { data: null, error: null } },
    },
  },
} as unknown as SupabaseClient

async function call(actor: number | null, method: 'GET' | 'POST', body?: unknown) {
  const handler = createInternalUsersHandler({
    authorize: async () => actor ? { authorized: true, userId: uid(actor) } : { authorized: false, status: 403, message: 'denied' },
    createAdminClient: () => admin,
    inviteRedirectUrl: () => 'https://portal.example.test/auth/invite',
    now: () => Date.now(),
  })
  const out = fakeResponse()
  await handler(fakeRequest(method, body), out.response)
  return { status: out.captured.status, body: out.json() }
}
const roleOf = (email: string) => rows(`select case when not exists (select 1 from public.home_guard_admins h where h.user_id = u.id) then null when exists (select 1 from public.billing_access_managers m where m.user_id = u.id) then 'super_admin' when exists (select 1 from public.billing_internal_admins b where b.user_id = u.id) then 'billing_admin' else 'hgi_representative' end as role from auth.users u where u.email = ${lit(email)}`)[0]?.role ?? null
const rpcDirect = (actor: number, target: number, email: string, operation: string, role: string | null = null) => admin.rpc('manage_internal_user_access', { p_actor_user_id: uid(actor), p_target_user_id: uid(target), p_target_email: email, p_operation: operation, p_role: role, p_invited: false })

let passed = 0
const ok = (name: string) => { passed += 1; console.log(`PASS  ${name}`) }

// ---- Seed (synthetic) ----
psql(`
insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values
 (${lit(uid(ids.sa1))}, 'sa1@synthetic.test', now(), now()), (${lit(uid(ids.sa2))}, 'sa2@synthetic.test', now(), now()),
 (${lit(uid(ids.ba))}, 'ba@synthetic.test', now(), now()), (${lit(uid(ids.rep))}, 'rep@synthetic.test', now(), now()),
 (${lit(uid(ids.dealer))}, 'dealer@synthetic.test', now(), now()), (${lit(uid(ids.client))}, 'client@synthetic.test', now(), now()),
 (${lit(uid(ids.pend))}, 'pend@synthetic.test', null, null), (${lit(uid(ids.exist))}, 'existing@synthetic.test', now(), now());
insert into public.dealers default values;
insert into public.dealer_users (dealer_id, user_id) select id, ${lit(uid(ids.dealer))} from public.dealers limit 1;
insert into public.billing_account_users (user_id) values (${lit(uid(ids.client))});
insert into public.home_guard_admins (user_id) values (${lit(uid(ids.sa1))}), (${lit(uid(ids.sa2))}), (${lit(uid(ids.ba))}), (${lit(uid(ids.rep))}), (${lit(uid(ids.pend))});
insert into public.billing_internal_admins (user_id) values (${lit(uid(ids.sa1))}), (${lit(uid(ids.sa2))}), (${lit(uid(ids.ba))});
insert into public.billing_access_managers (user_id, granted_by) values (${lit(uid(ids.sa1))}, ${lit(uid(ids.sa1))}), (${lit(uid(ids.sa2))}, ${lit(uid(ids.sa1))});`)

// 1. List
let result = await call(ids.sa1, 'GET')
assert.equal(result.status, 200)
assert.deepEqual(result.body.summary, { total: 5, active: 4, pending: 1, disabled: 0 })
assert.equal(result.body.capabilities.canChange, true)
assert.deepEqual(result.body.users.map((user: any) => user.role).sort(), ['billing_admin', 'hgi_representative', 'hgi_representative', 'super_admin', 'super_admin'])
ok('GET lists the 5 internal people with their roles (function is present and callable)')

// 2. Invite each role: real Auth-stub user created, mock email, role rows written by the SQL function, audit written
for (const role of ['super_admin', 'billing_admin', 'hgi_representative']) {
  result = await call(ids.sa1, 'POST', { action: 'invite', email: `new.${role}@synthetic.test`, role })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.equal(roleOf(`new.${role}@synthetic.test`), role)
  assert.equal(result.body.users.find((user: any) => user.email === `new.${role}@synthetic.test`).status, 'pending')
}
assert.deepEqual(mailbox, ['new.super_admin@synthetic.test', 'new.billing_admin@synthetic.test', 'new.hgi_representative@synthetic.test'])
ok('inviting a Super Admin, a Billing Admin and an HGI Representative creates the right membership rows and sends one (mock) email each')

// 3. Existing account: no email; dealer/client refused; duplicate refused
const emailsBefore = mailbox.length
result = await call(ids.sa1, 'POST', { action: 'invite', email: 'existing@synthetic.test', role: 'billing_admin' })
assert.equal(result.status, 200); assert.equal(mailbox.length, emailsBefore); assert.equal(roleOf('existing@synthetic.test'), 'billing_admin')
for (const email of ['dealer@synthetic.test', 'client@synthetic.test']) {
  result = await call(ids.sa1, 'POST', { action: 'invite', email, role: 'hgi_representative' })
  assert.equal(result.status, 409); assert.equal(result.body.code, 'incompatible_portal_role'); assert.equal(roleOf(email), null)
}
result = await call(ids.sa1, 'POST', { action: 'invite', email: 'ba@synthetic.test', role: 'super_admin' })
assert.equal(result.body.code, 'duplicate_membership')
assert.equal(mailbox.length, emailsBefore)
ok('existing account assigned without email; dealer and billing-client accounts and duplicates refused')

// 4. The database refuses on its own, even if the API were bypassed
for (const [actor, label] of [[ids.ba, 'Billing Admin'], [ids.rep, 'HGI Representative'], [ids.dealer, 'dealer user']] as const) {
  const { error } = await rpcDirect(actor, ids.rep, 'rep@synthetic.test', 'change_role', 'super_admin')
  assert.equal(error?.message, 'permission_denied', label)
}
assert.equal(roleOf('rep@synthetic.test'), 'hgi_representative')
{ const { error } = await rpcDirect(ids.sa1, ids.sa1, 'sa1@synthetic.test', 'change_role', 'billing_admin'); assert.equal(error?.message, 'self_change_forbidden') }
ok('a Billing Admin, an HGI Representative and a dealer user cannot change roles even by calling the function directly; self change is refused')

// 5. Role changes through the API
result = await call(ids.sa1, 'POST', { action: 'change_role', email: 'rep@synthetic.test', role: 'billing_admin' }); assert.equal(roleOf('rep@synthetic.test'), 'billing_admin')
result = await call(ids.sa1, 'POST', { action: 'change_role', email: 'rep@synthetic.test', role: 'super_admin' }); assert.equal(roleOf('rep@synthetic.test'), 'super_admin')
result = await call(ids.sa1, 'POST', { action: 'change_role', email: 'rep@synthetic.test', role: 'hgi_representative' }); assert.equal(roleOf('rep@synthetic.test'), 'hgi_representative')
ok('promote to Billing Admin, to Super Admin, and demote back to HGI Representative')

// 6. Last usable Super Admin (API and database)
psql(`update auth.users set last_sign_in_at = null where id = ${lit(uid(ids.sa1))}`)
for (const action of ['change_role', 'revoke', 'disable']) {
  result = await call(ids.sa1, 'POST', { action, email: 'sa2@synthetic.test', role: 'billing_admin' })
  assert.equal(result.body.code, 'last_usable_super_admin', action)
}
for (const operation of ['change_role', 'revoke', 'disable']) {
  const { error } = await rpcDirect(ids.sa1, ids.sa2, 'sa2@synthetic.test', operation, 'billing_admin')
  assert.equal(error?.message, 'last_usable_super_admin', operation)
}
assert.equal(roleOf('sa2@synthetic.test'), 'super_admin')
psql(`update auth.users set last_sign_in_at = now() where id = ${lit(uid(ids.sa1))}`)
ok('the last usable Super Admin cannot be demoted, removed or disabled (API and database agree)')

// 7. Disable / reactivate / resend / cancel / revoke
result = await call(ids.sa1, 'POST', { action: 'disable', email: 'ba@synthetic.test' })
assert.equal(result.body.users.find((user: any) => user.email === 'ba@synthetic.test').status, 'disabled'); assert.equal(roleOf('ba@synthetic.test'), 'billing_admin')
result = await call(ids.sa1, 'POST', { action: 'reactivate', email: 'ba@synthetic.test' })
assert.equal(result.body.users.find((user: any) => user.email === 'ba@synthetic.test').status, 'active')
result = await call(ids.sa1, 'POST', { action: 'resend', email: 'pend@synthetic.test' }); assert.equal(result.status, 200); assert.equal(mailbox.at(-1), 'pend@synthetic.test')
result = await call(ids.sa1, 'POST', { action: 'cancel_invite', email: 'pend@synthetic.test' }); assert.equal(roleOf('pend@synthetic.test'), null)
result = await call(ids.sa1, 'POST', { action: 'revoke', email: 'ba@synthetic.test' }); assert.equal(roleOf('ba@synthetic.test'), null)
assert.equal(rows(`select 1 from auth.users where email in ('ba@synthetic.test','pend@synthetic.test')`).length, 2)
assert.equal(deleteCalls, 0)
ok('disable keeps the role, reactivate restores it, resend/cancel/revoke work and no sign-in account is deleted')

// 8. Audit trail
const audit = rows(`select action, count(*)::int as n from public.billing_access_audit_log group by action order by action`)
assert.ok(audit.length >= 7, JSON.stringify(audit))
assert.ok(audit.every((entry) => String(entry.action).startsWith('internal_')))
ok(`audit log recorded ${audit.reduce((sum, entry) => sum + entry.n, 0)} credential-free events across ${audit.length} action types`)

console.log(`\n${passed} integration checks passed`)
