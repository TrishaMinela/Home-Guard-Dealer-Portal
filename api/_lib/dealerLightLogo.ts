import sharp from 'sharp'
import { convertSvgLogo, looksLikeSvg, type LogoTone } from './logoSvg.js'

const MAX_SOURCE_BYTES = 5 * 1024 * 1024

export type { LogoTone }

export type GeneratedLogo = {
  bytes: Buffer
  png: Buffer
  usable: boolean
  format: 'png' | 'svg'
  contentType: 'image/png' | 'image/svg+xml'
  width: number
  height: number
}

export type GeneratedWhiteLogo = GeneratedLogo

const SOURCE_LOGO_PATH = /^\/storage\/v1\/object\/public\/dealer-logos\/([^/]+)\/(logo|logo-source)\.(png|jpg|jpeg|webp|svg)$/
const SECONDARY_LOGO_PATH = /^\/storage\/v1\/object\/public\/dealer-logos\/([^/]+)\/(logo-secondary|logo-secondary-source)\.(png|jpg|jpeg|webp|svg)$/

export function validatePrimaryLogoUrl(value: string, dealerId: string, supabaseUrl: string): URL {
  const logoUrl = new URL(value)
  const expectedOrigin = new URL(supabaseUrl).origin
  const path = decodeURIComponent(logoUrl.pathname)
  const match = path.match(SOURCE_LOGO_PATH)
  const allowedQuery = logoUrl.search === '' || /^\?v=[0-9]+$/.test(logoUrl.search)
  if (
    logoUrl.protocol !== 'https:'
    || logoUrl.origin !== expectedOrigin
    || logoUrl.username
    || logoUrl.password
    || logoUrl.hash
    || !match
    || match[1] !== dealerId
    || !allowedQuery
  ) {
    throw new Error('Primary logo is not an approved dealer-logo asset.')
  }
  return logoUrl
}

export function validateSecondaryLogoUrl(value: string, dealerId: string, supabaseUrl: string): URL {
  const logoUrl = new URL(value)
  const expectedOrigin = new URL(supabaseUrl).origin
  const path = decodeURIComponent(logoUrl.pathname)
  const match = path.match(SECONDARY_LOGO_PATH)
  const allowedQuery = logoUrl.search === '' || /^\?v=[0-9]+$/.test(logoUrl.search)
  if (
    logoUrl.protocol !== 'https:'
    || logoUrl.origin !== expectedOrigin
    || logoUrl.username
    || logoUrl.password
    || logoUrl.hash
    || !match
    || match[1] !== dealerId
    || !allowedQuery
  ) {
    throw new Error('Second logo is not an approved dealer-logo asset.')
  }
  return logoUrl
}

function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number) {
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2)
}

function sampleBackground(data: Buffer, width: number, height: number) {
  const points = [
    [0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1],
    [Math.floor(width / 2), 0], [Math.floor(width / 2), height - 1],
    [0, Math.floor(height / 2)], [width - 1, Math.floor(height / 2)],
  ]
  let r = 0
  let g = 0
  let b = 0
  for (const [x, y] of points) {
    const offset = (y * width + x) * 4
    r += data[offset]
    g += data[offset + 1]
    b += data[offset + 2]
  }
  return [r / points.length, g / points.length, b / points.length] as const
}

function coverageAlpha(distance: number, inner: number, outer: number) {
  if (distance <= inner) return 0
  if (distance >= outer) return 255
  return Math.max(0, Math.min(255, Math.round(((distance - inner) / (outer - inner)) * 255)))
}

function visibleInk(output: Buffer) {
  let ink = 0
  for (let offset = 3; offset < output.length; offset += 4) {
    if (output[offset] >= 16) ink += 1
  }
  return ink
}

/**
 * Deterministic white/black conversion. Foreground pixels keep their coverage (alpha or
 * distance from a flat background) and are painted pure white or pure black. Interior
 * lettering is never knocked out, and the canvas is never resized.
 */
export async function generateWhiteLogo(source: Buffer, tone: LogoTone = 'white'): Promise<GeneratedLogo> {
  if (!source.length || source.length > MAX_SOURCE_BYTES) throw new Error('Primary logo size is invalid.')

  if (looksLikeSvg(source)) {
    const converted = convertSvgLogo(source, tone)
    const bytes = Buffer.from(converted.svg, 'utf8')
    return {
      bytes,
      png: bytes,
      usable: converted.svg.length > 0,
      format: 'svg',
      contentType: 'image/svg+xml',
      width: converted.width,
      height: converted.height,
    }
  }

  const { data, info } = await sharp(source, { limitInputPixels: 24_000_000, unlimited: false })
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const width = info.width
  const height = info.height
  let transparentPixels = 0
  for (let offset = 3; offset < data.length; offset += 4) {
    if (data[offset] < 250) transparentPixels += 1
  }
  const hasTransparency = transparentPixels > Math.max(8, (width * height) * 0.002)
  const background = sampleBackground(data, width, height)
  const jpegLike = !hasTransparency
  const inner = jpegLike ? 14 : 18
  const outer = jpegLike ? 42 : 48
  const ink = tone === 'black' ? 0 : 255
  const output = Buffer.alloc(data.length)

  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = data[offset + 3]
    let coverage = 0
    if (hasTransparency) {
      coverage = alpha
    } else {
      const distance = colorDistance(data[offset], data[offset + 1], data[offset + 2], background[0], background[1], background[2])
      coverage = coverageAlpha(distance, inner, outer)
      if (alpha < 255) coverage = Math.round(coverage * (alpha / 255))
    }
    if (coverage <= 0) continue
    output[offset] = ink
    output[offset + 1] = ink
    output[offset + 2] = ink
    output[offset + 3] = coverage
  }

  const png = await sharp(output, { raw: { width, height, channels: 4 } })
    .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false })
    .toBuffer()
  return {
    bytes: png,
    png,
    usable: visibleInk(output) > 0,
    format: 'png',
    contentType: 'image/png',
    width,
    height,
  }
}

export const generateLogoVariant = generateWhiteLogo
