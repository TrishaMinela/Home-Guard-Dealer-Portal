import { containLogoRect, type BannerPlacement, type PixelRect } from './placement.ts'

/**
 * A dealer's own logo position on one banner, stored relative to the template so it never depends on
 * how large the preview is on screen. Nothing here is saved to the database.
 *
 * centerX / centerY are percent of the template width / height. width is percent of the template width.
 * The height always follows the logo's own aspect ratio, so a logo can be moved and resized but never stretched.
 */
export type BannerLogoLayout = {
  centerX: number
  centerY: number
  width: number
}

export type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se'

export type LayoutSize = {
  templateWidth: number
  templateHeight: number
  /** Logo natural width / height. */
  aspect: number
}

/** Smallest logo, as a percent of the template width. */
export const MIN_LOGO_WIDTH_PERCENT = 3

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function round(value: number) {
  return Math.round(value * 10000) / 10000
}

/** Largest width (percent of template width) at which the logo still fits inside the template. */
export function maxLogoWidthPercent(size: LayoutSize): number {
  const byHeight = ((size.templateHeight * size.aspect) / size.templateWidth) * 100
  return Math.max(MIN_LOGO_WIDTH_PERCENT, Math.min(100, byHeight))
}

/** Keeps the logo inside the template and its width within the allowed range. */
export function clampLogoLayout(layout: BannerLogoLayout, size: LayoutSize): BannerLogoLayout {
  const width = clamp(layout.width, MIN_LOGO_WIDTH_PERCENT, maxLogoWidthPercent(size))
  const heightPercent = ((width / 100) * size.templateWidth / size.aspect / size.templateHeight) * 100
  return {
    width: round(width),
    centerX: round(clamp(layout.centerX, width / 2, 100 - width / 2)),
    centerY: round(clamp(layout.centerY, heightPercent / 2, 100 - heightPercent / 2)),
  }
}

export function logoLayoutRect(layout: BannerLogoLayout, size: LayoutSize, scale = 1): PixelRect {
  const clamped = clampLogoLayout(layout, size)
  const width = (clamped.width / 100) * size.templateWidth * scale
  const height = width / size.aspect
  return {
    x: (clamped.centerX / 100) * size.templateWidth * scale - width / 2,
    y: (clamped.centerY / 100) * size.templateHeight * scale - height / 2,
    width,
    height,
  }
}

export function layoutFromRect(rect: PixelRect, size: LayoutSize): BannerLogoLayout {
  return clampLogoLayout({
    centerX: ((rect.x + rect.width / 2) / size.templateWidth) * 100,
    centerY: ((rect.y + rect.height / 2) / size.templateHeight) * 100,
    width: (rect.width / size.templateWidth) * 100,
  }, size)
}

/** Where the logo sits when the dealer has not moved it: the template's suggested position, contained. */
export function defaultLogoLayout(placement: BannerPlacement, templateWidth: number, templateHeight: number, logoWidth: number, logoHeight: number): BannerLogoLayout {
  const rect = containLogoRect({ placement, imageWidth: templateWidth, imageHeight: templateHeight, logoWidth, logoHeight })
  if (rect.width <= 0 || rect.height <= 0) {
    return { centerX: placement.x + placement.width / 2, centerY: placement.y + placement.height / 2, width: MIN_LOGO_WIDTH_PERCENT }
  }
  return layoutFromRect(rect, { templateWidth, templateHeight, aspect: logoWidth / logoHeight })
}

/** Moves the logo by a distance measured in template pixels. */
export function moveLogoLayout(origin: BannerLogoLayout, dxPixels: number, dyPixels: number, size: LayoutSize): BannerLogoLayout {
  return clampLogoLayout({
    ...origin,
    centerX: origin.centerX + (dxPixels / size.templateWidth) * 100,
    centerY: origin.centerY + (dyPixels / size.templateHeight) * 100,
  }, size)
}

/** Moves the logo by percent of the template (keyboard nudges). */
export function nudgeLogoLayout(origin: BannerLogoLayout, dxPercent: number, dyPercent: number, size: LayoutSize): BannerLogoLayout {
  return clampLogoLayout({ ...origin, centerX: origin.centerX + dxPercent, centerY: origin.centerY + dyPercent }, size)
}

