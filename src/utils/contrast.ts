/**
 * Shared WCAG 2.x contrast rules for brand colors (Door Builder, Door Visualizer, and mirrored by the Dealer Portal).
 *
 * - Buttons: text and icons are #000000 or #ffffff, whichever has the higher contrast ratio against the button's
 *   actual background. The button background itself never changes.
 * - Brand- or accent-colored text: kept as is when it reaches 4.5:1 (AA, normal text) on every background it is drawn
 *   on; otherwise #000000. Only when black also misses on a background (a dark custom page color) does the text use
 *   whichever of black or white has the better worst-case ratio.
 *
 * Pure functions only: nothing here reads or writes saved branding.
 */
export const WCAG_AA_NORMAL_TEXT = 4.5
export const CONTRAST_BLACK = '#000000'
export const CONTRAST_WHITE = '#ffffff'

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/** `#abc` or `#aabbcc` (any case) as lowercase `#aabbcc`; anything else is null. */
export function parseHexColor(value: string | null | undefined): string | null {
  const candidate = value?.trim() ?? ''
  if (!HEX.test(candidate)) return null
  if (candidate.length === 4) {
    const [r, g, b] = candidate.slice(1)
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return candidate.toLowerCase()
}

function channel(hex: string, start: number) {
  const srgb = Number.parseInt(hex.slice(start, start + 2), 16) / 255
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
}

/** WCAG 2.x relative luminance (0 = black, 1 = white). Invalid input is treated as black. */
export function relativeLuminance(color: string) {
  const hex = parseHexColor(color) ?? CONTRAST_BLACK
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5)
}

/** WCAG 2.x contrast ratio, from 1 to 21. Order of the two colors does not matter. */
export function contrastRatio(first: string, second: string) {
  const a = relativeLuminance(first)
  const b = relativeLuminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** Text/icon color for a filled button or chip: black or white, whichever contrasts more (a tie picks black). */
export function readableTextOn(background: string): typeof CONTRAST_BLACK | typeof CONTRAST_WHITE {
  return contrastRatio(CONTRAST_BLACK, background) >= contrastRatio(CONTRAST_WHITE, background) ? CONTRAST_BLACK : CONTRAST_WHITE
}

/**
 * Color for text drawn in a brand or accent color on the given background(s).
 * Keeps `color` when it reaches `minimum` on every background, else #000000 (see the module rule above).
 */
export function readableColorText(color: string, backgrounds: string | string[], minimum = WCAG_AA_NORMAL_TEXT) {
  const surfaces = (Array.isArray(backgrounds) ? backgrounds : [backgrounds]).map((value) => parseHexColor(value) ?? CONTRAST_WHITE)
  const hex = parseHexColor(color) ?? CONTRAST_BLACK
  const worst = (candidate: string) => Math.min(...surfaces.map((surface) => contrastRatio(candidate, surface)))
  if (worst(hex) >= minimum) return hex
  if (worst(CONTRAST_BLACK) >= minimum) return CONTRAST_BLACK
  return worst(CONTRAST_BLACK) >= worst(CONTRAST_WHITE) ? CONTRAST_BLACK : CONTRAST_WHITE
}

/** The light surfaces brand-colored text sits on in the builder and visualizer: white cards, the page gray, toggle hover. */
export const BRAND_TEXT_SURFACES = ['#ffffff', '#f4f7f7', '#edf4f5'] as const

export type BrandContrastVars = {
  '--brand-text': string
  '--brand-ink': string
  '--accent-text': string
  '--accent-ink': string
}

/**
 * CSS variables derived at runtime from the effective Button color and effective Accent Color
 * (Match Button Color already resolved). Stylesheets use them with the original color as fallback,
 * so a page without dealer branding renders exactly as before.
 */
export function brandContrastVars(input: { button: string; accent: string; surfaces?: readonly string[] }): BrandContrastVars {
  const surfaces = [...(input.surfaces ?? BRAND_TEXT_SURFACES)]
  return {
    '--brand-text': readableColorText(input.button, surfaces),
    '--brand-ink': readableTextOn(input.button),
    '--accent-text': readableColorText(input.accent, surfaces),
    '--accent-ink': readableTextOn(input.accent),
  }
}
