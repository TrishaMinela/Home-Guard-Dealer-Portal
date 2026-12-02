import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import test from 'node:test'

// A synthetic Dealer Member calls every Portal API endpoint directly with a valid sign-in token.
// Supabase is answered locally (no network, no real accounts): the member belongs to dealership A
// with role `member`, is not a Home Guard admin, not a billing operator and not a webhook manager.

const SUPABASE = 'https://example.supabase.co'
const MEMBER_ID = '11111111-0000-4000-8000-00000000000a'
const DEALER_A = 'aaaaaaaa-0000-4000-8000-000000000001'
const DEALER_B = 'bbbbbbbb-0000-4000-8000-000000000002'
// The webhook endpoint refuses to start unless its configured host names the HGI project; the host is mocked like the rest.
const WEBHOOK_HOST = 'https://udbcnpjtwhmjzpjjhoph.supabase.co'

process.env.VITE_SUPABASE_URL = SUPABASE
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'public-test-key'
process.env.SUPABASE_URL = SUPABASE
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-placeholder'

type Call = { method: string; path: string; search: string }
const calls: Call[] = []
const realFetch = globalThis.fetch

const READ_ONLY_RPCS = new Set(['is_billing_access_manager', 'is_billing_internal_admin', 'can_manage_door_builder_webhooks', 'is_home_guard_admin', 'my_dealer_portal_status'])

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const request = input instanceof Request ? input : new Request(input, init)
  const url = new URL(request.url)
  // Only the mocked Supabase hosts are answered; nothing reaches the network.
  if (url.origin !== SUPABASE && url.origin !== WEBHOOK_HOST) throw new Error(`unexpected network request to ${url.origin}`)
  calls.push({ method: request.method, path: url.pathname, search: url.search })
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  if (url.pathname === '/auth/v1/user') return json(200, { id: MEMBER_ID, aud: 'authenticated', role: 'authenticated', email: 'member@sample-a.example', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' })
  if (url.pathname.startsWith('/rest/v1/rpc/')) return json(200, false)
  if (url.pathname === '/rest/v1/dealer_users') {
    // The member's only membership. Any query that requires role=dealer_admin finds nothing.
    if (url.search.includes('role=eq.dealer_admin')) return json(200, [])
    return json(200, [{ id: 'm1', user_id: MEMBER_ID, dealer_id: DEALER_A, role: 'member' }])
  }
  if (url.pathname === '/rest/v1/dealers') return json(200, [{ id: DEALER_A, logo_url: null, is_active: true }])
  if (url.pathname.startsWith('/rest/v1/')) return json(200, [])
  return json(404, { message: 'not mocked' })
}) as typeof fetch

test.after(() => { globalThis.fetch = realFetch })

async function call(module: string, method: string, path: string, body?: unknown) {
  const { default: handler } = await import(`../api/${module}.ts`) as { default: (req: unknown, res: unknown) => Promise<void> }
  const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  const request = Object.assign(Readable.from(payload), {
    method,
    url: path,
    headers: { authorization: 'Bearer synthetic-member-token', 'content-type': 'application/json', host: 'portal.local' },
  })
  const headers: Record<string, string> = {}
  let raw = ''
  const response = {
    statusCode: 200,
    setHeader(name: string, value: string) { headers[name.toLowerCase()] = String(value) },
    getHeader(name: string) { return headers[name.toLowerCase()] },
    end(value?: string) { raw = value ?? '' },
  }
  const before = calls.length
  const previousUrl = process.env.SUPABASE_URL
  if (module === 'dealer-door-builder-webhook') process.env.SUPABASE_URL = WEBHOOK_HOST
  try { await handler(request, response) } finally { process.env.SUPABASE_URL = previousUrl }
  const made = calls.slice(before)
  return { status: response.statusCode, body: raw ? JSON.parse(raw) as Record<string, unknown> : {}, made }
}

/** A write is anything other than a read: table POST/PATCH/PUT/DELETE, storage uploads, auth admin actions, or a non-check RPC. */
function writes(made: Call[]) {
  return made.filter((c) => {
    if (c.method === 'GET' || c.method === 'HEAD') return false
    if (c.path.startsWith('/rest/v1/rpc/')) return !READ_ONLY_RPCS.has(c.path.slice('/rest/v1/rpc/'.length))
    return true
  })
}

const attempts: Array<[string, string, string, unknown?]> = [
  ['dealer-light-logo', 'POST', '/api/dealer-light-logo', { dealerId: DEALER_A, tone: 'white' }],
  ['dealer-light-logo', 'POST', '/api/dealer-light-logo', { dealerId: DEALER_B, tone: 'white' }],
  ['dealer-marketing-context', 'GET', `/api/dealer-marketing-context?dealerId=${DEALER_A}`],
  ['dealer-marketing-context', 'GET', `/api/dealer-marketing-context?dealerId=${DEALER_B}`],
  ['dealer-crm-integrations', 'GET', `/api/dealer-crm-integrations?dealerId=${DEALER_A}`],
  ['dealer-crm-integrations', 'POST', `/api/dealer-crm-integrations?dealerId=${DEALER_A}`, { dealerId: DEALER_A, action: 'save', provider: 'zapier', enabled: true }],
  ['dealer-door-builder-webhook', 'GET', `/api/dealer-door-builder-webhook?dealerId=${DEALER_A}`],
  ['dealer-door-builder-webhook', 'POST', `/api/dealer-door-builder-webhook?dealerId=${DEALER_A}`, { dealerId: DEALER_A, action: 'save', url: 'https://hooks.example/abc', enabled: true }],
  ['dealer-user-access', 'GET', `/api/dealer-user-access?dealerId=${DEALER_A}`],
  ['dealer-user-access', 'POST', '/api/dealer-user-access', { action: 'grant', dealerId: DEALER_A, email: 'someone@sample-a.example', role: 'dealer_admin' }],
  ['dealer-user-access', 'POST', '/api/dealer-user-access', { action: 'set-password', dealerId: DEALER_A, email: 'member@sample-a.example', password: 'Synthetic-1234' }],
  ['marketing-banners', 'POST', '/api/marketing-banners', { slot: 1, action: 'update' }],
  ['billing-access-management', 'GET', '/api/billing-access-management'],
  ['billing-access-management', 'POST', '/api/billing-access-management', { action: 'grant', email: 'member@sample-a.example' }],
]

