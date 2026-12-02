import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const read = (path: string) => readFileSync(path, 'utf8')
const layout = read('src/components/AdminLayout.tsx')
const page = read('src/pages/InternalUsersPage.tsx')
const invite = read('src/features/internal-users/InviteInternalUserModal.tsx')
const detail = read('src/features/internal-users/InternalUserDetailDialog.tsx')
const app = read('src/App.tsx')
const migration = read('supabase/proposed/NOT_APPLIED_20261202160000_internal_user_management.sql')
const rollback = read('supabase/proposed/NOT_APPLIED_20261202160000_internal_user_management_rollback.sql')
const readme = read('supabase/proposed/README.md')
const dispatcher = read('api/billing-access-management.ts')
const vercel = JSON.parse(read('vercel.json')) as { rewrites: Array<{ source: string; destination: string }> }

test('SYSTEM lists User Management (Super Admin only) before Settings', () => {
  const system = layout.slice(layout.indexOf('>System</h2>'))
  assert.ok(system.indexOf('<span>User Management</span>') > -1)
  assert.ok(system.indexOf('<span>User Management</span>') < system.indexOf('<span>Settings</span>'))
  assert.match(layout, /\{isBillingAccessManager && <NavLink[^\n]+to="\/admin\/users"[^\n]+User Management/)
  assert.match(layout, /<Route path="\/admin\/users" element=\{isBillingAccessManager \? <InternalUsersPage \/> : <Navigate to="\/admin" replace \/>\} \/>/)
  assert.match(layout, /to="\/admin\/settings"/)
})

test('only the admin shell ever shows the page: dealer users and billing clients get other layouts', () => {
  assert.match(app, /access\.type === 'admin'[\s\S]*<AdminLayout/)
  assert.match(app, /access\.type === 'billing_client'[\s\S]*<BillingClientLayout/)
  assert.doesNotMatch(read('src/components/PortalLayout.tsx'), /internal-users|InternalUsersPage|\/admin\/users/)
  assert.doesNotMatch(read('src/components/BillingClientLayout.tsx'), /internal-users|InternalUsersPage|\/admin\/users/)
})

test('the page uses the requested title and subtitle, summary cards and table columns', () => {
  assert.match(page, /<h1>Internal User Management<\/h1>/)
  assert.match(page, /Invite and manage Home Guard Industries team members and their access to the Dealer Portal\./)
  for (const label of ['Total internal users', 'Active users', 'Pending invitations', 'Disabled users']) assert.match(page, new RegExp(label))
  for (const column of ['User', 'Role', 'Status', 'Invited / added', 'Last active']) assert.match(page, new RegExp(`>${column}<`))
  assert.match(page, />Invite User</)
})

test('the invite dialog offers exactly the three roles and defaults to HGI Representative', () => {
  assert.match(invite, /useState<InternalRole>\(DEFAULT_INVITE_ROLE\)/)
  assert.match(invite, /INTERNAL_ROLES\.map/)
  assert.match(invite, /Send Invitation/)
  assert.doesNotMatch(invite, /dealer_admin|dealer_member/)
})

test('sensitive changes use confirmation dialogs, never browser alerts', () => {
  assert.match(page, /<ConfirmationModal/)
  assert.doesNotMatch(page + invite + detail, /window\.(confirm|alert)|\bconfirm\(|\balert\(/)
  for (const kind of ['change_role', 'disable', 'reactivate', 'revoke', 'cancel_invite']) assert.match(page, new RegExp(kind))
  assert.match(detail, /cannot change your own access/)
})

test('the browser never holds service credentials or writes role tables directly', () => {
  for (const source of [page, invite, detail, read('src/features/internal-users/internalUsersApi.ts')]) {
    assert.doesNotMatch(source, /service[_ -]?role|SUPABASE_SERVICE/i)
    assert.doesNotMatch(source, /from\('(home_guard_admins|billing_internal_admins|billing_access_managers)'\)/)
  }
})

test('the server is reached through the existing function so no new serverless function is needed', () => {
  assert.match(dispatcher, /searchParams\.get\('resource'\) === 'internal-users'/)
  assert.ok(vercel.rewrites.some((entry) => entry.source === '/api/internal-users' && entry.destination === '/api/billing-access-management?resource=internal-users'))
  const index = vercel.rewrites.findIndex((entry) => entry.source === '/api/internal-users')
  assert.ok(index < vercel.rewrites.findIndex((entry) => entry.source === '/(.*)'))
})

test('the backend change is a clearly marked, unapplied proposal with a rollback', () => {
  assert.match(migration, /^-- NOT APPLIED – needs Trisha's approval\./)
  assert.match(rollback, /ROLLBACK for NOT_APPLIED_20261202160000_internal_user_management\.sql/)
  assert.match(readme, /NOT_APPLIED_20261202160000_internal_user_management\.sql[^\n]+Not applied\./)
  assert.match(readme, /NOT_APPLIED_20261202160000_internal_user_management_rollback\.sql/)
  assert.deepEqual(readdirSync('supabase/migrations').filter((name) => /internal_user/.test(name)), [])
})

test('the proposed function is server-only, never deletes people and protects the last Super Admin', () => {
  assert.match(migration, /revoke all on function public\.manage_internal_user_access\([^)]*\)\s+from public, anon, authenticated;/)
  assert.match(migration, /grant execute on function public\.manage_internal_user_access\([^)]*\)\s+to service_role;/)
  assert.match(migration, /security definer/)
  assert.match(migration, /set search_path = ''/)
  assert.doesNotMatch(migration, /delete from auth\./i)
  assert.doesNotMatch(migration, /insert into auth\.|update auth\./i)
  for (const code of ['permission_denied', 'self_change_forbidden', 'last_usable_super_admin', 'duplicate_membership', 'incompatible_portal_role']) assert.match(migration, new RegExp(code))
  assert.match(migration, /pg_advisory_xact_lock/)
})

test('no applied migration or existing dealer access flow was touched', () => {
  assert.match(readme, /Do not run a database push/)
  assert.doesNotMatch(read('src/features/internal-users/internalUsersApi.ts'), /dealer-user-access/)
  assert.doesNotMatch(read('api/_lib/internalUserManagement.ts'), /dealer_users'\)\s*\.(insert|update|delete)/)
})
