import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeHgiAdmin } from './authorizeHgiAdmin.js'
import { decryptCrmCredentials } from './dealerCrmIntegration.js'
import { HUBSPOT_DESTINATION_TYPE, PHA_HUBSPOT_PAYLOAD_FORMAT, webhookFingerprint } from './dealerHubSpotWebhookPolicy.js'
import { checkWebhookHost, classifyTransportResult, postWebhookJson, validateWebhookUrl, type AttemptOutcome } from './safeWebhookTransport.js'

const PROJECT = 'https://udbcnpjtwhmjzpjjhoph.supabase.co'
const DEALER = 'cb04ea32-2b20-45e8-8beb-3f78405e7ce0'
const DESTINATION = 'e4060c03-7ec2-468d-aa69-b59429e2342d'
const REVISION = '2026-12-15T15:17:01.708+00:00'
export const TEST_ID = '709227de-71d5-4e54-b165-bb5554022b6e'
const LEDGER = 'dealer_lead_webhook_destination_deliveries'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')

// Keep original UTF-8 bytes including the final newline. No input from the caller.
const FIXTURE = String.raw`{
  "submitted_at": "2026-12-15T15:03:13.000Z",
  "first_name": "TEST",
  "last_name": "HGI-PSW-1215",
  "email": "hgi-psw-1215@example.invalid",
  "phone": "3095550142",
  "postal_code": "61614",
  "notes": "TEST ONLY - HGI-PSW-1215 - Peoria Siding integration check. Do not contact, assign, quote or follow up.",
  "source_brand": "peoriasiding",
  "door_configuration": "Door Configuration: French Door\nDoor Line: Paintable and Stainable Steel\nDoor Style: F764 - FULL TWIN LITE\nSidelite Placement: Sidelites on Both Sides\nSidelite Slab: FSL - Full Sidelite\nSidelite Glass: Clear Glass\nMain Door Glass: Clear Glass",
  "door_finish": "Door Finish Type: Paint\nDoor Finish Color: White\nJamb Type: Timber\nJamb Finish Type: Paint\nJamb Finish Color: White",
  "door_hardware": "Hardware: Schlage Century Handleset - Matte Black\nLock Setup: Lock on Main Door Only\nDoor Swing: Both slabs operable\nHinge Option: Not applicable"
}
`
export function verifiedFixture() {
  if (hash(FIXTURE) !== '485e88e0f8e5f53a538f596bc945128123a5c87809566e7584f613f4acc44e28') throw Error()
  const lead = JSON.parse(FIXTURE)
  if (Object.keys(lead).length !== 11 || lead.source_brand !== 'peoriasiding' ||
    !Object.values(lead).every(value => typeof value === 'string' && value.length <= 500)) throw Error()
  return FIXTURE
}

type Env = Record<string, string | undefined>
export function windowOpen(env: Env) {
  const utc = env.PSW_TEST_WINDOW_START_UTC ?? ''
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(utc)) return false
  const start = Date.parse(utc)
  const elapsed = Date.now() - start
  return env.VERCEL_ENV === 'production' && env.VITE_SUPABASE_URL === PROJECT &&
    (env.SUPABASE_URL ?? env.VITE_SUPABASE_URL) === PROJECT &&
    (!env.DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED || env.DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED === 'false') &&
    !env.NODE_DEBUG && env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' &&
    elapsed >= 0 && elapsed < 15 * 60_000
}

// Only the handler supplies dependencies. Never merge request data into these.
const production = {
  env: process.env as Env, authorize: authorizeHgiAdmin, check: checkWebhookHost, post: postWebhookJson,
  envelopeHash: '9e6283878fbda00331dd98579b9aa83f70b506ba4b68d4bacc882c55e595ff62',
}

export async function isPswOperator(db: SupabaseClient, userId: string) {
  const manager = await db.from('billing_access_managers').select('user_id').eq('user_id', userId).maybeSingle()
  return !manager.error && manager.data?.user_id === userId
}

