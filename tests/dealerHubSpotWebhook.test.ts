import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { decryptCrmCredentials, encryptCrmCredentials } from '../api/_lib/dealerCrmIntegration.ts'
import {
  ENABLE_CONFIRMATION, executeHubSpotWebhookRequest, maskHubSpotWebhookUrl, RESEND_CONFIRMATION, validateHubSpotWebhookUrl, webhookFingerprint,
  type HubSpotAuditRecord, type HubSpotDeliveryRecord, type HubSpotDestinationRecord, type HubSpotDestinationStore, type ResendClaim, type WebhookEnvelope,
} from '../api/_lib/dealerHubSpotWebhookPolicy.ts'
import type { PostWebhookInput, TransportResult } from '../api/_lib/safeWebhookTransport.ts'
import { deliveryRecord, latestFailed } from '../api/_lib/dealerHubSpotWebhookStore.ts'

// Synthetic data only. Nothing here contacts HubSpot, Zapier or Supabase.
const KEY = Buffer.alloc(32, 7).toString('base64')
const PSW_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OTHER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const ACTOR = '22222222-2222-4222-8222-222222222222'
const URL_ONE = 'https://api-na1.hubapi.com/automation/v4/webhook-triggers/000/synthetic-one'
/** Shared with Door-Builder-HGI-Assets scripts/verifyPhaHubSpotPayload.ts so both repos agree on the envelope. */
export const PORTAL_HUBSPOT_VECTOR = { ciphertext: 'IhHu40qBpmYJpcMNgUPCvLNvyLsCQB2s/D6wXfXqLN4KIKHxcoI1MH/YQs/MpPCDhLZDKHTvC2QTmNWRWUBpehISIgDsc/QWx0pXeno+2LnsxQE1Ihpq7O60OtCTKVjQQlkvs+ZZVkAikeKyOGlJ3jl4iPn02+n7aG7Gr7s168TpzwI=', iv: 'q9wmcbqGnlIRy+eO', authTag: 'UJ4ARWM4zHQB6L2u5SxdpA==', keyVersion: 1 }

/** sha256 of api/_lib/safeWebhookTransport.ts; must equal Door-Builder-HGI-Assets server/safeWebhookTransport.ts. */
const SAFE_TRANSPORT_SHA256 = '49e4b725fefe504a090d618c1dec2a2d8ee30ca79a7d35dc75be67d8f22802e1'
const DELIVERY_ID = '33333333-3333-4333-8333-333333333333'
const SUBMISSION_ID = '44444444-4444-4444-8444-444444444444'
const PHA_PAYLOAD = { submitted_at: '2026-12-15T02:30:00.000Z', first_name: 'Testy', last_name: 'McSample', email: 'testy@example.invalid', phone: '(555) 010-0199', postal_code: '61614', notes: 'Synthetic', source_brand: 'peoriasiding', door_configuration: 'Door Configuration: Single Door', door_finish: 'Door Finish Type: Paint', door_hardware: 'Hardware: None' }

