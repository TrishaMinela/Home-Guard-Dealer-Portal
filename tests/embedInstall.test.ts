import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import {
  PSW_SOURCE_BRANDS,
  embedSnippet,
  embedVisualizerUrl,
  standaloneVisualizerUrl,
} from '../src/features/visualizer-install/embedInstall.ts'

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

test('availability reuses the marketing context function instead of adding a Vercel function', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { rewrites: { source: string; destination: string }[] }
  assert.equal(config.rewrites.some((item) => item.source === '/api/dealer-embed-origins'), false)
  const availability = config.rewrites.find((item) => item.source === '/api/dealer-embed-availability')
  assert.equal(availability?.destination, '/api/dealer-marketing-context?resource=embed-availability')
  assert.ok(config.rewrites.findIndex((item) => item.source === '/api/dealer-embed-availability') < config.rewrites.findIndex((item) => item.source === '/(.*)'))
  const functions = readdirSync(new URL('../api/', import.meta.url)).filter((file) => file.endsWith('.ts'))
  assert.equal(functions.includes('dealer-embed-origins.ts'), false)
  assert.equal(functions.includes('dealer-embed-availability.ts'), false)
  assert.ok(functions.length <= 13, `${functions.length} Vercel functions`)
})
