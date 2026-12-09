import {
  DOOR_BUILDER_PRIMARY_FALLBACK,
  DOOR_BUILDER_SECONDARY_FALLBACK,
  appearanceFromStorage,
  contrastRatio,
  dealerAccent,
  normalizeHexColor,
} from '../../utils/doorBuilderAppearance.ts'
import { WCAG_AA_NORMAL_TEXT } from '../../utils/contrast.ts'
import type { CtaColors, CtaRegion } from './ctaRecolor.ts'

/**
 * Per-banner customization on top of the logo position: button (CTA) colors and a logo shadow.
 * Like the logo position, it lives in this browser tab only (sessionStorage) and never changes the dealer's
 * Branding Studio colors or the shared templates.
 */
export type LogoShadow = {
  /** 0 to 100. 0 means no shadow. */
  strength: number
  /** -100 (left) to 100 (right), relative to the logo size. */
  offsetX: number
  /** -100 (up) to 100 (down), relative to the logo size. */
  offsetY: number
  /** 0 (sharp) to 100 (soft). */
  blur: number
}

export type BannerStyle = {
  /** On by default: the button uses the dealership's saved Accent Color. */
  ctaMatchAccent: boolean
  /** The custom button color, used when ctaMatchAccent is off. */
  ctaColor: string | null
  /** The lettering color. null means automatic: white, or near-black when white would be hard to read. */
  ctaTextColor: string | null
  shadow: LogoShadow
}

export const DEFAULT_LOGO_SHADOW: LogoShadow = { strength: 0, offsetX: 20, offsetY: 25, blur: 30 }
export const DEFAULT_BANNER_STYLE: BannerStyle = { ctaMatchAccent: true, ctaColor: null, ctaTextColor: null, shadow: DEFAULT_LOGO_SHADOW }
/** Text on the button is short and bold; below this it gets a readability warning. */
export const CTA_MIN_CONTRAST = WCAG_AA_NORMAL_TEXT
const DARK_INK = '#111111'
const WHITE = '#ffffff'

export type BannerDealerColors = {
  primary_color?: string | null
  secondary_color?: string | null
  door_builder_appearance?: unknown
}

/**
 * The dealership's effective Accent Color, resolved the same way as Branding Studio and the Door Builder:
 * a custom accent when one is saved, otherwise ("Match Button Color") the saved Button color.
 */
export function dealerBannerAccent(dealer: BannerDealerColors): string {
  const brand = {
    primary: normalizeHexColor(dealer.primary_color, DOOR_BUILDER_PRIMARY_FALLBACK),
    secondary: normalizeHexColor(dealer.secondary_color, DOOR_BUILDER_SECONDARY_FALLBACK),
  }
  const accent = dealerAccent(appearanceFromStorage(dealer.door_builder_appearance), brand)
  return normalizeHexColor(accent.chosen, brand.primary)
}

/** White lettering where it reads well, otherwise near-black. */
export function automaticCtaInk(fill: string) {
  const white = contrastRatio(fill, WHITE)
  return white >= CTA_MIN_CONTRAST || white >= contrastRatio(fill, DARK_INK) ? WHITE : DARK_INK
}

export function ctaContrast(colors: CtaColors) {
  return contrastRatio(colors.fill, colors.ink)
}

/** The concrete button colors for one banner. */
export function resolveCtaColors(style: BannerStyle, accent: string, region: CtaRegion): CtaColors {
  const fill = style.ctaMatchAccent
    ? normalizeHexColor(accent, region.fill)
    : normalizeHexColor(style.ctaColor, region.fill)
  const ink = style.ctaTextColor ? normalizeHexColor(style.ctaTextColor, automaticCtaInk(fill)) : automaticCtaInk(fill)
  return { fill, ink }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function number(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value), min, max) : fallback
}

function hex(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const normalized = normalizeHexColor(value, '')
  return normalized || null
}