function memoryStore() {
  let row: (HubSpotDestinationRecord & { envelope: WebhookEnvelope }) | null = null
  const audit: HubSpotAuditRecord[] = []
  const deliveries: (HubSpotDeliveryRecord & { fingerprint: string; payload: unknown })[] = []
  const claims: Parameters<HubSpotDestinationStore['claimResend']>[0][] = []
  const store: HubSpotDestinationStore = {
    async findDealer(id) { return id === PSW_ID ? { id, slug: 'psw', companyName: 'Peoria Siding & Window Co' } : id === OTHER_ID ? { id, slug: 'diligent', companyName: 'Diligent' } : null },
    async findDestination() { if (!row) return null; const { envelope: _secret, ...visible } = row; return visible },
    async writeDestination({ dealerId, envelope, maskedUrl, pinnedHost }) {
      const existed = Boolean(row)
      row = { id: 'dest-1', dealerId, maskedUrl, pinnedHost, enabled: false, payloadFormat: 'hubspot_pha_v1', updatedAt: 'now', enabledAt: null, lastSuccessAt: null, lastSuccessHttpStatus: null, lastFailureAt: null, lastFailureHttpStatus: null, lastFailureErrorCode: null, envelope }
      audit.push({ id: String(audit.length), action: existed ? 'replaced' : 'saved', maskedUrl, createdAt: 'now' })
      return existed ? 'replaced' : 'saved'
    },
    async removeDestination() { if (!row) return false; audit.push({ id: String(audit.length), action: 'removed', maskedUrl: row.maskedUrl, createdAt: 'now' }); row = null; return true },
    async setEnabled({ enabled }) { if (!row) return false; row.enabled = enabled; audit.push({ id: String(audit.length), action: enabled ? 'enabled' : 'disabled', maskedUrl: row.maskedUrl, createdAt: 'now' }); return true },
    async listDeliveries() { return deliveries.map(({ fingerprint: _f, payload: _p, ...visible }) => visible) },
    async listNeedsReview() { return deliveries.filter((entry) => entry.needsReview).map(({ fingerprint: _f, payload: _p, ...visible }) => visible) },
    async listFailed() {
      const visible = deliveries.map(({ fingerprint: _f, payload: _p, ...rest }) => rest)
      return latestFailed(visible.filter((entry) => entry.deliveryStatus === 'failed'), visible)
    },
    async listAudit() { return [...audit] },
    async findSecret() { return row ? { id: row.id, enabled: row.enabled, pinnedHost: row.pinnedHost, maskedUrl: row.maskedUrl, envelope: row.envelope } : null },
    async claimResend(input): Promise<ResendClaim | null> {
      claims.push(input)
      // Mirrors claim_dealer_lead_webhook_resend's refusals.
      const source = deliveries.find((entry) => entry.id === input.deliveryId)
      if (!source || !['needs_review', 'failed'].includes(source.deliveryStatus) || source.errorCode === 'FIELD_TOO_LONG' || source.fingerprint !== input.fingerprint) return null
      if (deliveries.some((entry) => entry.submissionId === source.submissionId && (entry.deliveryStatus === 'succeeded' || entry.deliveryStatus === 'attempting' || entry.attemptNumber > source.attemptNumber))) return null
      const next = { ...source, id: `resend-${deliveries.length}`, attemptNumber: source.attemptNumber + 1, deliveryStatus: 'attempting' as const, needsReview: false, httpStatus: null, errorCode: null, resentFromDeliveryId: source.id }
      deliveries.push(next)
      return { deliveryId: next.id, attemptNumber: next.attemptNumber, submissionId: next.submissionId, payload: next.payload }
    },
    async finishResend({ deliveryId, outcome, maskedUrl }) {
      const entry = deliveries.find((item) => item.id === deliveryId)!
      Object.assign(entry, { deliveryStatus: outcome.kind, httpStatus: outcome.httpStatus, errorCode: outcome.errorCode, needsReview: outcome.kind === 'needs_review' })
      audit.push({ id: String(audit.length), action: 'resent', maskedUrl, createdAt: 'now' })
    },
  }
  const addDelivery = (status: HubSpotDeliveryRecord['deliveryStatus'], extra: Partial<HubSpotDeliveryRecord & { fingerprint: string; payload: unknown }> = {}) => {
    deliveries.push({ id: DELIVERY_ID, submissionId: SUBMISSION_ID, attemptNumber: 1, deliveryStatus: status, httpStatus: null, errorCode: 'TIMEOUT', attemptedAt: '2026-12-15T02:31:00.000Z', needsReview: status === 'needs_review', resentFromDeliveryId: null, canResend: extra.errorCode !== 'FIELD_TOO_LONG', fingerprint: webhookFingerprint(URL_ONE), payload: PHA_PAYLOAD, ...extra })
  }
  return { store, audit, deliveries, claims, addDelivery, secret: () => row?.envelope ?? null }
}

