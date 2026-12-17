import { logoLocations, surfaceLogoSlots, type LogoLocations, type LogoSlotName } from './logoLocations.ts'

export const DOOR_BUILDER_PAGE_BACKGROUND = '#f5f7f7'
export const DOOR_BUILDER_HEADER_FALLBACK = '#05040b'
export const DOOR_BUILDER_PRIMARY_FALLBACK = '#0d666c'

const hexColorPattern = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

export type DealerLogoVariant = 'original' | 'black' | 'white'

export type DealerLogoVariantSource = {
  logo_url?: string | null
  logo_source_url?: string | null
  logo_light_url?: string | null
  logo_generated_light_url?: string | null
  logo_generated_light_usable?: boolean | null
  logo_black_url?: string | null
  logo_generated_black_url?: string | null
  logo_generated_black_usable?: boolean | null
  logo_header_variant?: string | null
  logo_pages_variant?: string | null
  logo_inner_variant?: string | null
  logo_secondary_inner_variant?: string | null
  logo_placement?: string | null
  primary_color?: string | null
  secondary_color?: string | null
}

function cleanUrl(value: string | null | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function doorBuilderColor(value: string | null | undefined, fallback: string) {
  const candidate = value?.trim() ?? ''
  if (!hexColorPattern.test(candidate)) return fallback
  if (candidate.length === 4) {
    const [red, green, blue] = candidate.slice(1).split('')
    return `#${red}${red}${green}${green}${blue}${blue}`.toLowerCase()
  }
  return candidate.toLowerCase()
}

function relativeLuminance(color: string) {
  const channel = (start: number) => {
    const srgb = Number.parseInt(color.slice(start, start + 2), 16) / 255
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

export function isLightBrandColor(value: string) {
  if (!hexColorPattern.test(value) || value.length !== 7) return false
  const luminance = relativeLuminance(value)
  const contrastWithBlack = (luminance + 0.05) / 0.05
  const contrastWithWhite = 1.05 / (luminance + 0.05)
  return contrastWithBlack >= contrastWithWhite
}

export function normalizeLogoVariant(value: string | null | undefined): DealerLogoVariant | null {
  return value === 'original' || value === 'black' || value === 'white' ? value : null
}

export type DealerLogoDisplay = 'single' | 'dual'

export function normalizeLogoDisplay(value: string | null | undefined): DealerLogoDisplay {
  return value === 'dual' ? 'dual' : 'single'
}

export function secondaryLogoSource(dealer: DealerLogoVariantSource & {
  logo_secondary_url?: string | null
  logo_secondary_light_url?: string | null
  logo_secondary_generated_light_url?: string | null
  logo_secondary_generated_light_usable?: boolean | null
  logo_secondary_black_url?: string | null
  logo_secondary_generated_black_url?: string | null
  logo_secondary_generated_black_usable?: boolean | null
}): DealerLogoVariantSource {
  return {
    ...dealer,
    logo_url: dealer.logo_secondary_url,
    logo_light_url: dealer.logo_secondary_light_url,
    logo_generated_light_url: dealer.logo_secondary_generated_light_url,
    logo_generated_light_usable: dealer.logo_secondary_generated_light_usable,
    logo_black_url: dealer.logo_secondary_black_url,
    logo_generated_black_url: dealer.logo_secondary_generated_black_url,
    logo_generated_black_usable: dealer.logo_secondary_generated_black_usable,
  }
}

/** Selected second-logo file only. A missing white or black file does not switch to another color. */
export function selectedSecondaryLogoUrl(
  dealer: DealerLogoVariantSource & {
    logo_secondary_url?: string | null
    logo_secondary_light_url?: string | null
    logo_secondary_generated_light_url?: string | null
    logo_secondary_generated_light_usable?: boolean | null
    logo_secondary_black_url?: string | null
    logo_secondary_generated_black_url?: string | null
    logo_secondary_generated_black_usable?: boolean | null
  },
  variant: DealerLogoVariant | null,
  surface: 'header' | 'hero',
): string | null {
  const second = secondaryLogoSource(dealer)
  if (variant === 'white') return resolveWhiteLogoUrl(second)
  if (variant === 'black') return resolveBlackLogoUrl(second)
  if (variant === 'original') return cleanUrl(second.logo_url)
  return previewLogoUrl(second, null, surface)
}

export type DoorBuilderPreviewSurface = 'home-header' | 'home-hero' | 'page-header' | 'find-my-door'

export function doorBuilderLogoPreview(
  dealer: DealerLogoVariantSource & {
    logo_display?: string | null
    logo_placement?: string | null
    logo_secondary_url?: string | null
    logo_secondary_light_url?: string | null
    logo_secondary_generated_light_url?: string | null
    logo_secondary_generated_light_usable?: boolean | null
    logo_secondary_black_url?: string | null
    logo_secondary_generated_black_url?: string | null
    logo_secondary_generated_black_usable?: boolean | null
    logo_secondary_header_variant?: string | null
    logo_secondary_pages_variant?: string | null
  },
  surface: DoorBuilderPreviewSurface,
) {
  const placement = dealer.logo_placement === 'header' ? 'header' : 'hero'
  if (surface === 'home-header' && placement !== 'header') return null
  if (surface === 'home-hero' && placement !== 'hero') return null
  // Header and Hero have independent choices: the hero reads logo_header_variant, every header (homepage header
  // and the top bar of other pages) reads logo_pages_variant. Matches Door Builder `dealerSurfaceLogo`.
  const heroVariant = surface === 'home-hero'
  const variant = normalizeLogoVariant(heroVariant ? dealer.logo_header_variant : surface === 'home-header' ? dealer.logo_pages_variant : dealer.logo_inner_variant ?? dealer.logo_pages_variant)
  const secondaryChoice = normalizeLogoVariant(heroVariant ? dealer.logo_secondary_header_variant : surface === 'home-header' ? dealer.logo_secondary_pages_variant : dealer.logo_secondary_inner_variant ?? dealer.logo_secondary_pages_variant)
  const primaryUrl = surface === 'home-hero'
    ? (variant ? resolveDisplayedLogo(dealer, variant) : doorBuilderLogoWhenVariantUnset(dealer, 'light-surface'))
    : previewLogoUrl(dealer, variant, 'header')
  const secondaryUrl = normalizeLogoDisplay(dealer.logo_display) === 'dual' && primaryUrl
    ? selectedSecondaryLogoUrl(dealer, secondaryChoice ?? variant, surface === 'home-hero' ? 'hero' : 'header')
    : null
  const background = surface === 'home-hero'
    ? '#ffffff'
    : surface === 'find-my-door'
      ? '#05040b'
      : doorBuilderHeaderSurface(dealer)
  const color = isLightBrandColor(background) || background === '#ffffff' ? '#101417' : '#ffffff'
  return { primaryUrl, secondaryUrl, showPair: Boolean(secondaryUrl), background, color }
}

type DoorBuilderLocationSource = Parameters<typeof doorBuilderLogoPreview>[0] & {
  logo_header_choice?: string | null
  logo_hero_choice?: string | null
}

/** Header and Hero logo choices: the saved picker choices or, until one is saved, logo_placement + logo_display. */
export function dealerLogoLocations(dealer: DoorBuilderLocationSource): LogoLocations {
  return logoLocations({ headerChoice: dealer.logo_header_choice, heroChoice: dealer.logo_hero_choice, placement: dealer.logo_placement, display: dealer.logo_display })
}

export type DoorBuilderLocationPreview = {
  /** Shown logo files, first and second position. */
  urls: string[]
  /** Which logo is in each position, for its link and its saved width. */
  slots: LogoSlotName[]
  /** Legacy only: this surface shows the logo spot, so a dealer without a logo file sees the company name there. */
  showsName: boolean
}

/**
 * Logos one preview surface shows. Matches Door Builder `dealerLocationLogos`: dealers who never used the picker
 * get exactly doorBuilderLogoPreview; saved choices show the chosen logos with each one's own variation for that
 * location, and a logo whose chosen file is missing is left out, never swapped for another logo or color.
 */
export function doorBuilderLocationPreview(dealer: DoorBuilderLocationSource, surface: DoorBuilderPreviewSurface): DoorBuilderLocationPreview {
  const locations = dealerLogoLocations(dealer)
  if (!locations.explicit) {
    const legacy = doorBuilderLogoPreview(dealer, surface)
    if (!legacy?.primaryUrl) return { urls: [], slots: [], showsName: Boolean(legacy) }
    return legacy.showPair && legacy.secondaryUrl
      ? { urls: [legacy.primaryUrl, legacy.secondaryUrl], slots: ['primary', 'secondary'], showsName: true }
      : { urls: [legacy.primaryUrl], slots: ['primary'], showsName: true }
  }
  const hero = surface === 'home-hero'
  const variant = normalizeLogoVariant(hero ? dealer.logo_header_variant : surface === 'home-header' ? dealer.logo_pages_variant : dealer.logo_inner_variant ?? dealer.logo_pages_variant)
  const secondaryChoice = normalizeLogoVariant(hero ? dealer.logo_secondary_header_variant : surface === 'home-header' ? dealer.logo_secondary_pages_variant : dealer.logo_secondary_inner_variant ?? dealer.logo_secondary_pages_variant)
  const locationSurface = surface === 'find-my-door' ? 'page-header' : surface
  const slots = surfaceLogoSlots(locations, locationSurface)
  if (locationSurface === 'page-header' && locations.header === 'none') {
    if (dealer.logo_inner_variant) slots.push('primary')
    if (dealer.logo_display === 'dual' && dealer.logo_secondary_inner_variant) slots.push('secondary')
  }
  const shown = slots
    .map((slot) => ({
      slot,
      url: slot === 'primary'
        ? (hero ? (variant ? resolveDisplayedLogo(dealer, variant) : doorBuilderLogoWhenVariantUnset(dealer, 'light-surface')) : previewLogoUrl(dealer, variant, 'header'))
        : selectedSecondaryLogoUrl(dealer, secondaryChoice ?? variant, hero ? 'hero' : 'header'),
    }))
    .filter((item): item is { slot: LogoSlotName; url: string } => Boolean(item.url))
  return { urls: shown.map((item) => item.url), slots: shown.map((item) => item.slot), showsName: false }
}

/** True when the homepage hero shows a dealer logo. Matches Door Builder `dealerHeroShowsLogo`. */
export function dealerHeroShowsLogo(dealer: DoorBuilderLocationSource): boolean {
  if (!dealerLogoLocations(dealer).explicit) return dealer.logo_placement !== 'header'
  return doorBuilderLocationPreview(dealer, 'home-hero').urls.length > 0
}

export function previewLogoUrl(dealer: DealerLogoVariantSource, variant: DealerLogoVariant | null, surface: 'header' | 'hero') {
  if (variant) return resolveDisplayedLogo(dealer, variant)
  return surface === 'hero' ? doorBuilderLogoWhenVariantUnset(dealer, 'hero') : cleanUrl(dealer.logo_url)
}

export function resolveWhiteLogoUrl(dealer: DealerLogoVariantSource) {
  const custom = cleanUrl(dealer.logo_light_url)
  if (custom) return custom
  if (dealer.logo_generated_light_usable === true) return cleanUrl(dealer.logo_generated_light_url)
  return null
}

export function resolveBlackLogoUrl(dealer: DealerLogoVariantSource) {
  const custom = cleanUrl(dealer.logo_black_url)
  if (custom) return custom
  if (dealer.logo_generated_black_usable === true) return cleanUrl(dealer.logo_generated_black_url)
  return null
}

export function resolveLightLogoUrl(dealer: DealerLogoVariantSource) {
  return resolveWhiteLogoUrl(dealer)
}

export function resolveVariantLogoUrl(dealer: DealerLogoVariantSource, variant: DealerLogoVariant | null) {
  if (variant === 'original') return cleanUrl(dealer.logo_url)
  if (variant === 'white') return resolveWhiteLogoUrl(dealer)
  if (variant === 'black') return resolveBlackLogoUrl(dealer)
  return null
}

export function resolveDisplayedLogo(dealer: DealerLogoVariantSource, variant: DealerLogoVariant | null) {
  return resolveVariantLogoUrl(dealer, variant)
}

/** Homepage header background. Door Builder paints `.dealer-cobranded > header` with the secondary color. */
export function doorBuilderHeaderSurface(dealer: DealerLogoVariantSource) {
  return doorBuilderColor(dealer.secondary_color, DOOR_BUILDER_HEADER_FALLBACK)
}

/**
 * Normal pages draw the logo in that same header, including when the homepage
 * logo is placed in the hero. The hero itself is a separate light surface and
 * is not this selector.
 */
export function doorBuilderPagesSurface(dealer: DealerLogoVariantSource) {
  return doorBuilderHeaderSurface(dealer)
}

export type LogoInkStatus = { transparent: boolean; contrasts: boolean; contrastingShare: number } | 'missing' | 'pending' | 'unreadable'

export type LogoVariantOffer = { enabled: boolean; reason: string | null; note?: string }

const solidBackground = 'This file has a solid background box around it. You can still use it; a transparent PNG usually looks cleaner.'
const unreadableGenerated = 'Upload that logo first. A missing file cannot be selected.'

/**
 * A variation is selectable exactly when its file exists (and, for a generated file, is marked usable, which is what
 * the Door Builder requires to draw it). Transparency and contrast checks never disable a choice: they only add a
 * note. `note` carries that informational text.
 */
export function logoVariantOffers(_surfaceIsLight: boolean, ink: { original: LogoInkStatus; white: LogoInkStatus; black: LogoInkStatus }): Record<DealerLogoVariant, LogoVariantOffer> {
  const offer = (status: LogoInkStatus, missingReason: string): LogoVariantOffer => {
    if (status === 'missing') return { enabled: false, reason: missingReason }
    if (status === 'pending' || status === 'unreadable') return { enabled: true, reason: null }
    return { enabled: true, reason: null, note: status.transparent ? undefined : solidBackground }
  }
  return {
    original: offer(ink.original, 'Upload a primary logo before choosing Original.'),
    white: offer(ink.white, `White is not available yet. ${unreadableGenerated}`),
    black: offer(ink.black, `Black is not available yet. ${unreadableGenerated}`),
  }
}

export type DoorBuilderLegacySurface = 'dark-header' | 'light-surface' | 'hero'

/**
 * Door Builder PR #11 keeps today's logo when logo_header_variant or
 * logo_pages_variant is null. A null usable flag still counts as the legacy
 * generated light logo there. The Portal does not offer that file until the
 * flag is true.
 */
export function doorBuilderLegacyLightLogo(dealer: DealerLogoVariantSource) {
  const custom = cleanUrl(dealer.logo_light_url)
  if (custom) return custom
  if (dealer.logo_generated_light_usable === false) return null
  return cleanUrl(dealer.logo_generated_light_url)
}

export function doorBuilderLogoWhenVariantUnset(dealer: DealerLogoVariantSource, surface: DoorBuilderLegacySurface) {
  const light = doorBuilderLegacyLightLogo(dealer)
  const original = cleanUrl(dealer.logo_url)
  if (surface === 'dark-header') return original
  return original || light
}

export function logoVariantWrite(header: DealerLogoVariant | null, pages: DealerLogoVariant | null) {
  return {
    logo_header_variant: normalizeLogoVariant(header),
    logo_pages_variant: normalizeLogoVariant(pages),
  }
}

/** NULL means Logo 2 follows Logo 1 for that placement and uses Logo 2's own files. */
export function secondaryLogoVariantWrite(header: DealerLogoVariant | null, pages: DealerLogoVariant | null) {
  return {
    logo_secondary_header_variant: normalizeLogoVariant(header),
    logo_secondary_pages_variant: normalizeLogoVariant(pages),
  }
}

export type LogoVariantSavePlan =
  | { mode: 'primary'; fields: ReturnType<typeof logoVariantWrite> }
  | { mode: 'all'; fields: ReturnType<typeof logoVariantWrite> & ReturnType<typeof secondaryLogoVariantWrite> }

/** Single-logo dealers write Logo 1 only. Dual writes all four choices together. */
export function logoVariantSavePlan(
  display: string | null | undefined,
  header: DealerLogoVariant | null,
  pages: DealerLogoVariant | null,
  secondaryHeader: DealerLogoVariant | null,
  secondaryPages: DealerLogoVariant | null,
): LogoVariantSavePlan {
  const primary = logoVariantWrite(header, pages)
  if (normalizeLogoDisplay(display) !== 'dual') return { mode: 'primary', fields: primary }
  return { mode: 'all', fields: { ...primary, ...secondaryLogoVariantWrite(secondaryHeader, secondaryPages) } }
}

/** Saved choices to show again when a save fails, so the form matches the database. */
export function logoChoicesAfterFailedSave(dealer: {
  logo_header_variant?: string | null
  logo_pages_variant?: string | null
  logo_inner_variant?: string | null
  logo_secondary_inner_variant?: string | null
  logo_secondary_header_variant?: string | null
  logo_secondary_pages_variant?: string | null
}) {
  return {
    header: normalizeLogoVariant(dealer.logo_header_variant),
    pages: normalizeLogoVariant(dealer.logo_pages_variant),
    secondaryHeader: normalizeLogoVariant(dealer.logo_secondary_header_variant),
    secondaryPages: normalizeLogoVariant(dealer.logo_secondary_pages_variant),
  }
}

export function generatedLightLogoMessage(usable: boolean | null, source: 'primary' | 'regenerate') {
  if (usable === true) {
    return source === 'primary'
      ? 'Primary logo and default light logo updated successfully.'
      : 'Default light logo generated successfully.'
  }
  return source === 'primary'
    ? 'Primary logo updated. The generated light logo is not readable enough to use as White/Light.'
    : 'A light logo was generated, but it is not readable enough to use as White/Light.'
}

export function lightLogoEyebrow(dealer: DealerLogoVariantSource) {
  if (cleanUrl(dealer.logo_light_url)) return 'Custom override'
  if (cleanUrl(dealer.logo_generated_light_url) && dealer.logo_generated_light_usable === true) return 'Generated default'
  if (cleanUrl(dealer.logo_generated_light_url)) return 'Generated, not usable'
  return 'Light logo'
}
