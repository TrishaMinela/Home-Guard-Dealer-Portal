import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const base = 'supabase/proposed/NOT_APPLIED_20261204200000_invite_link_requests'
const forward = readFileSync(`${base}.sql`, 'utf8')
const rollback = readFileSync(`${base}_rollback.sql`, 'utf8')
const precheck = readFileSync(`${base}_precheck.sql`, 'utf8')
const readme = readFileSync('supabase/proposed/README.md', 'utf8')
const NEW_TABLES = ['invite_link_requests', 'invite_link_request_events', 'invite_link_request_reads', 'invite_link_request_throttle']
const NEW_FUNCTIONS = ['can_view_invite_link_request', 'submit_invite_link_request', 'record_invite_link_request_outcome']

test('the database change is proposed only: not in supabase/migrations, marked not applied, never pushed', () => {
  assert.match(forward, /^-- NOT APPLIED\./)
  assert.match(forward, /Never supabase db push/)
  assert.deepEqual(readdirSync('supabase/migrations').filter((name) => /invite_link/.test(name)), [])
  assert.match(readme, /NOT_APPLIED_20261204200000_invite_link_requests\.sql` \| None \| Not applied \| \*\*Not applied\. Needs Trisha's approval\.\*\*/)
})

test('purely additive: only new tables, their own policies and grants, and new functions', () => {
  const statements = forward.replace(/--[^\n]*\n/g, '\n').replace(/\$\$[\s\S]*?\$\$/g, '$$BODY$$')
  const created = [...statements.matchAll(/create table public\.(\w+)/g)].map((match) => match[1])
  assert.deepEqual(created, NEW_TABLES)
  assert.deepEqual([...statements.matchAll(/create function public\.(\w+)/g)].map((match) => match[1]), NEW_FUNCTIONS)
  for (const match of statements.matchAll(/\b(?:alter table|on|references)\s+public\.(\w+)/gi)) {
    if (/references/i.test(match[0])) continue
    assert.ok(NEW_TABLES.includes(match[1]) || match[0].toLowerCase().startsWith('on public.invite'), `touches existing object: ${match[0]}`)
  }
  assert.doesNotMatch(statements, /\bcreate or replace\b/i, 'no existing function is replaced')
  assert.doesNotMatch(statements, /\b(drop|alter)\s+(policy|table\s+public\.(?!invite_link_request))/i)
  assert.doesNotMatch(statements, /\bdisable row level security\b/i)
  assert.doesNotMatch(statements, /\b(insert into|update|delete from|truncate)\b/i, 'no row is written by the migration itself')
  assert.doesNotMatch(statements, /\bdrop\b/i)
  assert.doesNotMatch(statements, /auth\.config|mailer|alter role|create role/i)
  for (const table of NEW_TABLES) assert.match(forward, new RegExp(`alter table public\\.${table} enable row level security;`))
  for (const fn of ['submit_invite_link_request(text, text, text)', 'record_invite_link_request_outcome(uuid, uuid, text, text)']) {
    assert.ok(forward.includes(`revoke all on function public.${fn} from public, anon, authenticated;`))
    assert.ok(forward.includes(`grant execute on function public.${fn} to service_role;`))
  }
  assert.equal((forward.match(/security definer set search_path = ''/g) ?? []).length, 3)
})

test('rollback drops exactly the new objects; precheck is read-only', () => {
  const drops = [...rollback.matchAll(/drop (table|function) if exists public\.(\w+)/g)].map((match) => match[2]).sort()
  assert.deepEqual(drops, [...NEW_TABLES, ...NEW_FUNCTIONS].sort())
  assert.doesNotMatch(rollback.replace(/--[^\n]*\n/g, ''), /\b(alter|create|insert|update|delete|grant|revoke)\b/i)
  assert.doesNotMatch(precheck.replace(/--[^\n]*\n/g, ''), /\b(alter|create|drop|insert|update|delete|grant|revoke)\b/i)
})

test('throwaway local Postgres: enumeration-safe submit, dedupe, rate limits, dealer isolation, unauthorized actions, unchanged roles, race and rollback', (t) => {
  try {
    execFileSync('sudo', ['-n', '-u', 'postgres', 'psql', '-d', 'postgres', '-c', 'select 1'], { stdio: 'ignore' })
  } catch {
    t.skip('local Postgres is not available on this machine')
    return
  }
  const output = execFileSync('bash', ['scripts/run-invite-link-requests-test.sh'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  assert.match(output, /invite link requests SQL test: all checks passed/)
  assert.match(output, /Race check passed/)
  assert.match(output, /Isolated invite link requests test passed\./)
})
