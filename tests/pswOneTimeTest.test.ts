import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { encryptCrmCredentials } from '../api/_lib/dealerCrmIntegration.ts'
import { deliveryRecord } from '../api/_lib/dealerHubSpotWebhookStore.ts'
import { pswOneTimeTest, TEST_ID, verifiedFixture } from '../api/_lib/pswOneTimeTest.ts'
import type { PostWebhookInput, TransportResult } from '../api/_lib/safeWebhookTransport.ts'

const dealerId = 'cb04ea32-2b20-45e8-8beb-3f78405e7ce0'
const send = { dealerId, action: 'psw-test-send', confirm: 'SEND HGI-PSW-1215 ONCE' }
const project = 'https://udbcnpjtwhmjzpjjhoph.supabase.co'
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

function setup() {
  const actor = randomUUID()
  const key = randomBytes(32).toString('base64')
  const host = 'mock.hubapi.com'
  const secret = encryptCrmCredentials({ destinationType: 'hubspot_webhook', webhookUrl: 'https://' + host + '/synthetic-only' }, key)
  const row = { enabled: false, updated_at: '2026-12-15T15:17:01.708+00:00', payload_format: 'hubspot_pha_v1',
    webhook_host: host, webhook_ciphertext: secret.ciphertext, webhook_iv: secret.iv, webhook_auth_tag: secret.authTag, credential_key_version: 1 }
  const s = {
    manager: true, admin: true, active: true, dns: true, used: false, prior: false, race: false,
    changed: false, finishError: false, claim: '', row, actor,
    calls: [] as PostWebhookInput[], writes: [] as Record<string, unknown>[], paths: [] as string[],
    reply: { kind: 'response', status: 202, retryAfter: null } as TransportResult,
    env: { VERCEL_ENV: 'production', VITE_SUPABASE_URL: project, PSW_TEST_WINDOW_START_UTC: new Date(Date.now()-1000).toISOString(),
      DOOR_BUILDER_WEBHOOK_ENCRYPTION_KEY: key, DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED: 'false' },
  }
  const db = createClient('https://mock.invalid', 'fake', { auth: { persistSession: false }, global: { fetch: async (url, init) => {
    const u = new URL(String(url))
    const table = u.pathname.split('/').pop()
    s.paths.push(init?.method + ' ' + table)
    const reply = (data: unknown, status = 200) => Response.json(data, { status })
    if (table === 'billing_access_managers') return reply(s.manager ? [{ user_id: actor }] : [])
    if (table === 'dealers') return reply(s.active ? { id: dealerId } : {})
    if (table === 'dealer_lead_webhook_destinations') return reply(row)
    if (table === 'leads' && init?.method === 'GET') return reply(s.used ? [{}] : [])
    if (table !== 'dealer_lead_webhook_destination_deliveries') throw Error('Unexpected path')
    if (init?.method === 'GET') return reply(s.prior || (s.claim && !s.race) ? [{}] : [])
    const body = JSON.parse(String(init?.body))
    s.writes.push(body)
    if (init?.method === 'POST') {
      if (s.claim) return reply({ code: '23505' }, 409)
      s.claim = randomUUID()
      if (s.changed) row.enabled = true
      return reply({ id: s.claim }, 201)
    }
    if (init?.method !== 'PATCH' || u.searchParams.get('id') !== 'eq.' + s.claim || s.finishError) return reply({}, 409)
    return reply({ delivery_status: body.delivery_status })
  } } })
  const deps = {
    env: s.env,
    envelopeHash: sha([host,secret.ciphertext,secret.iv,secret.authTag,1].join('|')),
    authorize: async () => s.admin ? { authorized: true as const, userId: actor } :
      { authorized: false as const, status: 401 as const, message: 'Denied' },
    check: async () => s.dns ? { ok: true as const, addressCount: 1 } : { ok: false as const, reason: 'BLOCKED_ADDRESS' as const },
    post: async (input: PostWebhookInput) => { s.calls.push(input); return s.reply },
  }
  return Object.assign(s, { run: (body: Parameters<typeof pswOneTimeTest>[2] = send) => pswOneTimeTest(db, 'mock', body, deps) })
}