const admin = async () => ({ authorized: true as const, userId: ACTOR })
const encrypt = (plaintext: { destinationType: 'hubspot_webhook'; webhookUrl: string }, key: string) => encryptCrmCredentials(plaintext, key)
const publicHost = async () => ({ ok: true as const, addressCount: 2 })
const posted: PostWebhookInput[] = []
let postScript: (TransportResult | Error)[] = []
const post = async (input: PostWebhookInput): Promise<TransportResult> => {
  posted.push(input)
  const step = postScript.shift() ?? { kind: 'response', status: 202, retryAfter: null }
  if (step instanceof Error) throw step
  return step
}
function run(store: HubSpotDestinationStore, input: Partial<Parameters<typeof executeHubSpotWebhookRequest>[0]>) {
  return executeHubSpotWebhookRequest({ method: 'POST', dealerId: PSW_ID, authorization: 'Bearer synthetic', authorize: admin, store, encryptionKey: KEY, encrypt, decrypt: decryptCrmCredentials, checkHost: publicHost, post, ...input })
}

test('webhook URL rules are generic and secure (no HubSpot host allowlist)', () => {
  assert.equal(validateHubSpotWebhookUrl(` ${URL_ONE} `), URL_ONE)
  assert.equal(validateHubSpotWebhookUrl('https://hooks.example-crm.com/in/abc?k=1'), 'https://hooks.example-crm.com/in/abc?k=1', 'any public HTTPS host')
  assert.equal(validateHubSpotWebhookUrl('https://API.Example-CRM.com:443/x'), 'https://api.example-crm.com/x', 'port 443 is the same as none')
  for (const bad of [
    'http://api.hubapi.com/x', 'ftp://api.hubapi.com/x', '//api.hubapi.com/x', 'https://u:p@api.hubapi.com/x', 'https://u@api.hubapi.com/x',
    'https://api.hubapi.com:444/x', 'https://api.hubapi.com:8443/x', 'https://api.hubapi.com/x#y', 'https://api.hubapi.com/x#',
    `https://api.hubapi.com/${'a'.repeat(2048)}`, 'https://localhost/x', 'https://LOCALHOST./x', 'https://foo.localhost/x', 'https://127.0.0.1/x',
    'https://2130706433/x', 'https://0x7f.1/x', 'https://10.0.0.1/x', 'https://169.254.169.254/latest/meta-data', 'https://[::1]/x', 'https://[fd00:ec2::254]/x',
    'https://[::ffff:127.0.0.1]/x', 'https://metadata.google.internal/x', 'https://intranet/x', 'https://printer.local/x', 'https://api.hubapi.com./x',
    'https://bad_host.example.com/x', 'https://a b.com/x', 'https://api.hubapi.com\\@evil.com/x', '', null, 42,
  ]) {
    assert.throws(() => validateHubSpotWebhookUrl(bad), String(bad).slice(0, 60))
  }
  const masked = maskHubSpotWebhookUrl(URL_ONE)
  assert.equal(masked, 'https://api-na1.hubapi.com/••••')
  assert.ok(!masked.includes('synthetic-one') && !masked.includes('automation'))
})

test('Validate only is a dry run: nothing is saved and nothing is sent', async () => {
  const memory = memoryStore()
  posted.length = 0
  const hosts: string[] = []
  const ok = await run(memory.store, { action: 'validate', webhookUrl: URL_ONE, checkHost: async (host) => { hosts.push(host); return { ok: true, addressCount: 1 } } })
  assert.equal(ok.status, 200)
  assert.deepEqual(ok.body.validation, { valid: true, pinnedHost: 'api-na1.hubapi.com', maskedUrl: 'https://api-na1.hubapi.com/••••', message: 'This address passes every check. Nothing was saved and nothing was sent.' })
  assert.deepEqual(hosts, ['api-na1.hubapi.com'])
  const blocked = await run(memory.store, { action: 'validate', webhookUrl: URL_ONE, checkHost: async () => ({ ok: false, reason: 'BLOCKED_ADDRESS' }) })
  assert.equal((blocked.body.validation as { valid: boolean }).valid, false)
  assert.match(String((blocked.body.validation as { message: string }).message), /private, loopback/)
  const malformed = await run(memory.store, { action: 'validate', webhookUrl: 'https://127.0.0.1/x' })
  assert.equal((malformed.body.validation as { valid: boolean }).valid, false)
  assert.equal(memory.secret(), null, 'validate never saves')
  assert.equal(memory.audit.length, 0)
  assert.equal(posted.length, 0, 'validate never sends')
})

