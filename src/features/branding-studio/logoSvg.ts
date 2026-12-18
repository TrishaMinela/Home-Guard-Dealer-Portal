/** Browser-side SVG sanitizer for logo uploads. Scripts, handlers, foreignObject, and external refs are removed. */

const BLOCKED_PAIR = /<(script|foreignObject|iframe|embed|object|handler)\b[\s\S]*?<\/\1>/gi
const BLOCKED_TAGS = /<\/?(?:script|foreignObject|iframe|embed|object|link|meta|base|handler|listener)\b[^>]*>/gi
const EVENT_ATTR = /\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi
const EXTERNAL_REF = /\s+(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi

function isSafeRef(value: string) {
  const trimmed = value.trim()
  return !trimmed || trimmed.startsWith('#') || trimmed.startsWith('data:image/')
}

export function sanitizeLogoSvg(input: string): string {
  let svg = input.replace(/^\uFEFF/, '').trim()
  if (!/<svg[\s>]/i.test(svg)) throw new Error('This file is not an SVG logo.')
  svg = svg.replace(BLOCKED_PAIR, '')
  svg = svg.replace(BLOCKED_TAGS, '')
  svg = svg.replace(EVENT_ATTR, '')
  svg = svg.replace(EXTERNAL_REF, (full, _quoted, d, s, b) => (isSafeRef(String(d ?? s ?? b ?? '')) ? full : ''))
  svg = svg.replace(/(?:javascript|data\s*:\s*text\/html)\s*:[^"'>\s]*/gi, '')
  svg = svg.replace(/<!DOCTYPE[\s\S]*?>/gi, '')
  if (!/<svg[\s>]/i.test(svg)) throw new Error('This SVG could not be sanitized.')
  return svg
}

export function svgFileDimensions(svg: string): { width: number; height: number } {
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

export async function sanitizedSvgFile(file: File): Promise<File> {
  const svg = sanitizeLogoSvg(await file.text())
  return new File([svg], file.name.replace(/\.svg$/i, '') + '.svg', { type: 'image/svg+xml' })
}
