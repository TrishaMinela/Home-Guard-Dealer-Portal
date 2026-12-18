/** Safe SVG logo handling: strip executable markup, then recolor visible paint to white or black. */

export type LogoTone = 'white' | 'black'

const MAX_SVG_BYTES = 5 * 1024 * 1024

const BLOCKED_TAGS = /<\/?(?:script|foreignObject|iframe|embed|object|link|meta|base|handler|listener)\b[^>]*>/gi
const BLOCKED_PAIR = /<(script|foreignObject|iframe|embed|object|handler)\b[\s\S]*?<\/\1>/gi
const EVENT_ATTR = /\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi
const EXTERNAL_REF = /\s+(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi
const JS_URL = /(?:javascript|data\s*:\s*text\/html)\s*:/i

export function looksLikeSvg(source: Buffer | string) {
  const text = (typeof source === 'string' ? source : source.subarray(0, 512).toString('utf8')).trim()
  return text.startsWith('<svg') || text.startsWith('<?xml') && /<svg[\s>]/i.test(text)
}

function isSafeRef(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return true
  if (trimmed.startsWith('#')) return true
  if (trimmed.startsWith('data:image/')) return true
  return false
}

/** Removes scripts, event handlers, foreignObject, and external references. Throws when the file is not a usable SVG. */
export function sanitizeLogoSvg(input: string): string {
  if (!input || input.length > MAX_SVG_BYTES) throw new Error('SVG logo size is invalid.')
  let svg = input.replace(/^\uFEFF/, '').trim()
  if (!/<svg[\s>]/i.test(svg)) throw new Error('This file is not an SVG logo.')
  svg = svg.replace(BLOCKED_PAIR, '')
  svg = svg.replace(BLOCKED_TAGS, '')
  svg = svg.replace(EVENT_ATTR, '')
  svg = svg.replace(EXTERNAL_REF, (full, _quoted, d, s, b) => {
    const value = String(d ?? s ?? b ?? '')
    return isSafeRef(value) ? full : ''
  })
  if (JS_URL.test(svg)) svg = svg.replace(/(?:javascript|data\s*:\s*text\/html)\s*:[^"'>\s]*/gi, '')
  svg = svg.replace(/<!DOCTYPE[\s\S]*?>/gi, '')
  svg = svg.replace(/<\?xml[\s\S]*?\?>/gi, '')
  if (!/<svg[\s>]/i.test(svg)) throw new Error('This SVG could not be sanitized.')
  return svg
}

const KEEP_PAINT = /^(none|transparent|currentColor)$/i

function tonePaint(tone: LogoTone) {
  return tone === 'black' ? '#000000' : '#FFFFFF'
}

function recolorPaint(value: string, tone: LogoTone) {
  const trimmed = value.trim()
  if (!trimmed || KEEP_PAINT.test(trimmed) || trimmed.startsWith('url(#')) return trimmed
  if (/^url\(/i.test(trimmed)) return trimmed
  return tonePaint(tone)
}

function recolorStyle(style: string, tone: LogoTone) {
  return style.replace(/(^|;)\s*(fill|stroke|stop-color|flood-color|lighting-color)\s*:\s*([^;]+)/gi, (_all, lead, prop, value) => {
    return `${lead}${prop}:${recolorPaint(String(value), tone)}`
  })
}

/** Recolors fills, strokes, and gradient stops. viewBox, paths, and transparency stay as they are. */
export function recolorLogoSvg(svg: string, tone: LogoTone): string {
  const paint = tonePaint(tone)
  let next = svg.replace(/\s(fill|stroke|stop-color|flood-color|lighting-color)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (_full, prop, _quoted, d, s, b) => {
    const value = d ?? s ?? b ?? ''
    return ` ${prop}="${recolorPaint(value, tone)}"`
  })
  next = next.replace(/\sstyle\s*=\s*("([^"]*)"|'([^']*)')/gi, (_match, _quoted, d, s) => ` style="${recolorStyle(d ?? s ?? '', tone)}"`)
  if (!/\sfill\s*=/i.test(next.match(/<svg\b[^>]*>/i)?.[0] ?? '')) {
    next = next.replace(/<svg\b/i, `<svg fill="${paint}"`)
  }
  return next
}

export function svgDimensions(svg: string): { width: number; height: number } {
  const tag = svg.match(/<svg\b[^>]*>/i)?.[0] ?? ''
  const width = Number.parseFloat(tag.match(/\bwidth\s*=\s*["']?([\d.]+)/i)?.[1] ?? '')
  const height = Number.parseFloat(tag.match(/\bheight\s*=\s*["']?([\d.]+)/i)?.[1] ?? '')
  const viewBox = tag.match(/\bviewBox\s*=\s*["']?\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)/i)
  const vbWidth = viewBox ? Number.parseFloat(viewBox[3]) : NaN
  const vbHeight = viewBox ? Number.parseFloat(viewBox[4]) : NaN
  return {
    width: Number.isFinite(width) && width > 0 ? Math.round(width) : Number.isFinite(vbWidth) && vbWidth > 0 ? Math.round(vbWidth) : 0,
    height: Number.isFinite(height) && height > 0 ? Math.round(height) : Number.isFinite(vbHeight) && vbHeight > 0 ? Math.round(vbHeight) : 0,
  }
}

export function convertSvgLogo(source: Buffer | string, tone: LogoTone) {
  const sanitized = sanitizeLogoSvg(typeof source === 'string' ? source : source.toString('utf8'))
  const svg = recolorLogoSvg(sanitized, tone)
  return { svg, ...svgDimensions(svg) }
}