test('saving re-checks DNS, pins the host and refuses private or unresolvable hosts', async () => {
  const memory = memoryStore()
  assert.equal((await run(memory.store, { action: 'save', webhookUrl: URL_ONE, checkHost: async () => ({ ok: false, reason: 'BLOCKED_ADDRESS' }) })).status, 400)
  assert.equal((await run(memory.store, { action: 'save', webhookUrl: URL_ONE, checkHost: async () => ({ ok: false, reason: 'DNS_ERROR' }) })).status, 400)
  assert.equal((await run(memory.store, { action: 'save', webhookUrl: URL_ONE, checkHost: async () => { throw new Error('resolver down') } })).status, 400)
  assert.equal(memory.secret(), null)
  const saved = await run(memory.store, { action: 'save', webhookUrl: URL_ONE })
  assert.equal((saved.body.destination as HubSpotDestinationRecord).pinnedHost, 'api-na1.hubapi.com')
  assert.match(String(saved.body.notice), /pinned to api-na1\.hubapi\.com/)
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
  assert.match(sql, /delivery_status in \('attempting', 'succeeded', 'failed', 'needs_review'\)/)
  assert.match(sql, /webhook_host text not null/)
  for (const forbidden of [/alter table public\.(?!dealer_lead_webhook_destination)/, /drop /, /update public\.(?!dealer_lead_webhook_destination)/, /delete from/, /insert into public\.(?!dealer_lead_webhook_destination)/, /dealer_door_builder_webhooks/, /create or replace/, /alter function/, /revoke [^;]* on (?!public\.dealer_lead_webhook_destination|function public\.claim_dealer_lead_webhook_resend)/, /grant [^;]* on (?!public\.dealer_lead_webhook_destination|function public\.claim_dealer_lead_webhook_resend)/]) {
    assert.doesNotMatch(statements, forbidden)
  }
  const grants = [...statements.matchAll(/grant select \(([^)]*)\)/g)].map((match) => match[1])
  assert.equal(grants.length, 3)
  for (const columns of grants) assert.doesNotMatch(columns, /ciphertext|webhook_iv|auth_tag|payload,|payload\s*$/)
  // The only new function: service role only.
  assert.equal([...statements.matchAll(/create function (public\.[a-z_]+)/g)].map((match) => match[1]).join(), 'public.claim_dealer_lead_webhook_resend')
  assert.match(statements, /revoke all on function public\.claim_dealer_lead_webhook_resend\(uuid, text, uuid, integer\) from public, anon, authenticated;/)
  assert.match(statements, /grant execute on function public\.claim_dealer_lead_webhook_resend\(uuid, text, uuid, integer\) to service_role;/)
  assert.equal([...statements.matchAll(/create policy/g)].length, 3)
  for (const policy of statements.matchAll(/create policy "[^"]*"\s+on (public\.[a-z_]+)/g)) assert.match(policy[1], /^public\.dealer_lead_webhook_destination/)
  assert.match(rollback, /drop function if exists public\.claim_dealer_lead_webhook_resend\(uuid, text, uuid, integer\);/)
  assert.match(rollback, /drop table if exists public\.dealer_lead_webhook_destinations;/)
  assert.doesNotMatch(rollback.replace(/--.*$/gm, ''), /leads|dealer_door_builder_webhooks/)
})

