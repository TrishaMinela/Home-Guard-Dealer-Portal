/**
 * Button (CTA) colors on flattened banner artwork.
 *
 * Every approved banner is a single flattened image: the red button and its white lettering are baked into the
 * picture. The button is never redrawn here. Inside the button every pixel is an exact mix of three colors from the
 * artwork itself: the button fill, the white lettering, and the lettering's soft black shadow. Unmixing each pixel
 * into those three amounts and mixing it again with the new fill and lettering colors keeps the original wording,
 * font, anti-aliasing and shadow, and nothing is drawn on top of the old button. The anti-aliased outer edge of the
 * button is a mix of the fill and the photo behind it, so only the fill share of each edge pixel is changed.
 *
 * A template is recolored only when its pixels fit that model (see analyzeCtaPixels). An uploaded replacement whose
 * button is somewhere else, a different color, or not a flat button keeps its original button, and the editor says
 * a clean source asset is needed.
 */

/** Where the button is, in pixels of the template at its native size. x may be negative when the button runs off the left edge. */
export type CtaRegion = {
  x: number
  y: number
  width: number
  height: number
  radius: number
  /** The button fill color in the artwork. */
  fill: string
  /** The lettering color in the artwork. */
  ink: string
}

export type CtaColors = { fill: string; ink: string }

export type CtaAnalysis =
  | { ok: true; interior: number }
  | { ok: false; reason: 'size' | 'no-button' | 'not-flat' | 'button-larger' | 'unreadable' }

type Rgb = [number, number, number]

const SHADE: Rgb = [0, 0, 0]
/** How far inside the edge a pixel counts as interior, and how far outside the edge pixels are still blended. */
const INSET = 2
const OUTSET = 2

export function hexToRgb(hex: string): Rgb | null {
  const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim())
  if (!match) return null
  const value = match[1]!.length === 3 ? match[1]!.split('').map((part) => part + part).join('') : match[1]!
  return [Number.parseInt(value.slice(0, 2), 16), Number.parseInt(value.slice(2, 4), 16), Number.parseInt(value.slice(4, 6), 16)]
}

/** Signed distance from a pixel center to the rounded rectangle, negative inside. */
export function ctaDistance(region: CtaRegion, px: number, py: number) {
  const halfW = region.width / 2
  const halfH = region.height / 2
  const radius = Math.min(region.radius, halfW, halfH)
  const qx = Math.abs(px - (region.x + halfW)) - (halfW - radius)
  const qy = Math.abs(py - (region.y + halfH)) - (halfH - radius)
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
  return outside + Math.min(Math.max(qx, qy), 0) - radius
}

/** The pixel rectangle that recoloring reads and writes, clipped to the image. */
export function ctaPixelBounds(region: CtaRegion, imageWidth: number, imageHeight: number) {
  const margin = OUTSET + 5
  const left = Math.max(0, Math.floor(region.x - margin))
  const top = Math.max(0, Math.floor(region.y - margin))
  const right = Math.min(imageWidth, Math.ceil(region.x + region.width + margin))
  const bottom = Math.min(imageHeight, Math.ceil(region.y + region.height + margin))
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

type Unmixer = (r: number, g: number, b: number) => { lettering: number; shade: number; residual: Rgb; error: number }

/** Least-squares split of a pixel into fill + lettering share + shade share, plus whatever the model cannot explain. */
function unmixer(fill: Rgb, ink: Rgb): Unmixer {
  const u: Rgb = [ink[0] - fill[0], ink[1] - fill[1], ink[2] - fill[2]]
  const v: Rgb = [SHADE[0] - fill[0], SHADE[1] - fill[1], SHADE[2] - fill[2]]
  const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2]
  const vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2]
  const uv = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  const det = uu * vv - uv * uv
  return (r, g, b) => {
    const d0 = r - fill[0]
    const d1 = g - fill[1]
    const d2 = b - fill[2]
    const du = d0 * u[0] + d1 * u[1] + d2 * u[2]
    const dv = d0 * v[0] + d1 * v[1] + d2 * v[2]
    const lettering = det === 0 ? 0 : (du * vv - dv * uv) / det
    const shade = det === 0 ? 0 : (dv * uu - du * uv) / det
    const residual: Rgb = [
      d0 - lettering * u[0] - shade * v[0],
      d1 - lettering * u[1] - shade * v[1],
      d2 - lettering * u[2] - shade * v[2],
    ]
    return { lettering, shade, residual, error: Math.hypot(residual[0], residual[1], residual[2]) }
  }
}

function near(data: Uint8ClampedArray, index: number, color: Rgb, tolerance: number) {
  return Math.abs((data[index] ?? 0) - color[0]) <= tolerance
    && Math.abs((data[index + 1] ?? 0) - color[1]) <= tolerance
    && Math.abs((data[index + 2] ?? 0) - color[2]) <= tolerance
}

/**
 * Checks pixels (RGBA, the rectangle from ctaPixelBounds) before anything is recolored: the button interior must be the
 * artwork's fill, lettering and shade only, and the fill must stop at the button's edge.
 */
