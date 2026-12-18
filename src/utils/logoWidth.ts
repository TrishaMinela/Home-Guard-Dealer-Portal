/**
 * Optional dealer logo widths, shared by the Portal draft preview and the live Door Builder.
 * Keep this file identical in both repos (src/utils/logoWidth.ts), next to src/styles/logoWidth.css.
 *
 * A saved width is the DESKTOP width in CSS px for one logo in one location (header, hero, or footer).
 * Null means automatic: the size each site shows today, untouched.
 * Smaller screens scale the width by the same ratio the existing layout already shrinks
 * (see LOGO_WIDTH_STEPS and logoWidth.css). A saved width is not capped by the old location
 * max-height. Height stays auto, so the file's aspect ratio is kept and the logo is never stretched.
 */

export type LogoWidthArea = 'header' | 'hero' | 'footer'

export const LOGO_WIDTH_LIMITS = { min: 16, max: 720 } as const

/**
 * Desktop size limits of each location today, in px. Two logos in the hero share a 640px row and each
 * gets at most 46% of it (294px). These are also the automatic size limits.
 */
export const LOGO_BOX: Record<LogoWidthArea, { single: { width: number; height: number }; pair: { width: number; height: number } }> = {
  header: { single: { width: 330, height: 72 }, pair: { width: 320, height: 72 } },
  hero: { single: { width: 560, height: 165 }, pair: { width: 294, height: 140 } },
  footer: { single: { width: 220, height: 56 }, pair: { width: 160, height: 48 } },
}

/** Smallest slider value offered for a location. Tall logos may go lower if that is all that fits. */
export const LOGO_WIDTH_SLIDER_MIN: Record<LogoWidthArea, number> = { header: 40, hero: 60, footer: 40 }

/**
 * Largest slider value for a location, in CSS px. Homepage (header and hero), inner pages (header),
 * and the footer all reach the database maximum. The manual pixel input uses the same ceiling.
 * A file narrower than this stops at its own pixel width so it is not enlarged.
 */
export const LOGO_WIDTH_SLIDER_MAX: Record<LogoWidthArea, number> = { header: 720, hero: 720, footer: 720 }

/**
 * How much smaller each location gets on narrower screens, as a share of the desktop width.
 * Each step is an existing max-width breakpoint of the Door Builder (styles.css, home.css, logoPair.css):
 * the location's width cap there divided by its desktop cap, so a saved width shrinks exactly like the
 * automatic size does. logoWidth.css uses the same numbers. The Portal's 390px mobile preview uses the
 * steps that apply at 390px.
 */
export const LOGO_WIDTH_STEPS: Record<LogoWidthArea, Record<'single' | 'pair', Array<{ maxViewport: number; scale: number }>>> = {
  header: {
    single: [{ maxViewport: 900, scale: 220 / 330 }, { maxViewport: 560, scale: 155 / 330 }],
    pair: [{ maxViewport: 900, scale: 220 / 320 }, { maxViewport: 560, scale: 150 / 320 }],
  },
  hero: {
    single: [{ maxViewport: 700, scale: 360 / 560 }],
    pair: [{ maxViewport: 700, scale: 280 / 340 }, { maxViewport: 560, scale: 180 / 340 }],
  },
  footer: {
    single: [{ maxViewport: 900, scale: 160 / 220 }, { maxViewport: 560, scale: 120 / 220 }],
    pair: [{ maxViewport: 900, scale: 120 / 160 }, { maxViewport: 560, scale: 96 / 160 }],
  },
}

/** A stored width, or null when it is missing, not a whole number, or out of range. */
export function normalizeLogoWidth(value: unknown): number | null {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof number !== 'number' || !Number.isFinite(number)) return null
  const rounded = Math.round(number)
  if (rounded < LOGO_WIDTH_LIMITS.min || rounded > LOGO_WIDTH_LIMITS.max) return null
  return rounded
}

export type LogoNaturalSize = { width: number; height: number }

function box(area: LogoWidthArea, pair: boolean) {
  return pair ? LOGO_BOX[area].pair : LOGO_BOX[area].single
}

/** The widest slider value for a logo. Stops at the database maximum and at the file's own pixel width. */
export function largestLogoWidth(area: LogoWidthArea, _pair: boolean, natural: LogoNaturalSize | null): number {
  const ceiling = LOGO_WIDTH_SLIDER_MAX[area]
  if (!natural || natural.width <= 0 || natural.height <= 0) return ceiling
  // Never offer a width above the file's own pixel width. Enlarging a small logo only blurs it.
  return Math.max(LOGO_WIDTH_LIMITS.min, Math.min(ceiling, natural.width))
}

/** Slider range for one logo. The max is 720 or the file's pixel width, whichever is smaller. */
export function logoWidthRange(area: LogoWidthArea, pair: boolean, natural: LogoNaturalSize | null) {
  const max = largestLogoWidth(area, pair, natural)
  const min = Math.min(LOGO_WIDTH_SLIDER_MIN[area], max)
  return { min, max }
}

/** The automatic desktop width shown today when no width is saved (the file is never enlarged). */
export function automaticLogoWidth(area: LogoWidthArea, pair: boolean, natural: LogoNaturalSize | null): number | null {
  if (!natural || natural.width <= 0 || natural.height <= 0) return null
  const limit = box(area, pair)
  const fit = Math.min(1, limit.width / natural.width, limit.height / natural.height)
  return Math.round(natural.width * fit)
}

/** Keep a width inside the slider range for this logo and location. */
export function clampLogoWidth(value: number, area: LogoWidthArea, pair: boolean, natural: LogoNaturalSize | null): number {
  const { min, max } = logoWidthRange(area, pair, natural)
  return Math.min(max, Math.max(min, Math.round(value)))
}

export type LogoWidthAttributes = {
  'data-logo-area': LogoWidthArea
  'data-logo-width': string
  style: Record<string, string>
}

/** Attributes for a logo <img>. Null (automatic) returns nothing, so today's CSS applies unchanged. */
export function logoWidthAttributes(area: LogoWidthArea, width: number | null | undefined): LogoWidthAttributes | Record<string, never> {
  const safe = normalizeLogoWidth(width)
  if (safe == null) return {}
  return { 'data-logo-area': area, 'data-logo-width': String(safe), style: { '--logo-w': `${safe}px` } }
}

/** Share of the desktop width used at a viewport width (1 on desktop). */
export function logoWidthScale(area: LogoWidthArea, pair: boolean, viewport: number): number {
  let scale = 1
  for (const step of LOGO_WIDTH_STEPS[area][pair ? 'pair' : 'single']) {
    if (viewport <= step.maxViewport) scale = step.scale
  }
  return scale
}

/** Width the CSS asks for at a viewport width, before the location's max width and max height apply. */
export function scaledLogoWidth(width: number, area: LogoWidthArea, pair: boolean, viewport: number): number {
  return width * logoWidthScale(area, pair, viewport)
}
