import { isPswOperator, pswOneTimeTest, windowOpen } from './pswOneTimeTest.js'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { authorizeHgiAdmin } from './authorizeHgiAdmin.js'
import { decryptCrmCredentials, encryptCrmCredentials } from './dealerCrmIntegration.js'
import { executeHubSpotWebhookRequest, type WebhookEnvelope } from './dealerHubSpotWebhookPolicy.js'
import { createSupabaseHubSpotDestinationStore, type HubSpotAdminClient } from './dealerHubSpotWebhookStore.js'
import { checkWebhookHost, postWebhookJson } from './safeWebhookTransport.js'

// Served as /api/dealer-hubspot-webhook through a vercel.json rewrite to the
// existing /api/dealer-door-builder-webhook function (?resource=hubspot), so
// no new Vercel function is added. Super Admin only. Saves, removes and turns
// on/off Prairie Home Alliance's direct HubSpot webhook, and validates an address
// (dry run: URL rules + DNS lookup, nothing sent). The isolated PSW test below never enables normal delivery.

type JsonResponse = ServerResponse<IncomingMessage> & { json?: (value: unknown) => void }
type RequestBody = { action?: unknown; dealerId?: unknown; webhookUrl?: unknown; enabled?: unknown; confirm?: unknown; deliveryId?: unknown }

const MAX_BODY_BYTES = 8 * 1024
const EXPECTED_PROJECT_REF = 'udbcnpjtwhmjzpjjhoph'

function send(response: JsonResponse, status: number, value: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'private, no-store, max-age=0')
  if (response.json) response.json(value)
  else response.end(JSON.stringify(value))
}

async function readBody(request: IncomingMessage): Promise<RequestBody> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > MAX_BODY_BYTES) throw new Error('REQUEST_TOO_LARGE')
    chunks.push(buffer)
  }
  if (!chunks.length) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as RequestBody } catch { throw new Error('INVALID_JSON') }
}

function encrypt(plaintext: { destinationType: string; webhookUrl: string }, key: string): WebhookEnvelope {
  const envelope = encryptCrmCredentials(plaintext, key)
  return { ciphertext: envelope.ciphertext, iv: envelope.iv, authTag: envelope.authTag, keyVersion: envelope.keyVersion }
}

export async function handleDealerHubSpotWebhook(request: IncomingMessage, response: JsonResponse) {
  if (request.method !== 'GET' && request.method !== 'POST') return send(response, 405, { error: 'Method not allowed.' })
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceRoleKey) return send(response, 500, { error: 'HubSpot webhook settings are not configured.' })
  try {
    if (new URL(supabaseUrl).hostname.split('.')[0] !== EXPECTED_PROJECT_REF) return send(response, 500, { error: 'HubSpot webhook settings are not configured for HGI Portal Dev.' })
  } catch {
    return send(response, 500, { error: 'HubSpot webhook settings are not configured.' })
  }
  let body: RequestBody = {}
  if (request.method === 'POST') {
    try { body = await readBody(request) } catch (error) {
      const tooLarge = error instanceof Error && error.message === 'REQUEST_TOO_LARGE'
      return send(response, tooLarge ? 413 : 400, { error: tooLarge ? 'The request is too large.' : 'The request could not be read.' })
    }
  }
  const parsedUrl = new URL(request.url ?? '/', 'https://portal.local')
  const dealerId = typeof body.dealerId === 'string' ? body.dealerId : parsedUrl.searchParams.get('dealerId') ?? ''
  const authorization = Array.isArray(request.headers.authorization) ? request.headers.authorization[0] : request.headers.authorization
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  if (body.action === 'psw-test-check' || body.action === 'psw-test-send') {
    const test = await pswOneTimeTest(admin, authorization, body)
    return send(response, test.status, test.body)
  }
  const result = await executeHubSpotWebhookRequest({
    method: request.method,
    dealerId,
    action: body.action,
    webhookUrl: body.webhookUrl,
    enabled: body.enabled,
    confirm: body.confirm,
    deliveryId: body.deliveryId,
    authorization,
    authorize: authorizeHgiAdmin,
    store: createSupabaseHubSpotDestinationStore(admin as unknown as HubSpotAdminClient),
    encryptionKey: process.env.DOOR_BUILDER_WEBHOOK_ENCRYPTION_KEY,
    encrypt,
    decrypt: (envelope, key) => decryptCrmCredentials({ ...envelope, keyVersion: envelope.keyVersion }, key) as Record<string, unknown>,
    checkHost: (host) => checkWebhookHost(host),
    post: postWebhookJson,
  })
  if (request.method === 'GET' && result.status === 200 && result.body.available === true && windowOpen(process.env)) {
    const actor = await authorizeHgiAdmin(authorization)
    if (actor.authorized && await isPswOperator(admin, actor.userId)) result.body.pswTestAvailable = true
  }
  return send(response, result.status, result.body)
}
