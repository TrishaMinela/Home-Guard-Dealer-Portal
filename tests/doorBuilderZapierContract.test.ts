import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildSampleZapierLead, DEFAULT_SAMPLE_CONTACT, doorBuilderLeadSource, DOOR_BUILDER_ZAPIER_FIELDS, sampleContactFromInput } from '../api/_lib/sampleDoorBuilderLead.ts'
import { executeDoorBuilderWebhookRequest, type DoorBuilderWebhookStore, type WebhookEnvelope } from '../api/_lib/doorBuilderWebhookPolicy.ts'
import { decryptCrmCredentials, encryptCrmCredentials } from '../api/_lib/dealerCrmIntegration.ts'

const contract = JSON.parse(readFileSync(new URL('./fixtures/doorBuilderZapierContract.json', import.meta.url), 'utf8')) as {
  fields: string[]
  types: Record<string, string>
  sampleDoorFields: Record<string, string>
  omittedFromDealerWebhook: string[]
}

const contact = sampleContactFromInput(DEFAULT_SAMPLE_CONTACT)

function sampleFor(dealer: { slug: string; companyName: string }) {
  return buildSampleZapierLead({
    contact,
    dealer: { ...dealer, leadSource: doorBuilderLeadSource(dealer.slug) },
    submittedAt: '2026-11-30T16:14:00.000Z',
  })
}

function containsUrl(value: unknown): boolean {
  if (typeof value === 'string') return /https?:\/\//i.test(value)
  if (Array.isArray(value)) return value.some(containsUrl)
  if (value && typeof value === 'object') return Object.values(value).some(containsUrl)
  return false
}

test('the sample has the same keys and types as a real dealer webhook body, plus test: true', () => {
  const payload = sampleFor({ slug: 'harbor-pine', companyName: 'Harbor & Pine Windows' })
  assert.deepEqual(Object.keys(payload).sort(), [...contract.fields, 'test'].sort())
  assert.deepEqual([...DOOR_BUILDER_ZAPIER_FIELDS], contract.fields)
  for (const field of contract.fields) {
    assert.equal(typeof payload[field as keyof typeof payload], contract.types[field], field)
    assert.notEqual(payload[field as keyof typeof payload], null, field)
    assert.notEqual(payload[field as keyof typeof payload], undefined, field)
  }
  assert.equal(payload.test, true)
  assert.equal(typeof payload.test, 'boolean')
  for (const [field, value] of Object.entries(contract.sampleDoorFields)) {
    assert.equal(payload[field as keyof typeof payload], value, field)
  }
  for (const omitted of contract.omittedFromDealerWebhook) assert.equal(omitted in payload, false, omitted)
  assert.equal(containsUrl(payload), false)
  assert.equal(payload.dealer_name, 'Harbor & Pine Windows')
  assert.equal(payload.dealer_slug, 'harbor-pine')
  assert.equal(payload.lead_source, 'harbor-pine-door-builder-lead')
  assert.equal(payload.email, 'sample.lead@example.com')
  assert.equal(payload.phone, '555-010-0142')
  assert.equal(payload.postal_code, '44101')
  assert.equal(payload.first_name, 'Alex')
  assert.equal(payload.last_name, 'Sample')
})

test('lead source follows the selected dealer, including AB and WDM', () => {
  assert.equal(sampleFor({ slug: 'americas-best-windows-and-doors', companyName: "America's Best Windows and Doors" }).lead_source, 'AB')
  assert.equal(sampleFor({ slug: 'wdm', companyName: 'Windows Doors & More' }).lead_source, 'WDM')
  const other = sampleFor({ slug: 'north-side', companyName: 'North Side' })
  assert.equal(other.lead_source, 'north-side-door-builder-lead')
  assert.equal(other.dealer_slug, 'north-side')
  assert.notEqual(other.dealer_slug, 'americas-best-windows-and-doors')
})

const KEY = Buffer.alloc(32, 7).toString('base64')
const HOOK = 'https://hooks.zapier.com/hooks/catch/123456/abcdefgh/'
const OTHER_HOOK = 'https://hooks.zapier.com/hooks/catch/654321/zyxwvuts/'
const DEALER_ID = '11111111-1111-4111-8111-111111111111'
const ACTOR = '22222222-2222-4222-8222-222222222222'

function encrypt(webhookUrl: string, key: string): WebhookEnvelope {
  const envelope = encryptCrmCredentials({ webhookUrl }, key)
  return { ciphertext: envelope.ciphertext, iv: envelope.iv, authTag: envelope.authTag, keyVersion: envelope.keyVersion }
}

