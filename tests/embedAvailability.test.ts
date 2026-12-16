import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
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
    contentSecurityPolicy: '',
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

test('a plain 404 and a SPA 200 without embed cache are not a released embed', () => {
  const missing = classifyEmbedAvailability(
    probe({ status: 404, contentType: 'text/plain', body: 'NOT_FOUND', cacheControl: '', contentSecurityPolicy: '' }),
    probe({ status: 404, contentType: 'text/plain', body: 'The page could not be found NOT_FOUND', cacheControl: 'public, max-age=0', contentSecurityPolicy: '' }),
  )
  assert.equal(missing.state, 'not_released')
  const spa = classifyEmbedAvailability(
    deployedScript,
    probe({ cacheControl: 'no-cache, max-age=0, must-revalidate', contentSecurityPolicy: '' }),
  )
  assert.equal(spa.state, 'not_released', '200 HTML alone is the standalone shell')
})

test('frame-ancestors none, a listed origin, or no framing header all mean the embed is released', () => {
  for (const contentSecurityPolicy of [
    "frame-ancestors 'none'",
    'frame-ancestors https://eurotech.example https://www.eurotech.example',
    '',
  ]) {
    const report = classifyEmbedAvailability(deployedScript, probe({ contentSecurityPolicy }))
    assert.equal(report.state, 'released', contentSecurityPolicy || '(no header)')
    assert.equal(report.title, 'Embed can be installed')
    assert.doesNotMatch(`${report.title} ${report.message}`, /domain approval|\bActive\b|pull request/i)
  }
})

test('a framing block is not reported as a missing route', () => {
  const report = classifyEmbedAvailability(deployedScript, probe({
    contentSecurityPolicy: "frame-ancestors 'none'",
  }))
  assert.equal(report.state, 'released')
  assert.notEqual(report.state, 'not_released')
})

test('timeouts fail safe and do not use HTTP status alone', () => {
  const down = classifyEmbedAvailability(probe({ reached: false, status: 0, body: '' }), probe({}))
  assert.equal(down.state, 'not_verified')
  const scriptMissing = classifyEmbedAvailability(
    probe({ contentType: 'text/html', body: '<!doctype html><html>NOT_FOUND</html>', cacheControl: 'public' }),
    probe({ contentSecurityPolicy: "frame-ancestors 'none'" }),
  )
  assert.equal(scriptMissing.state, 'not_released')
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
      headers: {
        get: (name) => name === 'content-type'
          ? (script ? 'text/javascript' : 'text/html')
          : name === 'cache-control'
            ? 'private, no-store'
            : name === 'content-security-policy'
              ? "frame-ancestors 'none'"
              : null,
      },
      arrayBuffer: async () => new TextEncoder().encode(body).buffer,
    }
  }
  const report = await probeEmbedAvailability('euro-tech', fetchImpl, 1_000)
  assert.equal(report.state, 'released')
  assert.deepEqual(calls.sort(), [
    'GET https://www.hgidoorbuilder.com/door-builder-v1.js',
    'GET https://www.hgidoorbuilder.com/embed/euro-tech',
  ])
  const again = await probeEmbedAvailability('euro-tech', async () => { throw new Error('should use the cache') }, 1_000 + 1_000)
  assert.equal(again.state, 'released')
})

const releasedScript = `iframe[data-hgi-door]; postMessage({ type: "hgi:measure", version: 1 }); data?.type !== "hgi:height"`

test('Door Builder PR #71 at 3e9a926: embed without CSP is released, and the standalone shell is not', async () => {
  const calls: string[] = []
  const server: Server = createServer((request, response) => {
    const url = request.url ?? '/'
    calls.push(`${request.method} ${url}`)
    if (url === '/door-builder-v1.js') {
      response.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=300, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
      })
      response.end(releasedScript)
      return
    }
    if (url === '/embed/euro-tech' || url === '/embed/unknown-slug') {
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
      })
      response.end('<!doctype html><html><body>embed</body></html>')
      return
    }
    if (url === '/euro-tech') {
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, max-age=0, must-revalidate',
      })
      response.end('<!doctype html><html><body>standalone</body></html>')
      return
    }
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('NOT_FOUND')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('emulation server did not bind')
  const base = `http://127.0.0.1:${address.port}`
  const fetchImpl: AvailabilityFetch = async (url, init) => {
    const local = new URL(url)
    local.protocol = 'http:'
    local.host = `127.0.0.1:${address.port}`
    const response = await fetch(local, init)
    return response
  }
  try {
    clearEmbedAvailabilityCache()
    const released = await probeEmbedAvailability('euro-tech', fetchImpl, 5_000)
    assert.equal(released.state, 'released')
    assert.equal(released.title, 'Embed can be installed')
    assert.doesNotMatch(`${released.title} ${released.message}`, /domain approval|frame-ancestors|\bActive\b/i)
    assert.deepEqual(calls.filter((call) => call.startsWith('GET')).sort(), [
      'GET /door-builder-v1.js',
      'GET /embed/euro-tech',
    ])
    assert.equal(calls.some((call) => call.includes('/euro-tech') && !call.includes('/embed/')), false)

    const standaloneShell = classifyEmbedAvailability(
      probe({
        contentType: 'application/javascript; charset=utf-8',
        cacheControl: 'public, max-age=300, must-revalidate',
        contentSecurityPolicy: '',
        body: releasedScript,
      }),
      probe({
        contentType: 'text/html; charset=utf-8',
        cacheControl: 'no-cache, max-age=0, must-revalidate',
        contentSecurityPolicy: '',
        body: '<!doctype html><html><body>standalone</body></html>',
      }),
    )
    assert.equal(standaloneShell.state, 'not_released', '200 HTML with the standalone cache is not the embed')

    calls.length = 0
    server.removeAllListeners('request')
    server.on('request', (_request, response) => {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=0' })
      response.end('NOT_FOUND')
    })
    clearEmbedAvailabilityCache()
    const missing = await probeEmbedAvailability('euro-tech', fetchImpl, 9_000)
    assert.equal(missing.state, 'not_released')
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
  assert.ok(base)
})
