import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { decryptCrmCredentials, encryptCrmCredentials } from '../api/_lib/dealerCrmIntegration.ts'
import {
  ENABLE_CONFIRMATION, executeHubSpotWebhookRequest, maskHubSpotWebhookUrl, validateHubSpotWebhookUrl,
  type HubSpotAuditRecord, type HubSpotDestinationRecord, type HubSpotDestinationStore, type WebhookEnvelope,
} from '../api/_lib/dealerHubSpotWebhookPolicy.ts'

// Synthetic data only. Nothing here contacts HubSpot, Zapier or Supabase.
const KEY = Buffer.alloc(32, 7).toString('base64')
const PSW_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OTHER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const ACTOR = '22222222-2222-4222-8222-222222222222'
const URL_ONE = 'https://api-na1.hubapi.com/automation/v4/webhook-triggers/000/synthetic-one'
/** Shared with Door-Builder-HGI-Assets scripts/verifyPhaHubSpotPayload.ts so both repos agree on the envelope. */
export const PORTAL_HUBSPOT_VECTOR = { ciphertext: 'IhHu40qBpmYJpcMNgUPCvLNvyLsCQB2s/D6wXfXqLN4KIKHxcoI1MH/YQs/MpPCDhLZDKHTvC2QTmNWRWUBpehISIgDsc/QWx0pXeno+2LnsxQE1Ihpq7O60OtCTKVjQQlkvs+ZZVkAikeKyOGlJ3jl4iPn02+n7aG7Gr7s168TpzwI=', iv: 'q9wmcbqGnlIRy+eO', authTag: 'UJ4ARWM4zHQB6L2u5SxdpA==', keyVersion: 1 }

function memoryStore() {
  let row: (HubSpotDestinationRecord & { envelope: WebhookEnvelope }) | null = null
  const audit: HubSpotAuditRecord[] = []
  const store: HubSpotDestinationStore = {
    async findDealer(id) { return id === PSW_ID ? { id, slug: 'psw', companyName: 'Peoria Siding & Window Co' } : id === OTHER_ID ? { id, slug: 'diligent', companyName: 'Diligent' } : null },
    async findDestination() { if (!row) return null; const { envelope: _secret, ...visible } = row; return visible },
    async writeDestination({ dealerId, envelope, maskedUrl }) {
      const existed = Boolean(row)
      row = { id: 'dest-1', dealerId, maskedUrl, enabled: false, payloadFormat: 'hubspot_pha_v1', updatedAt: 'now', enabledAt: null, lastSuccessAt: null, lastSuccessHttpStatus: null, lastFailureAt: null, lastFailureHttpStatus: null, lastFailureErrorCode: null, envelope }
      audit.push({ id: String(audit.length), action: existed ? 'replaced' : 'saved', maskedUrl, createdAt: 'now' })
      return existed ? 'replaced' : 'saved'
    },
    async removeDestination() { if (!row) return false; audit.push({ id: String(audit.length), action: 'removed', maskedUrl: row.maskedUrl, createdAt: 'now' }); row = null; return true },
    async setEnabled({ enabled }) { if (!row) return false; row.enabled = enabled; audit.push({ id: String(audit.length), action: enabled ? 'enabled' : 'disabled', maskedUrl: row.maskedUrl, createdAt: 'now' }); return true },
    async listDeliveries() { return [] },
    async listAudit() { return [...audit] },
  }
  return { store, audit, secret: () => row?.envelope ?? null }
}

const admin = async () => ({ authorized: true as const, userId: ACTOR })
const encrypt = (plaintext: { destinationType: 'hubspot_webhook'; webhookUrl: string }, key: string) => encryptCrmCredentials(plaintext, key)
function run(store: HubSpotDestinationStore, input: Partial<Parameters<typeof executeHubSpotWebhookRequest>[0]>) {
  return executeHubSpotWebhookRequest({ method: 'POST', dealerId: PSW_ID, authorization: 'Bearer synthetic', authorize: admin, store, encryptionKey: KEY, encrypt, ...input })
}

test('HubSpot URL rules accept HubSpot HTTPS addresses only', () => {
  assert.equal(validateHubSpotWebhookUrl(` ${URL_ONE} `), URL_ONE)
  for (const bad of ['http://api.hubapi.com/x', 'https://hooks.zapier.com/hooks/catch/1/abcdefgh/', 'https://u:p@api.hubapi.com/x', 'https://api.hubapi.com:444/x', 'https://hubapi.com.evil.example/x', 'https://api.hubapi.com/x#y', '', null]) {
    assert.throws(() => validateHubSpotWebhookUrl(bad), String(bad))
  }
  const masked = maskHubSpotWebhookUrl(URL_ONE)
  assert.equal(masked, 'https://api-na1.hubapi.com/automation/••••')
  assert.ok(!masked.includes('synthetic-one'))
})

test('saving stores ciphertext only, leaves delivery off and never returns the URL', async () => {
  const memory = memoryStore()
  const saved = await run(memory.store, { action: 'save', webhookUrl: URL_ONE })
  assert.equal(saved.status, 200)
  assert.equal((saved.body.destination as HubSpotDestinationRecord).enabled, false)
  assert.ok(!JSON.stringify(saved.body).includes('synthetic-one'))
  assert.match(String(saved.body.notice), /off until it is turned on/)
  const envelope = memory.secret()!
  assert.ok(!envelope.ciphertext.includes('hubapi'))
  assert.deepEqual(decryptCrmCredentials(envelope, KEY), { destinationType: 'hubspot_webhook', webhookUrl: URL_ONE })
  // Replacing the URL turns delivery back off.
  await run(memory.store, { action: 'set-enabled', enabled: true, confirm: ENABLE_CONFIRMATION })
  const replaced = await run(memory.store, { action: 'save', webhookUrl: URL_ONE.replace('one', 'two') })
  assert.equal((replaced.body.destination as HubSpotDestinationRecord).enabled, false)
  assert.deepEqual(memory.audit.map((entry) => entry.action), ['saved', 'enabled', 'replaced'])
})

