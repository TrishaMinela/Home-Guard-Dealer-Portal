import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import sharp from 'sharp'
import { generateWhiteLogo } from '../api/_lib/dealerLightLogo.ts'
import { convertSvgLogo, sanitizeLogoSvg } from '../api/_lib/logoSvg.ts'
import { logoResolutionWarning } from '../src/features/branding-studio/logoResolution.ts'
import { logoFileRule } from '../src/features/branding-studio/logoFileRules.ts'
import { sanitizeLogoSvg as sanitizeBrowserSvg } from '../src/features/branding-studio/logoSvg.ts'

async function pixels(png: Buffer) {
  return sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
}

function at(data: Buffer, width: number, x: number, y: number) {
  const offset = ((y * width) + x) * 4
  return Array.from(data.subarray(offset, offset + 4))
}

test('deterministic white conversion keeps transparency, interior detail, and native size', async () => {
  const source = await sharp({
    create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  }).composite([{
    input: Buffer.from('<svg width="64" height="64"><rect x="8" y="8" width="48" height="48" fill="#c41230"/><rect x="24" y="24" width="16" height="16" fill="#ffffff"/></svg>'),
  }]).png().toBuffer()
  const { png, usable, width, height } = await generateWhiteLogo(source, 'white')
  const { data, info } = await pixels(png)
  assert.equal(width, 64)
  assert.equal(height, 64)
  assert.equal(usable, true)
  assert.equal(at(data, info.width, 0, 0)[3], 0)
  assert.deepEqual(at(data, info.width, 12, 12).slice(0, 3), [255, 255, 255])
  assert.ok(at(data, info.width, 12, 12)[3] > 240)
  assert.deepEqual(at(data, info.width, 32, 32).slice(0, 3), [255, 255, 255])
  assert.ok(at(data, info.width, 32, 32)[3] > 240, 'interior lettering is recolored, not knocked out')
})

test('deterministic black conversion paints foreground black and keeps alpha edges', async () => {
  const source = await sharp({
    create: { width: 32, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  }).composite([{
    input: Buffer.from('<svg width="32" height="32"><circle cx="16" cy="16" r="10" fill="#1d4e89"/></svg>'),
  }]).png().toBuffer()
  const { png } = await generateWhiteLogo(source, 'black')
  const { data, info } = await pixels(png)
  assert.deepEqual(at(data, info.width, 16, 16).slice(0, 3), [0, 0, 0])
  assert.ok(at(data, info.width, 16, 16)[3] > 240)
  assert.equal(at(data, info.width, 0, 0)[3], 0)
})

test('opaque JPEG-like logos lose a flat background and keep native dimensions', async () => {
  const source = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#ffffff' } })
    .composite([{ input: Buffer.from('<svg width="40" height="20"><rect x="8" y="4" width="24" height="12" fill="#1f4d3a"/></svg>') }])
    .jpeg()
    .toBuffer()
  const { png, width, height } = await generateWhiteLogo(source, 'white')
  const meta = await sharp(png).metadata()
  const { data, info } = await pixels(png)
  assert.equal(width, 40)
  assert.equal(height, 20)
  assert.equal(meta.width, 40)
  assert.equal(meta.height, 20)
  assert.equal(at(data, info.width, 0, 0)[3], 0)
  assert.ok(at(data, info.width, 20, 10)[3] > 200)
  assert.deepEqual(at(data, info.width, 20, 10).slice(0, 3), [255, 255, 255])
})

test('SVG sanitizer strips scripts, handlers, foreignObject, and external refs', () => {
  const dirty = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10" onload="alert(1)"><script>alert(1)</script><foreignObject><div>x</div></foreignObject><a href="https://evil.example/x"><rect width="20" height="10" fill="#123456"/></a><use href="#mark"/></svg>`
  const clean = sanitizeLogoSvg(dirty)
  assert.doesNotMatch(clean, /script|onload|foreignObject|evil\.example/i)
  assert.match(clean, /href="#mark"/)
  assert.equal(sanitizeBrowserSvg(dirty).includes('script'), false)
})

test('SVG white and black conversion recolors paint and keeps viewBox', () => {
  const source = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40"><rect width="120" height="40" fill="none"/><path d="M4 4h40v32H4z" fill="#0F6E6E" stroke="#102418"/></svg>'
  const white = convertSvgLogo(source, 'white')
  const black = convertSvgLogo(source, 'black')
  assert.match(white.svg, /viewBox="0 0 120 40"/)
  assert.match(white.svg, /fill="#FFFFFF"/)
  assert.match(white.svg, /stroke="#FFFFFF"/)
  assert.match(white.svg, /fill="none"/)
  assert.match(black.svg, /fill="#000000"/)
  assert.equal(white.width, 120)
  assert.equal(white.height, 40)
})

test('generateWhiteLogo keeps SVG logos as SVG', async () => {
  const source = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="12" viewBox="0 0 24 12"><path fill="#14636a" d="M2 2h20v8H2z"/></svg>')
  const generated = await generateWhiteLogo(source, 'white')
  assert.equal(generated.format, 'svg')
  assert.equal(generated.contentType, 'image/svg+xml')
  assert.match(generated.bytes.toString('utf8'), /fill="#FFFFFF"/)
})

test('resolution warning appears for small sources and undersized display widths', () => {
  assert.match(logoResolutionWarning(320) ?? '', /320 px wide/)
  assert.equal(logoResolutionWarning(800), null)
  assert.match(logoResolutionWarning(500, 640) ?? '', /smaller than the 640 px/)
  assert.equal(logoResolutionWarning(800, 240), null)
})

test('sanitized SVG uploads are accepted', () => {
  assert.equal(logoFileRule({ type: 'image/svg+xml', size: 100, name: 'logo.svg' }).ok, true)
  assert.equal(logoFileRule({ type: 'image/png', size: 100, name: 'logo.png' }).ok, true)
})

test('generation never writes the original logo columns', async () => {
  const api = await readFile(new URL('../api/dealer-light-logo.ts', import.meta.url), 'utf8')
  assert.match(api, /logo_source_url/)
  assert.match(api, /previewOnly/)
  assert.doesNotMatch(api, /logo_url:/)
  assert.doesNotMatch(api, /update\(\{[^}]*\blogo_url\b/)
  const studio = await readFile(new URL('../src/pages/BrandingStudioPage.tsx', import.meta.url), 'utf8')
  assert.match(studio, /previewDefaultDealerLightLogo/)
  assert.match(studio, /The original file and the current variant selection were kept/)
  assert.doesNotMatch(studio, /setChoice\([^)]*generated/)
})