test('the connection test calls only the selected dealer webhook and does not write a lead', async () => {
  const calls: string[] = []
  const fetches: string[] = []
  const store: DoorBuilderWebhookStore = {
    async findDealer(dealerId) {
      calls.push(`dealer:${dealerId}`)
      if (dealerId !== DEALER_ID) return null
      return { id: DEALER_ID, companyName: 'Harbor & Pine Windows', slug: 'harbor-pine' }
    },
    async findWebhook() { return null },
    async readSecret() {
      calls.push('read-secret')
      return { webhookId: 'webhook-1', envelope: encrypt(HOOK, KEY), maskedUrl: 'https://hooks.zapier.com/hooks/catch/12••••/••••/' }
    },
    async writeWebhook() { calls.push('write'); return 'saved' },
    async removeWebhook() { calls.push('remove'); return true },
    async recordTest() { calls.push('record-test') },
    async listAudit() { return [] },
    async listFailures() { return [] },
    async claimRetry() { calls.push('claim-retry'); return { result: 'not_failed' } },
    async finishRetry() { calls.push('finish-retry') },
  }
  const fetchImpl: typeof fetch = async (url, init) => {
    const target = String(url)
    fetches.push(target)
    assert.equal(target, HOOK)
    assert.notEqual(target, OTHER_HOOK)
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    assert.equal(body.dealer_slug, 'harbor-pine')
    assert.equal(body.dealer_name, 'Harbor & Pine Windows')
    assert.equal(body.lead_source, 'harbor-pine-door-builder-lead')
    assert.equal(body.email, 'sample.lead@example.com')
    assert.equal(body.full_name, 'Alex Sample')
    assert.equal(body.test, true)
    assert.equal(containsUrl(body), false)
    return new Response(JSON.stringify({ status: 'success', id: '019a1b2c-sample-test', request_id: 'req-should-not-win' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const result = await executeDoorBuilderWebhookRequest({
    method: 'POST',
    dealerId: DEALER_ID,
    action: 'test',
    confirm: true,
    contact: { fullName: 'Pat Customer', email: 'pat.customer@gmail.com', phone: '555-010-0199', postalCode: '10001' },
    authorization: 'Bearer manager',
    authorize: async () => ({ authorized: true, userId: ACTOR }),
    store,
    fetchImpl,
    encryptionConfigured: true,
    encryptionKey: KEY,
    encrypt,
    decrypt: (envelope, key) => {
      const parsed = decryptCrmCredentials(envelope, key) as { webhookUrl: string }
      return parsed.webhookUrl
    },
    now: () => new Date('2026-11-30T16:14:00.000Z'),
  })
  assert.equal(result.status, 200)
  assert.deepEqual(fetches, [HOOK])
  assert.deepEqual(calls.filter((call) => call !== 'dealer:' + DEALER_ID && call !== 'read-secret'), ['record-test'])
  assert.equal(calls.includes('write'), false)
  assert.equal(calls.includes('claim-retry'), false)
  const testResult = result.body.test as { accepted: boolean; httpStatus: number; zapierStatus: string; zapierId: string; message: string; payload: Record<string, unknown> }
  assert.equal(testResult.accepted, true)
  assert.equal(testResult.httpStatus, 200)
  assert.equal(testResult.zapierStatus, 'success')
  assert.equal(testResult.zapierId, '019a1b2c-sample-test')
  assert.match(testResult.message, /check your Zap history/)
  assert.equal(testResult.payload.dealer_slug, 'harbor-pine')
  assert.equal(JSON.stringify(result.body).includes('abcdefgh'), false)
})

test('a rejected mock response is reported and still calls only that webhook', async () => {
  const fetches: string[] = []
  const store: DoorBuilderWebhookStore = {
    async findDealer() { return { id: DEALER_ID, companyName: 'Windows Doors & More', slug: 'wdm' } },
    async findWebhook() { return null },
    async readSecret() { return { webhookId: 'webhook-1', envelope: encrypt(OTHER_HOOK, KEY), maskedUrl: 'masked' } },
    async writeWebhook() { throw new Error('unexpected write') },
    async removeWebhook() { throw new Error('unexpected remove') },
    async recordTest(input) { assert.equal(input.accepted, false); assert.equal(input.httpStatus, 500) },
    async listAudit() { return [] },
    async listFailures() { return [] },
    async claimRetry() { throw new Error('unexpected retry') },
    async finishRetry() { throw new Error('unexpected finish') },
  }
  const result = await executeDoorBuilderWebhookRequest({
    method: 'POST',
    dealerId: DEALER_ID,
    action: 'test',
    confirm: true,
    authorization: 'Bearer manager',
    authorize: async () => ({ authorized: true, userId: ACTOR }),
    store,
    fetchImpl: async (url) => {
      fetches.push(String(url))
      return new Response(JSON.stringify({ status: 'error' }), { status: 500 })
    },
    encryptionConfigured: true,
    encryptionKey: KEY,
    encrypt,
    decrypt: (envelope, key) => (decryptCrmCredentials(envelope, key) as { webhookUrl: string }).webhookUrl,
    now: () => new Date('2026-11-30T16:14:00.000Z'),
  })
  assert.deepEqual(fetches, [OTHER_HOOK])
  const testResult = result.body.test as { accepted: boolean; httpStatus: number; zapierStatus: string; message: string; payload: Record<string, string> }
  assert.equal(testResult.accepted, false)
  assert.equal(testResult.httpStatus, 500)
  assert.equal(testResult.zapierStatus, 'error')
  assert.match(testResult.message, /HTTP 500/)
  assert.equal(testResult.payload.lead_source, 'WDM')
  assert.equal(testResult.payload.dealer_slug, 'wdm')
  assert.equal(testResult.payload.dealer_name, 'Windows Doors & More')
})
