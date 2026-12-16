import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import {
  PSW_SOURCE_BRANDS,
  embedOriginsMergeInstructions,
  embedSnippet,
  embedVisualizerUrl,
  planAddEmbedOrigin,
  standaloneVisualizerUrl,
  validateEmbedOrigin,
} from '../src/features/visualizer-install/embedInstall.ts'
import {
  createMemoryEmbedOriginStore,
  embedOriginAccess,
  executeDealerEmbedOriginRequest,
} from '../api/_lib/dealerEmbedOrigins.ts'

const euro = `<iframe
  data-hgi-door
  title="Find and customize your door"
  src="https://www.hgidoorbuilder.com/embed/euro-tech"
  width="100%"
  height="820"
  style="display:block;border:0"
  allow="camera"
  referrerpolicy="no-referrer">
</iframe>
<script defer src="https://www.hgidoorbuilder.com/door-builder-v1.js"></script>`

const dealerA = '11111111-1111-4111-8111-111111111111'
const dealerB = '22222222-2222-4222-8222-222222222222'

test('euro-tech snippet matches the embed contract and the standalone URL is unchanged', () => {
  assert.equal(standaloneVisualizerUrl('euro-tech'), 'https://www.hgidoorbuilder.com/euro-tech')
  assert.equal(embedSnippet('euro-tech', 'peoriasiding'), euro)
  assert.equal(embedVisualizerUrl('euro-tech', 'peoriasiding'), 'https://www.hgidoorbuilder.com/embed/euro-tech')
  assert.doesNotMatch(euro, /webhook|hubspot|zapier|secret|password|token/i)
  assert.doesNotMatch(euro, /pull request|ready to copy|ready to install/i)
})

test('psw embed URLs use exactly one approved source, and other dealers ignore source', () => {
  assert.deepEqual(PSW_SOURCE_BRANDS.map((brand) => brand.id), [
    'peoriasiding',
    'cramersiding',
    'jbdsiding',
    'americansidingandwindow',
    'stjoesiding',
    'prairiehomealliance',
  ])
  for (const brand of PSW_SOURCE_BRANDS) {
    const src = `https://www.hgidoorbuilder.com/embed/psw?source=${brand.id}`
    assert.equal(embedVisualizerUrl('psw', brand.id), src)
    assert.match(embedSnippet('psw', brand.id), new RegExp(`src="${src.replace('?', '\\?')}"`))
  }
  assert.equal(embedVisualizerUrl('psw', 'not-a-brand'), 'https://www.hgidoorbuilder.com/embed/psw')
  assert.equal(embedVisualizerUrl('psw', null), 'https://www.hgidoorbuilder.com/embed/psw')
  assert.equal(embedVisualizerUrl('euro-tech', 'peoriasiding'), 'https://www.hgidoorbuilder.com/embed/euro-tech')
  assert.equal(standaloneVisualizerUrl('psw'), 'https://www.hgidoorbuilder.com/psw')
})

test('origin checks accept exact HTTPS origins and reject wildcards, paths, credentials and HTTP', () => {
  assert.equal(validateEmbedOrigin('https://www.example.com').ok, true)
  assert.equal(validateEmbedOrigin('https://eurotech.example').ok, true)
  assert.equal(validateEmbedOrigin('https://doors.example:8443').ok, true)
  assert.equal(validateEmbedOrigin('https://doors.example:65535').ok, true)
  const rejected = [
    'http://example.com',
    'https://*.example.com',
    'https://example.com/path',
    'https://example.com/',
    'https://user:pass@example.com',
    'https://example.com?x=1',
    'https://example.com#frag',
    'https://Example.com',
    'https://example.com:443',
    'https://example.com:0',
    'https://example.com:65536',
    'https://example.com:99999',
    'https://.example.com',
    'https://example..com',
    '',
    'not a url',
  ]
  for (const value of rejected) {
    const result = validateEmbedOrigin(value)
    assert.equal(result.ok, false, value)
  }
  assert.equal(planAddEmbedOrigin(['https://eurotech.example'], 'https://eurotech.example').ok, false)
  const many = Array.from({ length: 32 }, (_, index) => `https://site${index}.example`)
  assert.equal(planAddEmbedOrigin(many, 'https://extra.example').ok, false)
})