test('preflight decrypts and checks DNS without writes or webhook', async () => {
  const s = setup()
  assert.equal((await s.run({ dealerId, action: 'psw-test-check' })).status, 200)
  assert.equal(s.calls.length + s.writes.length, 0)
})
test('reject arbitrary request input and missing confirmation', async () => {
  for (const patch of [{ dealerId: randomUUID() }, { confirm: '' }, { webhookUrl: 'x' }, { payload: {} }, { submissionId: TEST_ID }, { action: 'resend' }]) {
    const s = setup()
    assert.equal((await s.run({ ...send, ...patch })).status, 400)
    assert.equal(s.calls.length + s.writes.length, 0)
  }
})
test('fail closed on permissions, scope, window, key, configuration, DNS and prior usage', async () => {
  const changes: Array<(s: ReturnType<typeof setup>) => void> = [
    s => { s.admin = false }, s => { s.manager = false }, s => { s.active = false }, s => { s.dns = false },
    s => { s.env.VERCEL_ENV = 'preview' }, s => { s.env.PSW_TEST_WINDOW_START_UTC = '' },
    s => { s.env.PSW_TEST_WINDOW_START_UTC = new Date(Date.now()-901000).toISOString() },
    s => { s.env.PSW_TEST_WINDOW_START_UTC = new Date(Date.now()+60000).toISOString() },
    s => { s.env.DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED = 'true' }, s => { s.row.enabled = true },
    s => { s.row.updated_at = 'changed' }, s => { s.row.webhook_ciphertext += 'x' },
    s => { s.env.DOOR_BUILDER_WEBHOOK_ENCRYPTION_KEY = randomBytes(32).toString('base64') },
    s => { s.used = true }, s => { s.prior = true },
  ]
  for (const change of changes) {
    const s = setup()
    change(s)
    assert.ok((await s.run()).status >= 400)
    assert.equal(s.calls.length + s.writes.length, 0)
  }
})
test('two stale reads, one unique claim winner, one approved POST and no customer writes', async () => {
  const s = setup()
  s.race = true
  const results = await Promise.all([s.run(), s.run()])
  assert.deepEqual(results.map(r => r.status).sort(), [200,409])
  assert.equal(s.calls.length, 1)
  assert.equal(s.writes.filter(w => w.attempt_number === 1).length, 2)
  assert.equal(s.writes[0].requested_by, s.actor)
  assert.equal(s.writes[0].payload, null)
  assert.equal(s.writes[0].submission_id, '709227de-71d5-4e54-b165-bb5554022b6e')
  assert.equal(s.writes.at(-1)?.delivery_status, 'succeeded')
  const [post] = s.calls
  assert.equal(post.headers['Idempotency-Key'], TEST_ID)
  assert.equal(post.timeoutMs,8000)
  assert.equal(post.body, verifiedFixture())
  assert.equal(sha(post.body),'485e88e0f8e5f53a538f596bc945128123a5c87809566e7584f613f4acc44e28')
  assert.equal(Object.keys(JSON.parse(post.body)).length,11)
  assert.equal(JSON.parse(post.body).source_brand,'peoriasiding')
  assert.ok(s.paths.every(path => path.startsWith('GET ') || path.endsWith(' dealer_lead_webhook_destination_deliveries')))
  assert.doesNotMatch(JSON.stringify(results), /hubapi|synthetic-only|example.invalid/)
  assert.equal(deliveryRecord({ submission_id: TEST_ID, delivery_status: 'failed' }).canResend, false)
})
test('destination change after claim, lost outcome write, ambiguous or negative results never retry', async () => {
  const changed = setup()
  changed.changed = true
  await changed.run()
  assert.equal(changed.calls.length,0)
  assert.equal(changed.writes.at(-1)?.delivery_status, 'needs_review')
  const lost = setup()
  lost.finishError = true
  assert.equal((await lost.run()).status,503)
  assert.equal((await lost.run()).status,409)
  assert.equal(lost.calls.length,1)
  for (const code of [0,302,429,500,408]) {
    const s = setup()
    s.reply = code ? { kind:'response', status:code, retryAfter:null } : { kind:'ambiguous',code:'TIMEOUT' }
    await s.run()
    assert.equal(s.writes.at(-1)?.delivery_status, [302,429].includes(code) ? 'failed' : 'needs_review')
    assert.equal((await s.run()).status,409)
    assert.equal(s.calls.length,1)
  }
})