test('HubSpot settings reuse the Door Builder webhook function (no new Vercel function)', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { rewrites: { source: string; destination: string }[] }
  const index = config.rewrites.findIndex((rule) => rule.source === '/api/dealer-hubspot-webhook')
  assert.equal(config.rewrites[index]?.destination, '/api/dealer-door-builder-webhook?resource=hubspot')
  assert.ok(index < config.rewrites.findIndex((rule) => rule.source === '/(.*)'))
  const functions = readdirSync(new URL('../api/', import.meta.url)).filter((file) => file.endsWith('.ts'))
  assert.ok(functions.length <= 13, `${functions.length} Vercel functions`)
  const router = readFileSync(new URL('../api/dealer-door-builder-webhook.ts', import.meta.url), 'utf8')
  assert.match(router, /get\('resource'\) === 'hubspot'\) return handleDealerHubSpotWebhook/)
})

test('resend: Super Admin only, confirmed, once, same Idempotency-Key, and refused when unsafe', async () => {
  const memory = memoryStore()
  await run(memory.store, { action: 'save', webhookUrl: URL_ONE })
  memory.addDelivery('needs_review')
  posted.length = 0
  assert.equal((await run(memory.store, { action: 'resend', deliveryId: DELIVERY_ID })).status, 400, 'needs the confirmation')
  assert.equal((await run(memory.store, { action: 'resend', deliveryId: DELIVERY_ID, confirm: 'yes' })).status, 400)
  assert.equal((await run(memory.store, { action: 'resend', deliveryId: DELIVERY_ID, confirm: RESEND_CONFIRMATION })).status, 409, 'delivery must be on')
  const denied = await run(memory.store, { authorize: async () => ({ authorized: false as const, status: 403, message: 'Home Guard administrator access required.' }), action: 'resend', deliveryId: DELIVERY_ID, confirm: RESEND_CONFIRMATION })
  assert.equal(denied.status, 403)
  assert.equal(posted.length, 0)
  await run(memory.store, { action: 'set-enabled', enabled: true, confirm: ENABLE_CONFIRMATION })
  const listed = await run(memory.store, { method: 'GET' })
  assert.deepEqual((listed.body.needsReview as HubSpotDeliveryRecord[]).map((row) => row.id), [DELIVERY_ID], 'needs-review items are visible')

  postScript = [{ kind: 'response', status: 202, retryAfter: null }]
  const sent = await run(memory.store, { action: 'resend', deliveryId: DELIVERY_ID, confirm: RESEND_CONFIRMATION })
  assert.equal(sent.status, 200)
  assert.match(String(sent.body.notice), /accepted the resend \(HTTP 202\)/)
  assert.equal(posted.length, 1)
  assert.equal(posted[0].url, URL_ONE)
  assert.equal(posted[0].pinnedHost, 'api-na1.hubapi.com')
  assert.equal(posted[0].headers['Idempotency-Key'], SUBMISSION_ID)
  assert.deepEqual(JSON.parse(posted[0].body), PHA_PAYLOAD)
  assert.equal(memory.claims[0].fingerprint, webhookFingerprint(URL_ONE))
  assert.deepEqual(memory.deliveries.map((row) => [row.attemptNumber, row.deliveryStatus]), [[1, 'needs_review'], [2, 'succeeded']])
  assert.equal(memory.audit.at(-1)?.action, 'resent')
  // Already accepted: a second resend is refused and nothing is sent.
  assert.equal((await run(memory.store, { action: 'resend', deliveryId: DELIVERY_ID, confirm: RESEND_CONFIRMATION })).status, 409)
  assert.equal(posted.length, 1)
})