test('turning delivery on needs a saved URL and the typed confirmation; off is always allowed', async () => {
  const memory = memoryStore()
  assert.equal((await run(memory.store, { action: 'set-enabled', enabled: true, confirm: ENABLE_CONFIRMATION })).status, 409)
  await run(memory.store, { action: 'save', webhookUrl: URL_ONE })
  assert.equal((await run(memory.store, { action: 'set-enabled', enabled: true })).status, 400)
  assert.equal((await run(memory.store, { action: 'set-enabled', enabled: true, confirm: 'yes' })).status, 400)
  const on = await run(memory.store, { action: 'set-enabled', enabled: true, confirm: ENABLE_CONFIRMATION })
  assert.equal((on.body.destination as HubSpotDestinationRecord).enabled, true)
  const off = await run(memory.store, { action: 'set-enabled', enabled: false })
  assert.equal((off.body.destination as HubSpotDestinationRecord).enabled, false)
  assert.equal((await run(memory.store, { action: 'remove' })).status, 400, 'remove needs confirm: true')
  assert.equal((await run(memory.store, { action: 'remove', confirm: true })).body.destination, null)
})

test('only Prairie Home Alliance (psw) can have a HubSpot destination, and only Super Admins can manage it', async () => {
  const memory = memoryStore()
  assert.deepEqual((await run(memory.store, { method: 'GET', dealerId: OTHER_ID })).body, { available: false })
  assert.equal((await run(memory.store, { dealerId: OTHER_ID, action: 'save', webhookUrl: URL_ONE })).status, 403)
  assert.equal(memory.secret(), null)
  const denied = await run(memory.store, { authorize: async () => ({ authorized: false as const, status: 403, message: 'Home Guard administrator access required.' }), action: 'save', webhookUrl: URL_ONE })
  assert.equal(denied.status, 403)
  assert.equal(memory.secret(), null)
  assert.equal((await run(memory.store, { action: 'save', webhookUrl: URL_ONE, encryptionKey: undefined })).status, 503)
  assert.equal((await run(memory.store, { dealerId: 'not-a-uuid' })).status, 400)
})

test('the Portal envelope matches the shared vector the Door Builder decrypts', () => {
  assert.deepEqual(decryptCrmCredentials(PORTAL_HUBSPOT_VECTOR, KEY), { destinationType: 'hubspot_webhook', webhookUrl: 'https://api-na1.hubapi.com/automation/v4/webhook-triggers/000/synthetic-vector' })
})

test('proposed migration is additive, off by default, and not in supabase/migrations', () => {
  const name = 'NOT_APPLIED_20261215000000_dealer_lead_webhook_destinations'
  const sql = readFileSync(new URL(`../supabase/proposed/${name}.sql`, import.meta.url), 'utf8')
  const rollback = readFileSync(new URL(`../supabase/proposed/${name}_rollback.sql`, import.meta.url), 'utf8')
  assert.ok(!readdirSync(new URL('../supabase/migrations/', import.meta.url)).some((file) => file.includes('dealer_lead_webhook_destinations')))
  assert.match(sql, /^-- NOT APPLIED/)
  assert.match(sql, /enabled boolean not null default false/)
  assert.match(sql, /where delivery_status = 'succeeded'/)
  assert.match(sql, /where delivery_status = 'attempting'/)
  const statements = sql.replace(/--.*$/gm, '').toLowerCase()
  for (const forbidden of [/alter table public\.(?!dealer_lead_webhook_destination)/, /drop /, /update public\./, /delete from/, /insert into/, /dealer_door_builder_webhooks/]) {
    assert.doesNotMatch(statements, forbidden)
  }
  const grants = [...statements.matchAll(/grant select \(([^)]*)\)/g)].map((match) => match[1])
  assert.equal(grants.length, 3)
  for (const columns of grants) assert.doesNotMatch(columns, /ciphertext|webhook_iv|auth_tag|payload,|payload\s*$/)
  assert.match(rollback, /drop table if exists public\.dealer_lead_webhook_destinations;/)
  assert.doesNotMatch(rollback.replace(/--.*$/gm, ''), /leads|dealer_door_builder_webhooks/)
})

test('HubSpot settings reuse the Door Builder webhook function (no new Vercel function)', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { rewrites: { source: string; destination: string }[] }
  const index = config.rewrites.findIndex((rule) => rule.source === '/api/dealer-hubspot-webhook')
  assert.equal(config.rewrites[index]?.destination, '/api/dealer-door-builder-webhook?resource=hubspot')
  assert.ok(index < config.rewrites.findIndex((rule) => rule.source === '/(.*)'))
  const functions = readdirSync(new URL('../api/', import.meta.url)).filter((file) => file.endsWith('.ts'))
  assert.ok(functions.length <= 12, `${functions.length} Vercel functions`)
  const router = readFileSync(new URL('../api/dealer-door-builder-webhook.ts', import.meta.url), 'utf8')
  assert.match(router, /get\('resource'\) === 'hubspot'\) return handleDealerHubSpotWebhook/)
})