test('embed domains reuse the marketing context function instead of adding a Vercel function', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { rewrites: { source: string; destination: string }[] }
  const rule = config.rewrites.find((item) => item.source === '/api/dealer-embed-origins')
  assert.equal(rule?.destination, '/api/dealer-marketing-context?resource=embed-origins')
  const availability = config.rewrites.find((item) => item.source === '/api/dealer-embed-availability')
  assert.equal(availability?.destination, '/api/dealer-marketing-context?resource=embed-availability')
  assert.ok(config.rewrites.findIndex((item) => item.source === '/api/dealer-embed-origins') < config.rewrites.findIndex((item) => item.source === '/(.*)'))
  const functions = readdirSync(new URL('../api/', import.meta.url)).filter((file) => file.endsWith('.ts'))
  assert.equal(functions.includes('dealer-embed-origins.ts'), false)
  assert.ok(functions.length <= 12, `${functions.length} Vercel functions`)
})

test('merge steps name one dealer and are not a replacement for HGI_EMBED_ORIGINS', () => {
  const note = embedOriginsMergeInstructions('euro-tech', ['https://eurotech.example', 'https://www.eurotech.example'])
  assert.match(note, /Do not paste it over that setting/)
  assert.match(note, /Keep every dealer key/)
  assert.match(note, /https:\/\/eurotech\.example/)
  assert.match(note, /https:\/\/www\.eurotech\.example/)
  assert.throws(() => JSON.parse(note))
  assert.doesNotMatch(note, /\{"euro-tech"/)
  assert.deepEqual(embedOriginAccess({ isHomeGuardAdmin: true, isBillingAccessManager: true }), { allowed: true })
  for (const input of [
    { isHomeGuardAdmin: true, isBillingAccessManager: false },
    { isHomeGuardAdmin: false, isBillingAccessManager: true },
    { isHomeGuardAdmin: false, isBillingAccessManager: false },
  ]) {
    const access = embedOriginAccess(input)
    assert.equal(access.allowed, false)
  }
})

function command(store: ReturnType<typeof createMemoryEmbedOriginStore>, overrides: Partial<Parameters<typeof executeDealerEmbedOriginRequest>[0]> = {}) {
  return executeDealerEmbedOriginRequest({
    method: 'GET',
    dealerId: dealerA,
    authorize: async () => ({ authorized: true, userId: '33333333-3333-4333-8333-333333333333' }),
    store,
    ...overrides,
  })
}

test('domain saves stay pending, stay on one dealer, and do not run when storage is missing', async () => {
  const store = createMemoryEmbedOriginStore({ dealers: new Set([dealerA, dealerB]) })
  const added = await command(store, { method: 'POST', action: 'add', origin: 'https://eurotech.example' })
  assert.equal(added.status, 200)
  assert.equal(added.body.portalSyncsToDoorBuilder, false)
  assert.equal(added.body.enforcement, 'door_builder_hgi_embed_origins')
  assert.equal(added.body.origins.length, 1)
  assert.equal(added.body.origins[0]?.status, 'pending_release')
  assert.equal(added.body.origins[0]?.statusLabel, 'Recorded in Portal — not enforced')
  assert.match(added.body.notice, /does not update Vercel/)
  assert.equal(JSON.stringify(added.body).includes('"active"'), false)

  const other = await command(store, { dealerId: dealerB })
  assert.deepEqual(other.body.origins, [])
  const own = await command(store)
  assert.equal(own.body.origins[0]?.origin, 'https://eurotech.example')

  const denied = await command(store, { authorize: async () => ({ authorized: false, status: 403, message: 'Super Admin access is required to manage embed domains.' }) })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.origins.length, 0)

  const wildcard = await command(store, { method: 'POST', action: 'add', origin: 'https://*.example.com' })
  assert.equal(wildcard.status, 400)
  assert.equal(store.rows.length, 1)

  const missing = createMemoryEmbedOriginStore({ dealers: new Set([dealerA]), storageReady: false })
  const blocked = await command(missing, { method: 'POST', action: 'add', origin: 'https://eurotech.example' })
  assert.equal(blocked.status, 503)
  assert.equal(blocked.body.storageReady, false)
  assert.equal(blocked.body.saved, false)
  assert.equal(missing.rows.length, 0)
})