async function readTarget(db: SupabaseClient, deps: typeof production) {
  const dealer = await db.from('dealers').select('id').eq('id', DEALER).eq('slug', 'psw').eq('is_active', true).single()
  if (dealer.error || dealer.data?.id !== DEALER) throw Error()
  const { data: row, error } = await db.from('dealer_lead_webhook_destinations')
    .select('enabled,updated_at,payload_format,webhook_host,webhook_ciphertext,webhook_iv,webhook_auth_tag,credential_key_version')
    .eq('id', DESTINATION).eq('dealer_id', DEALER).eq('destination_type', HUBSPOT_DESTINATION_TYPE).single()
  if (error || !row || row.enabled !== false || row.updated_at !== REVISION ||
    row.payload_format !== PHA_HUBSPOT_PAYLOAD_FORMAT || row.credential_key_version !== 1) throw Error()
  const digest = hash([row.webhook_host, row.webhook_ciphertext, row.webhook_iv, row.webhook_auth_tag, row.credential_key_version].join('|'))
  if (digest !== deps.envelopeHash) throw Error()
  const secret = decryptCrmCredentials({
    ciphertext: row.webhook_ciphertext, iv: row.webhook_iv, authTag: row.webhook_auth_tag, keyVersion: row.credential_key_version,
  }, deps.env.DOOR_BUILDER_WEBHOOK_ENCRYPTION_KEY ?? '')
  if (secret.destinationType !== HUBSPOT_DESTINATION_TYPE) throw Error()
  const target = validateWebhookUrl(secret.webhookUrl)
  if (row.webhook_host !== target.host || !/(^|\.)(hubapi|hubspot)\.com$/.test(target.host)) throw Error()
  return target
}

const stop = (status: number, error: string) => ({ status, body: { error } })
const reconcile = 'Check the PSW ledger and confirm receipt with Ianne. Do not retry.'

export async function pswOneTimeTest(db: SupabaseClient, authorization: string | undefined,
  body: { action?: unknown; dealerId?: unknown; confirm?: unknown }, deps = production) {
  try {
    if (!windowOpen(deps.env)) return stop(403, 'Test window closed.')
    const actor = await deps.authorize(authorization)
    if (!actor.authorized) return stop(actor.status, 'Sign in as a Super Admin.')
    if (!await isPswOperator(db, actor.userId)) return stop(403, 'Super Admin required.')
    const send = body.action === 'psw-test-send'
    if (body.dealerId !== DEALER || (!send && body.action !== 'psw-test-check') ||
      Object.keys(body).sort().join(',') !== (send ? 'action,confirm,dealerId' : 'action,dealerId') ||
      (send && body.confirm !== 'SEND HGI-PSW-1215 ONCE')) return stop(400, 'Invalid test request.')

    const payload = verifiedFixture()
    const target = await readTarget(db, deps)
    const prior = await db.from(LEDGER).select('id').eq('submission_id', TEST_ID).limit(1)
    const lead = await db.from('leads').select('id').eq('submission_id', TEST_ID).limit(1)
    if (prior.error || lead.error || prior.data?.length !== 0 || lead.data?.length !== 0) return stop(409, reconcile)
    if (!(await deps.check(target.host)).ok) return stop(409, 'Destination DNS check failed.')
    if (!windowOpen(deps.env)) return stop(403, 'Test window closed.')
    if (!send) return { status: 200, body: { notice: 'Saved destination verified. No test sent.' } }

    // The existing unique (dealer, destination type, submission, attempt) constraint
    // decides the winner, never the read above. Null payload prevents Portal resend.
    const claim = await db.from(LEDGER).insert({
      dealer_id: DEALER, destination_id: DESTINATION, submission_id: TEST_ID, destination_type: HUBSPOT_DESTINATION_TYPE,
      payload_format: PHA_HUBSPOT_PAYLOAD_FORMAT, destination_fingerprint: webhookFingerprint(target.href),
      requested_by: actor.userId, payload: null, delivery_status: 'attempting', attempt_number: 1,
      lease_expires_at: new Date(Date.now() + 120_000).toISOString(),
    }).select('id').single()
    if (claim.error || !claim.data?.id) return stop(409, reconcile)

    let outcome: AttemptOutcome
    try {
      const current = await readTarget(db, deps)
      if (target.href !== current.href || !windowOpen(deps.env)) throw Error()
      outcome = classifyTransportResult(await deps.post({
        url: current.href, pinnedHost: current.host, timeoutMs: 8000, body: payload,
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': TEST_ID },
      }))
    } catch {
      outcome = { kind: 'needs_review', errorCode: 'NETWORK_ERROR', httpStatus: null }
    }
    const status = outcome.kind === 'retry' ? 'failed' : outcome.kind
    const saved = await db.from(LEDGER).update({
      delivery_status: status, http_status: outcome.httpStatus, error_code: outcome.errorCode,
      updated_at: new Date().toISOString(), lease_expires_at: null,
    }).eq('id', claim.data.id).eq('dealer_id', DEALER).eq('submission_id', TEST_ID)
      .eq('attempt_number', 1).eq('delivery_status', 'attempting').select('delivery_status').single()
    if (saved.error || saved.data?.delivery_status !== status) return stop(503, reconcile)
    return { status: 200, body: { submissionId: TEST_ID, deliveryStatus: status, httpStatus: outcome.httpStatus,
      notice: status === 'succeeded' ? 'HubSpot accepted the test. Confirm receipt with Ianne.' : reconcile } }
  } catch {
    return stop(503, reconcile)
  }
}
