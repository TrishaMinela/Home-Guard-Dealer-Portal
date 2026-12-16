import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyEmbedAvailability, type HttpProbe } from '../src/features/visualizer-install/embedAvailability.ts'
import { clearEmbedAvailabilityCache, probeEmbedAvailability, type AvailabilityFetch } from '../api/_lib/embedAvailabilityProbe.ts'

const scriptBody = 'iframe[data-hgi-door]; postMessage({ type: "hgi:measure" }); type !== "hgi:height"'

function probe(partial: Partial<HttpProbe>): HttpProbe {
  return {
    reached: true,
    status: 200,
    contentType: 'text/html; charset=utf-8',
    cacheControl: 'private, no-store',
    contentSecurityPolicy: "frame-ancestors 'none'",
    body: '<!doctype html><html><body>embed</body></html>',
    ...partial,
  }
}

const deployedScript = probe({
  contentType: 'text/javascript; charset=utf-8',
  cacheControl: 'public, max-age=300',
  contentSecurityPolicy: '',
  body: scriptBody,
})

test('a plain 404 and a SPA 200 without embed headers are not a deployed embed', () => {
  const missing = classifyEmbedAvailability(
    probe({ status: 404, contentType: 'text/plain', body: 'NOT_FOUND', cacheControl: '', contentSecurityPolicy: '' }),
    probe({ status: 404, contentType: 'text/plain', body: 'The page could not be found NOT_FOUND', cacheControl: 'public, max-age=0', contentSecurityPolicy: '' }),
  )
  assert.equal(missing.state, 'not_deployed')
  const spa = classifyEmbedAvailability(
    deployedScript,
    probe({ cacheControl: 'no-cache, max-age=0, must-revalidate', contentSecurityPolicy: '' }),
  )
  assert.equal(spa.state, 'not_deployed', '200 HTML alone is the standalone shell')
})

test('a private embed page with no frame-ancestors header is not an unapproved embed', () => {
  const report = classifyEmbedAvailability(deployedScript, probe({
    cacheControl: 'private, no-store',
    contentSecurityPolicy: '',
  }))
  assert.equal(report.state, 'not_deployed')
})

test('frame-ancestors none means the route exists and the dealer is not approved', () => {
  const report = classifyEmbedAvailability(deployedScript, probe({}))
  assert.equal(report.state, 'domain_approval_required')
  assert.equal(report.title, 'Domain approval required')
  assert.doesNotMatch(`${report.title} ${report.message}`, /\bActive\b/)
})

test('https frame-ancestors means the embed can be installed on those origins only', () => {
  const report = classifyEmbedAvailability(deployedScript, probe({
    contentSecurityPolicy: 'frame-ancestors https://eurotech.example https://www.eurotech.example',
  }))
  assert.equal(report.state, 'available')
  assert.deepEqual(report.framingOrigins, ['https://eurotech.example', 'https://www.eurotech.example'])
  assert.doesNotMatch(`${report.title} ${report.message}`, /\bActive\b/)
})

test('timeouts and unreadable ancestor lists fail safe', () => {
  const down = classifyEmbedAvailability(probe({ reached: false, status: 0, body: '' }), probe({}))
  assert.equal(down.state, 'not_verified')
  const messy = classifyEmbedAvailability(deployedScript, probe({ contentSecurityPolicy: "frame-ancestors 'self' https://example.com" }))
  assert.equal(messy.state, 'not_verified')
})

test('the probe only GETs the production script and embed path', async () => {
  clearEmbedAvailabilityCache()
  const calls: string[] = []
  const fetchImpl: AvailabilityFetch = async (url, init) => {
    calls.push(`${init.method} ${url}`)
    const script = url.endsWith('/door-builder-v1.js')
    const body = script ? scriptBody : '<!doctype html><html></html>'
    return {
      status: 200,
      headers: { get: (name) => name === 'content-type' ? (script ? 'text/javascript' : 'text/html') : name === 'cache-control' ? 'private, no-store' : name === 'content-security-policy' ? "frame-ancestors 'none'" : null },
      arrayBuffer: async () => new TextEncoder().encode(body).buffer,
    }
  }
  const report = await probeEmbedAvailability('euro-tech', fetchImpl, 1_000)
  assert.equal(report.state, 'domain_approval_required')
  assert.deepEqual(calls.sort(), [
    'GET https://www.hgidoorbuilder.com/door-builder-v1.js',
    'GET https://www.hgidoorbuilder.com/embed/euro-tech',
  ])
  const again = await probeEmbedAvailability('euro-tech', async () => { throw new Error('should use the cache') }, 1_000 + 1_000)
  assert.equal(again.state, 'domain_approval_required')
})