/** Sets the width and keeps the logo's center, for the size slider and the + / − keys. */
export function resizeLogoLayoutAround(origin: BannerLogoLayout, width: number, size: LayoutSize): BannerLogoLayout {
  return clampLogoLayout({ ...origin, width }, size)
}

/**
 * Drags one corner. The opposite corner stays fixed and the aspect ratio is kept: the pointer's movement is
 * projected onto the logo's diagonal, so the logo scales smoothly and is never stretched.
 */
export function resizeLogoLayoutFromCorner(origin: BannerLogoLayout, corner: ResizeCorner, dxPixels: number, dyPixels: number, size: LayoutSize): BannerLogoLayout {
  const start = logoLayoutRect(origin, size)
  const signX = corner === 'ne' || corner === 'se' ? 1 : -1
  const signY = corner === 'sw' || corner === 'se' ? 1 : -1
  const anchorX = signX > 0 ? start.x : start.x + start.width
  const anchorY = signY > 0 ? start.y : start.y + start.height
  const diagonal = start.width * start.width + start.height * start.height
  const projection = (signX * dxPixels * start.width + signY * dyPixels * start.height) / diagonal
  const roomX = signX > 0 ? size.templateWidth - anchorX : anchorX
  const roomY = signY > 0 ? size.templateHeight - anchorY : anchorY
  const minWidth = (MIN_LOGO_WIDTH_PERCENT / 100) * size.templateWidth
  const maxWidth = Math.max(minWidth, Math.min(roomX, roomY * size.aspect))
  const width = clamp(start.width * (1 + projection), minWidth, maxWidth)
  const height = width / size.aspect
  const x = signX > 0 ? anchorX : anchorX - width
  const y = signY > 0 ? anchorY : anchorY - height
  return layoutFromRect({ x, y, width, height }, size)
}

export function sameLogoLayout(a: BannerLogoLayout | null, b: BannerLogoLayout | null) {
  if (!a || !b) return a === b
  return a.centerX === b.centerX && a.centerY === b.centerY && a.width === b.width
}

export function logoLayoutKey(layout: BannerLogoLayout | null): string {
  return layout ? `${layout.centerX}:${layout.centerY}:${layout.width}` : ''
}

export function normalizeLogoLayout(value: unknown): BannerLogoLayout | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const { centerX, centerY, width } = record
  if (typeof centerX !== 'number' || typeof centerY !== 'number' || typeof width !== 'number') return null
  if (![centerX, centerY, width].every(Number.isFinite)) return null
  if (centerX < 0 || centerX > 100 || centerY < 0 || centerY > 100 || width < MIN_LOGO_WIDTH_PERCENT || width > 100) return null
  return { centerX, centerY, width }
}

export type BannerLogoLayouts = Record<number, BannerLogoLayout>

export function storedLayoutsKey(dealerId: string) {
  return `hgi-banner-logo-layouts:${dealerId}`
}

/** Reads session-only layouts. Anything missing or malformed is ignored. */
export function readStoredLayouts(storage: Pick<Storage, 'getItem'> | null, dealerId: string): BannerLogoLayouts {
  if (!storage) return {}
  try {
    const parsed: unknown = JSON.parse(storage.getItem(storedLayoutsKey(dealerId)) ?? 'null')
    if (!parsed || typeof parsed !== 'object') return {}
    const result: BannerLogoLayouts = {}
    for (const [slot, value] of Object.entries(parsed as Record<string, unknown>)) {
      const layout = normalizeLogoLayout(value)
      if (layout && Number.isInteger(Number(slot))) result[Number(slot)] = layout
    }
    return result
  } catch {
    return {}
  }
}

export function writeStoredLayouts(storage: Pick<Storage, 'setItem' | 'removeItem'> | null, dealerId: string, layouts: BannerLogoLayouts) {
  if (!storage) return
  try {
    if (Object.keys(layouts).length === 0) storage.removeItem(storedLayoutsKey(dealerId))
    else storage.setItem(storedLayoutsKey(dealerId), JSON.stringify(layouts))
  } catch {
    // Storage can be full or blocked. Layouts then last only until the page closes.
  }
}