test('resend outcomes follow the same table; retryable results are not retried', async () => {
  for (const [step, expected] of [
    [{ kind: 'ambiguous', code: 'TIMEOUT' }, 'needs_review'],
    [{ kind: 'response', status: 503, retryAfter: null }, 'needs_review'],
    [new Error('sender threw'), 'needs_review'],
    [{ kind: 'response', status: 429, retryAfter: '1' }, 'failed'],
    [{ kind: 'not_sent', code: 'DNS_ERROR' }, 'failed'],
    [{ kind: 'response', status: 400, retryAfter: null }, 'failed'],
  ] as const) {
    const memory = memoryStore()
    await run(memory.store, { action: 'save', webhookUrl: URL_ONE })
    await run(memory.store, { action: 'set-enabled', enabled: true, confirm: ENABLE_CONFIRMATION })
    memory.addDelivery('failed', { errorCode: 'HTTP_ERROR', httpStatus: 400 })
    posted.length = 0
    postScript = [step as TransportResult | Error]
    assert.equal((await run(memory.store, { action: 'resend', deliveryId: DELIVERY_ID, confirm: RESEND_CONFIRMATION })).status, 200)
    assert.equal(posted.length, 1, 'exactly one request')
    assert.equal(memory.deliveries[1].deliveryStatus, expected, JSON.stringify(step instanceof Error ? step.message : step))
  }
})

test('resend is refused for over-long payloads, changed URLs and rows still in flight', async () => {
  for (const [label, extra, changeUrl] of [
    ['too long', { errorCode: 'FIELD_TOO_LONG' }, false],
    ['url changed', {}, true],
  ] as const) {
    const memory = memoryStore()
    await run(memory.store, { action: 'save', webhookUrl: URL_ONE })
    memory.addDelivery('failed', extra)
    if (changeUrl) await run(memory.store, { action: 'save', webhookUrl: URL_ONE.replace('one', 'other') })
    await run(memory.store, { action: 'set-enabled', enabled: true, confirm: ENABLE_CONFIRMATION })
    posted.length = 0
    assert.equal((await run(memory.store, { action: 'resend', deliveryId: DELIVERY_ID, confirm: RESEND_CONFIRMATION })).status, 409, label)
    assert.equal(posted.length, 0, label)
  }
  const memory = memoryStore()
  await run(memory.store, { action: 'save', webhookUrl: URL_ONE })
  await run(memory.store, { action: 'set-enabled', enabled: true, confirm: ENABLE_CONFIRMATION })
  memory.addDelivery('attempting')
  assert.equal((await run(memory.store, { action: 'resend', deliveryId: DELIVERY_ID, confirm: RESEND_CONFIRMATION })).status, 409)
  assert.equal(posted.length, 0)
})

test('an attempt whose lease expired is shown as needing review', () => {
  const base = { id: DELIVERY_ID, submission_id: SUBMISSION_ID, attempt_number: 1, http_status: null, error_code: null, attempted_at: '2026-12-15T02:31:00.000Z', resent_from_delivery_id: null }
  const now = Date.parse('2026-12-15T03:00:00.000Z')
  assert.equal(deliveryRecord({ ...base, delivery_status: 'attempting', lease_expires_at: '2026-12-15T02:33:00.000Z' }, now).needsReview, true)
  assert.equal(deliveryRecord({ ...base, delivery_status: 'attempting', lease_expires_at: '2026-12-15T03:01:00.000Z' }, now).needsReview, false)
  assert.equal(deliveryRecord({ ...base, delivery_status: 'needs_review', lease_expires_at: null }, now).needsReview, true)
  assert.equal(deliveryRecord({ ...base, delivery_status: 'succeeded', lease_expires_at: null }, now).needsReview, false)
})

test('safeWebhookTransport.ts is byte-identical to the Door Builder copy', () => {
  const source = readFileSync(new URL('../api/_lib/safeWebhookTransport.ts', import.meta.url))
  assert.equal(createHash('sha256').update(source).digest('hex'), SAFE_TRANSPORT_SHA256)
})

