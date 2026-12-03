import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const forward = readFileSync('supabase/proposed/NOT_APPLIED_20261203210000_dealer_team_management.sql', 'utf8')
const rollback = readFileSync('supabase/proposed/NOT_APPLIED_20261203210000_dealer_team_management_rollback.sql', 'utf8')
const readme = readFileSync('supabase/proposed/README.md', 'utf8')

test('the database change is marked applied, kept under its live version, with a rollback outside supabase/migrations', () => {
  assert.match(forward, /^-- NOT APPLIED – needs Trisha's approval\./)
  assert.match(forward, /Never run `supabase db push`/)
  assert.match(rollback, /ROLLBACK for NOT_APPLIED_20261203210000_dealer_team_management\.sql/)
  assert.match(readme, /NOT_APPLIED_20261203210000_dealer_team_management\.sql` \| `20261203210554` \|[^\n]+Applied on HGI Portal Dev\. Do not reapply\./)
  assert.deepEqual(readdirSync('supabase/migrations').filter((name) => /team/.test(name)), ['20261203210554_dealer_team_management.sql'])
  assert.equal(readFileSync('supabase/migrations/20261203210554_dealer_team_management.sql', 'utf8'), forward)
})

test('the change is additive: one server-only function and a wider audit check; no policy, grant on tables, or row changes', () => {
  const statements = forward.replace(/--[^\n]*\n/g, '\n').replace(/\$\$[\s\S]*?\$\$/g, '$$BODY$$')
  assert.doesNotMatch(statements, /\b(create|drop|alter)\s+policy\b/i)
  assert.doesNotMatch(statements, /\bdisable row level security\b/i)
  assert.doesNotMatch(statements, /\bgrant\b[^;]*\bon\s+(table\s+)?public\.(dealer_users|dealers|dealer_user_access_audit_log)\b/i)
  assert.doesNotMatch(statements, /\b(insert|update|delete|truncate)\b/i)
  assert.doesNotMatch(statements, /\bdrop\s+(table|column|function)\b/i)
  assert.match(forward, /revoke all on function public\.manage_dealer_team_member\(uuid,text,uuid,text,text,boolean\)\s+from public, anon, authenticated;/)
  assert.match(forward, /grant execute on function public\.manage_dealer_team_member\(uuid,text,uuid,text,text,boolean\)\s+to service_role;/)
  assert.match(forward, /security definer\s+set search_path = ''/)
  // The new audit check keeps every earlier action.
  for (const action of ['invited', 'granted', 'revoked', 'invite_resent', 'password_updated']) assert.match(forward, new RegExp(`'${action}'`))
  assert.match(rollback, /not valid;/)
})

test('throwaway local Postgres: permissions, dealership scoping, role limits, last admin, direct PostgREST writes, race and rollback', (t) => {
  try {
    execFileSync('sudo', ['-n', '-u', 'postgres', 'psql', '-d', 'postgres', '-c', 'select 1'], { stdio: 'ignore' })
  } catch {
    t.skip('local Postgres is not available on this machine')
    return
  }
  const output = execFileSync('bash', ['scripts/run-dealer-team-management-test.sh'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  assert.match(output, /dealer team management SQL test: all checks passed/)
  assert.match(output, /Race check passed/)
  assert.match(output, /Isolated dealer team management test passed\./)
})