export function analyzeCtaPixels(
  data: Uint8ClampedArray,
  bounds: { left: number; top: number; width: number; height: number },
  region: CtaRegion,
): CtaAnalysis {
  const fill = hexToRgb(region.fill)
  const ink = hexToRgb(region.ink)
  if (!fill || !ink) return { ok: false, reason: 'unreadable' }
  if (bounds.width <= 0 || bounds.height <= 0 || data.length < bounds.width * bounds.height * 4) return { ok: false, reason: 'size' }
  const split = unmixer(fill, ink)
  let interior = 0
  let bad = 0
  let flat = 0
  let ring = 0
  let ringFill = 0
  for (let row = 0; row < bounds.height; row += 1) {
    for (let column = 0; column < bounds.width; column += 1) {
      const distance = ctaDistance(region, bounds.left + column + 0.5, bounds.top + row + 0.5)
      const index = (row * bounds.width + column) * 4
      if (distance <= -INSET) {
        interior += 1
        const mix = split(data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0)
        if (mix.error > 8 || mix.lettering < -0.08 || mix.lettering > 1.08 || mix.shade < -0.08 || mix.shade > 0.7) bad += 1
        if (near(data, index, fill, 10)) flat += 1
      } else if (distance >= OUTSET + 0.5 && distance <= OUTSET + 2.5) {
        ring += 1
        if (near(data, index, fill, 10)) ringFill += 1
      }
    }
  }
  if (interior < 400) return { ok: false, reason: 'size' }
  if (flat / interior < 0.4) return { ok: false, reason: 'no-button' }
  if (bad / interior > 0.002) return { ok: false, reason: 'not-flat' }
  // Just outside the edge there must be (almost) no button fill, or the button is larger than measured.
  if (ringFill > Math.max(3, ring * 0.01)) return { ok: false, reason: 'button-larger' }
  return { ok: true, interior }
}

function clampByte(value: number) {
  return value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value)
}

/**
 * Recolors the button in place. data is RGBA for the rectangle from ctaPixelBounds. Pixels outside the button and its
 * one-pixel anti-aliased edge are never touched. With the artwork's own colors the result is the original, bit for bit.
 */
export function recolorCtaPixels(
  data: Uint8ClampedArray,
  bounds: { left: number; top: number; width: number; height: number },
  region: CtaRegion,
  colors: CtaColors,
) {
  const fill = hexToRgb(region.fill)
  const ink = hexToRgb(region.ink)
  const nextFill = hexToRgb(colors.fill)
  const nextInk = hexToRgb(colors.ink)
  if (!fill || !ink || !nextFill || !nextInk) return
  if (fill.every((value, index) => value === nextFill[index]) && ink.every((value, index) => value === nextInk[index])) return
  const split = unmixer(fill, ink)
  const source = data.slice()
  const distances = new Float32Array(bounds.width * bounds.height)
  for (let row = 0; row < bounds.height; row += 1) {
    for (let column = 0; column < bounds.width; column += 1) {
      distances[row * bounds.width + column] = ctaDistance(region, bounds.left + column + 0.5, bounds.top + row + 0.5)
    }
  }
  const fillShift: Rgb = [nextFill[0] - fill[0], nextFill[1] - fill[1], nextFill[2] - fill[2]]
  for (let row = 0; row < bounds.height; row += 1) {
    for (let column = 0; column < bounds.width; column += 1) {
      const cell = row * bounds.width + column
      const distance = distances[cell]!
      if (distance >= OUTSET) continue
      const index = cell * 4
      const r = source[index]!
      const g = source[index + 1]!
      const b = source[index + 2]!
      if (distance <= -INSET) {
        // Interior: fill, lettering and shade shares mixed again with the new colors. The model's tiny leftover is kept.
        const mix = split(r, g, b)
        const base = 1 - mix.lettering - mix.shade
        data[index] = clampByte(base * nextFill[0] + mix.lettering * nextInk[0] + mix.shade * SHADE[0] + mix.residual[0])
        data[index + 1] = clampByte(base * nextFill[1] + mix.lettering * nextInk[1] + mix.shade * SHADE[1] + mix.residual[1])
        data[index + 2] = clampByte(base * nextFill[2] + mix.lettering * nextInk[2] + mix.shade * SHADE[2] + mix.residual[2])
        continue
      }
      // Edge: fill over the photo. The photo color comes from nearby pixels clearly outside the button.
      let sumR = 0
      let sumG = 0
      let sumB = 0
      let count = 0
      for (let dy = -4; dy <= 4; dy += 1) {
        const y = row + dy
        if (y < 0 || y >= bounds.height) continue
        for (let dx = -4; dx <= 4; dx += 1) {
          const x = column + dx
          if (x < 0 || x >= bounds.width) continue
          const near = y * bounds.width + x
          if (distances[near]! < OUTSET + 0.5) continue
          sumR += source[near * 4]!
          sumG += source[near * 4 + 1]!
          sumB += source[near * 4 + 2]!
          count += 1
        }
      }
      let coverage = Math.min(1, Math.max(0, 0.5 - distance))
      if (count > 0) {
        const back: Rgb = [sumR / count, sumG / count, sumB / count]
        const toFill: Rgb = [fill[0] - back[0], fill[1] - back[1], fill[2] - back[2]]
        const length = toFill[0] * toFill[0] + toFill[1] * toFill[1] + toFill[2] * toFill[2]
        if (length > 900) {
          coverage = Math.min(1, Math.max(0, ((r - back[0]) * toFill[0] + (g - back[1]) * toFill[1] + (b - back[2]) * toFill[2]) / length))
        }
      }
      if (coverage <= 0) continue
      data[index] = clampByte(r + coverage * fillShift[0])
      data[index + 1] = clampByte(g + coverage * fillShift[1])
      data[index + 2] = clampByte(b + coverage * fillShift[2])
    }
  }
}