for (const [module, method, path, body] of attempts) {
  test(`Dealer Member is refused by ${method} ${path.split('?')[0]}${body && typeof body === 'object' && 'dealerId' in body && (body as { dealerId: string }).dealerId === DEALER_B ? ' (other dealership)' : ''}${body && typeof body === 'object' && 'action' in body ? ` action=${(body as { action: string }).action}` : ''}`, async () => {
    const result = await call(module, method, path, body)
    assert.ok(result.status === 401 || result.status === 403, `${module} ${method} answered ${result.status} ${JSON.stringify(result.body)}`)
    assert.deepEqual(writes(result.made), [], `${module} ${method} wrote before refusing`)
    assert.doesNotMatch(JSON.stringify(result.body), /service|secret|token|stack/i, 'the refusal does not leak internals')
  })
}

test('every dealer self-service database function requires the Dealer Admin role (latest definition in the repo)', () => {
  const files = [
    ...readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort().map((f) => `supabase/migrations/${f}`),
    // Applied to the live project on 1 Dec 2026 from this proposal file (see ROLLOUT notes); it holds the newest layout function.
    'supabase/proposed/NOT_APPLIED_20261201180000_add_dealer_logo_widths.sql',
  ]
  const latest = new Map<string, string>()
  for (const file of files) {
    const sql = readFileSync(file, 'utf8')
    const pattern = /create\s+or\s+replace\s+function\s+public\.((?:update_my_dealer|request_my_dealer)_[a-z_]+)\s*\(([\s\S]*?)\$(\w*)\$([\s\S]*?)\$\3\$/gi
    for (const match of sql.matchAll(pattern)) latest.set(match[1].toLowerCase(), match[4])
  }
  const names = [...latest.keys()].sort()
  for (const required of ['update_my_dealer_profile', 'update_my_dealer_logo_layout', 'update_my_dealer_typography', 'update_my_dealer_door_builder_appearance', 'update_my_dealer_logo_assets', 'request_my_dealer_slug']) {
    assert.ok(names.includes(required), `${required} definition found`)
  }
  for (const [name, body] of latest) {
    assert.match(body, /'dealer_admin'/, `${name} checks the Dealer Admin role`)
    assert.match(body, /Dealer Admin access is required|42501/, `${name} refuses everyone else`)
  }
})

test('RLS on a disposable local Postgres: a Dealer Member cannot write dealers, leads or roles and sees only their dealership', (t) => {
  const database = `dealer_member_rls_${process.pid}`
  const psql = (args: string[], databaseName = 'postgres') => execFileSync('sudo', ['-n', '-u', 'postgres', 'psql', '-d', databaseName, '-v', 'ON_ERROR_STOP=1', '-q', ...args], { encoding: 'utf8' })
  try {
    psql(['-c', 'select 1'])
  } catch {
    t.skip('local Postgres is not available on this machine')
    return
  }
  psql(['-c', `drop database if exists ${database} with (force)`])
  psql(['-c', `create database ${database}`])
  try {
    const output = psql(['-f', 'tests/sql/dealerMemberRlsHarness.sql'], database)
    const results = Object.fromEntries(output.split('\n').filter((line) => line.includes('=')).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
    assert.equal(results.member_dealers_visible, '1')
    assert.equal(results.member_dealer_slugs, 'sample-a')
    assert.equal(results.member_leads_visible, '1')
    assert.equal(results.member_lead_names, 'Alex')
    assert.equal(results.member_memberships_visible, '1')
    assert.equal(results.member_dealer_updates, '0')
    assert.equal(results.member_other_dealer_updates, '0')
    assert.equal(results.member_lead_updates, '0')
    assert.equal(results.member_lead_deletes, '0')
    assert.equal(results.member_role_escalations, '0')
    assert.equal(results.member_dealer_insert, 'rejected')
    assert.equal(results.dealer_admin_direct_updates, '0')
    assert.equal(results.hgi_dealers_visible, '2')
    assert.equal(results.hgi_leads_visible, '2')
    assert.equal(results.hgi_updates, '2')
    assert.equal(results.dealer_colors_after, 'sample-a=#0d666c/Sample Doors A (TEST ONLY),sample-b=#123456/Sample Doors B (TEST ONLY)')
    assert.equal(results.roles_after, 'member,dealer_admin,dealer_admin')
  } finally {
    psql(['-c', `drop database if exists ${database} with (force)`])
  }
})