test('failed deliveries are listed for Super Admins: latest attempt per submission only, no payload, resend flagged', async () => {
  const memory = memoryStore()
  await run(memory.store, { action: 'save', webhookUrl: URL_ONE })
  const A = '55555555-5555-4555-8555-555555555551'
  const B = '55555555-5555-4555-8555-555555555552'
  const C = '55555555-5555-4555-8555-555555555553'
  memory.addDelivery('failed', { id: 'f-a1', submissionId: A, attemptNumber: 1, errorCode: 'CONNECT_ERROR' })
  memory.addDelivery('failed', { id: 'f-b1', submissionId: B, attemptNumber: 1, errorCode: 'DNS_ERROR' })
  memory.addDelivery('succeeded', { id: 'f-b2', submissionId: B, attemptNumber: 2, errorCode: null, httpStatus: 202 })
  memory.addDelivery('failed', { id: 'f-c1', submissionId: C, attemptNumber: 1, errorCode: 'FIELD_TOO_LONG' })
  memory.addDelivery('needs_review', { id: 'r-1', submissionId: SUBMISSION_ID, attemptNumber: 1 })
  const listed = await run(memory.store, { method: 'GET' })
  const failed = listed.body.failed as HubSpotDeliveryRecord[]
  assert.deepEqual(failed.map((row) => row.id).sort(), ['f-a1', 'f-c1'], 'a failed attempt followed by a later accepted attempt is not listed')
  assert.equal(failed.find((row) => row.id === 'f-c1')!.canResend, false, 'FIELD_TOO_LONG cannot be resent')
  assert.equal(failed.find((row) => row.id === 'f-a1')!.canResend, true)
  assert.deepEqual((listed.body.needsReview as HubSpotDeliveryRecord[]).map((row) => row.id), ['r-1'])
  const text = JSON.stringify(listed.body)
  for (const secret of ['Synthetic', 'testy@example.invalid', 'McSample', 'synthetic-one', 'ciphertext']) assert.ok(!text.includes(secret), `list must not expose ${secret}`)
  for (const row of [...failed, ...(listed.body.deliveries as HubSpotDeliveryRecord[])]) assert.ok(!('payload' in row))
})

test('non-Super-Admins cannot read the lists or resend', async () => {
  const memory = memoryStore()
  await run(memory.store, { action: 'save', webhookUrl: URL_ONE })
  memory.addDelivery('failed', { errorCode: 'CONNECT_ERROR' })
  const deny = async () => ({ authorized: false as const, status: 403, message: 'Home Guard administrator access required.' })
  const read = await run(memory.store, { method: 'GET', authorize: deny })
  assert.equal(read.status, 403)
  assert.equal(read.body.failed, undefined)
  assert.equal(read.body.deliveries, undefined)
  const anon = await run(memory.store, { method: 'GET', authorize: async () => ({ authorized: false as const, status: 401, message: 'Authentication required.' }) })
  assert.equal(anon.status, 401)
  posted.length = 0
  assert.equal((await run(memory.store, { authorize: deny, action: 'resend', deliveryId: DELIVERY_ID, confirm: RESEND_CONFIRMATION })).status, 403)
  assert.equal(posted.length, 0)
  const source = readFileSync(new URL('../api/_lib/dealerHubSpotWebhookHandler.ts', import.meta.url), 'utf8')
  assert.match(source, /authorize: authorizeHgiAdmin/, 'the handler authorizes with the Super Admin check (home_guard_admins), not the wider webhook-manager check')
})

test('the resend dialog requires typing the confirmation phrase', () => {
  const ui = readFileSync(new URL('../src/components/DealerHubSpotWebhook.tsx', import.meta.url), 'utf8')
  assert.match(ui, /const resendConfirmed = resendText\.trim\(\) === RESEND_CONFIRMATION/)
  assert.match(ui, /disabled=\{busy \|\| !resendConfirmed\}/)
  assert.match(ui, /confirm: resendText\.trim\(\)/)
  assert.doesNotMatch(ui, /confirm: RESEND_CONFIRMATION/)
  assert.match(ui, /To resend, type \{RESEND_CONFIRMATION\}/)
})

test('migration policies let only Super Admins read the new tables directly', () => {
  const sql = readFileSync(new URL('../supabase/proposed/NOT_APPLIED_20261215000000_dealer_lead_webhook_destinations.sql', import.meta.url), 'utf8')
  assert.equal([...sql.matchAll(/using \(public\.is_home_guard_admin\(\)\);/g)].length, 3)
  assert.doesNotMatch(sql, /can_manage_door_builder_webhooks/)
})