export function normalizeBannerStyle(value: unknown): BannerStyle | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const shadow = record.shadow && typeof record.shadow === 'object' ? record.shadow as Record<string, unknown> : {}
  return {
    ctaMatchAccent: record.ctaMatchAccent !== false,
    ctaColor: hex(record.ctaColor),
    ctaTextColor: hex(record.ctaTextColor),
    shadow: {
      strength: number(shadow.strength, DEFAULT_LOGO_SHADOW.strength, 0, 100),
      offsetX: number(shadow.offsetX, DEFAULT_LOGO_SHADOW.offsetX, -100, 100),
      offsetY: number(shadow.offsetY, DEFAULT_LOGO_SHADOW.offsetY, -100, 100),
      blur: number(shadow.blur, DEFAULT_LOGO_SHADOW.blur, 0, 100),
    },
  }
}

export function sameBannerStyle(a: BannerStyle, b: BannerStyle) {
  return a.ctaMatchAccent === b.ctaMatchAccent && a.ctaColor === b.ctaColor && a.ctaTextColor === b.ctaTextColor
    && a.shadow.strength === b.shadow.strength && a.shadow.offsetX === b.shadow.offsetX
    && a.shadow.offsetY === b.shadow.offsetY && a.shadow.blur === b.shadow.blur
}

export function isDefaultBannerStyle(style: BannerStyle) {
  return sameBannerStyle(style, DEFAULT_BANNER_STYLE)
}

export function bannerStyleKey(style: BannerStyle | null | undefined) {
  if (!style) return ''
  const { shadow } = style
  return `${style.ctaMatchAccent ? 1 : 0}:${style.ctaColor ?? ''}:${style.ctaTextColor ?? ''}:${shadow.strength}:${shadow.offsetX}:${shadow.offsetY}:${shadow.blur}`
}

export type BannerStyles = Record<number, BannerStyle>

export function storedStylesKey(dealerId: string) {
  return `hgi-banner-styles:${dealerId}`
}

/** Reads session-only styles. Anything missing or malformed is ignored. */
export function readStoredStyles(storage: Pick<Storage, 'getItem'> | null, dealerId: string): BannerStyles {
  if (!storage) return {}
  try {
    const parsed: unknown = JSON.parse(storage.getItem(storedStylesKey(dealerId)) ?? 'null')
    if (!parsed || typeof parsed !== 'object') return {}
    const result: BannerStyles = {}
    for (const [slot, value] of Object.entries(parsed as Record<string, unknown>)) {
      const style = normalizeBannerStyle(value)
      if (style && Number.isInteger(Number(slot)) && !isDefaultBannerStyle(style)) result[Number(slot)] = style
    }
    return result
  } catch {
    return {}
  }
}

export function writeStoredStyles(storage: Pick<Storage, 'setItem' | 'removeItem'> | null, dealerId: string, styles: BannerStyles) {
  if (!storage) return
  try {
    if (Object.keys(styles).length === 0) storage.removeItem(storedStylesKey(dealerId))
    else storage.setItem(storedStylesKey(dealerId), JSON.stringify(styles))
  } catch {
    // Storage can be full or blocked. Styles then last only until the page closes.
  }
}

/** Shadow geometry in template pixels for a logo of the given drawn size. Strength 0 means no shadow. */
export function logoShadowPixels(shadow: LogoShadow | null | undefined, logoWidth: number, logoHeight: number) {
  if (!shadow || shadow.strength <= 0) return null
  const unit = Math.max(1, Math.min(logoWidth, logoHeight))
  return {
    color: `rgba(0, 0, 0, ${(clamp(shadow.strength, 0, 100) / 100 * 0.9).toFixed(3)})`,
    offsetX: (clamp(shadow.offsetX, -100, 100) / 100) * unit * 0.25,
    offsetY: (clamp(shadow.offsetY, -100, 100) / 100) * unit * 0.25,
    blur: (clamp(shadow.blur, 0, 100) / 100) * unit * 0.3,
  }
}
