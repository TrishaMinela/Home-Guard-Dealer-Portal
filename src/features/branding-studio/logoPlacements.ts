import type { AdminDealer } from '../../types/admin.ts'
import type { DealerLogoVariant } from '../../utils/dealerLogoVariants.ts'
import { normalizeLogoVariant, resolveVariantLogoUrl } from '../../utils/dealerLogoVariants.ts'
import { normalizeLogoWidth, type LogoWidthArea } from '../../utils/logoWidth.ts'

/**
 * Homepage, inner-page header, and footer logo choices.
 *
 * Door Builder read contract (columns on public.dealers and home_guard_settings).
 * Null keeps today's live logo until an admin saves an explicit choice. The Portal never
 * writes one placement's column when another placement changes.
 *
 * - Homepage header size: logo_home_width (Logo 2: logo_secondary_home_width).
 *   Null means the homepage header still uses logo_header_width.
 * - Homepage header color stays logo_pages_variant. Homepage hero color stays logo_header_variant.
 *   Homepage hero size stays logo_hero_width. The hero is not the inner-page header.
 * - Inner-page header color: logo_inner_variant (Logo 2: logo_secondary_inner_variant).
 *   Null means inner pages keep using logo_pages_variant, or Original if unset.
 *   A saved value is used exactly. A missing file is not replaced with another variant.
 * - Inner-page header size: logo_inner_width (Logo 2: logo_secondary_inner_width).
 *   Null means inner pages keep using logo_header_width.
 * - Footer color: logo_footer_variant (Logo 2: logo_secondary_footer_variant).
 *   Null means the footer keeps the Home Guard mark and does not pick white or black for the dealer.
 * - Footer size: logo_footer_width (Logo 2: logo_secondary_footer_width). Null means the automatic footer size.
 */
export type LogoPreviewContext = 'homepage' | 'inner' | 'footer'

export type PlacementVariantKey = 'inner1' | 'inner2' | 'footer1' | 'footer2'
export type PlacementWidthKey = 'home1' | 'home2' | 'inner1' | 'inner2' | 'footer1' | 'footer2'

export type PlacementVariants = Record<PlacementVariantKey, DealerLogoVariant | null>
export type PlacementWidths = Record<PlacementWidthKey, number | null>

export type PlacementDealer = {
  logo_home_width?: number | null
  logo_secondary_home_width?: number | null
  logo_inner_variant?: string | null
  logo_secondary_inner_variant?: string | null
  logo_inner_width?: number | null
  logo_secondary_inner_width?: number | null
  logo_footer_variant?: string | null
  logo_secondary_footer_variant?: string | null
  logo_footer_width?: number | null
  logo_secondary_footer_width?: number | null
  logo_header_width?: number | null
  logo_secondary_header_width?: number | null
  logo_pages_variant?: string | null
  logo_secondary_pages_variant?: string | null
}

const EMPTY_VARIANTS: PlacementVariants = { inner1: null, inner2: null, footer1: null, footer2: null }
const EMPTY_WIDTHS: PlacementWidths = { home1: null, home2: null, inner1: null, inner2: null, footer1: null, footer2: null }

export function savedPlacementVariants(dealer: PlacementDealer): PlacementVariants {
  return {
    inner1: normalizeLogoVariant(dealer.logo_inner_variant),
    inner2: normalizeLogoVariant(dealer.logo_secondary_inner_variant),
    footer1: normalizeLogoVariant(dealer.logo_footer_variant),
    footer2: normalizeLogoVariant(dealer.logo_secondary_footer_variant),
  }
}

export function savedPlacementWidths(dealer: PlacementDealer): PlacementWidths {
  return {
    home1: normalizeLogoWidth(dealer.logo_home_width),
    home2: normalizeLogoWidth(dealer.logo_secondary_home_width),
    inner1: normalizeLogoWidth(dealer.logo_inner_width),
    inner2: normalizeLogoWidth(dealer.logo_secondary_inner_width),
    footer1: normalizeLogoWidth(dealer.logo_footer_width),
    footer2: normalizeLogoWidth(dealer.logo_secondary_footer_width),
  }
}

function sameVariant(a: DealerLogoVariant | null | undefined, b: DealerLogoVariant | null | undefined) {
  return (a ?? null) === (b ?? null)
}

function sameWidth(a: number | null | undefined, b: number | null | undefined) {
  return (a ?? null) === (b ?? null)
}

export function placementSettingsChanged(savedVariants: PlacementVariants, draftVariants: PlacementVariants | null, savedWidths: PlacementWidths, draftWidths: PlacementWidths | null, dual: boolean) {
  if (!draftVariants && !draftWidths) return false
  const variants = draftVariants ?? savedVariants
  const widths = draftWidths ?? savedWidths
  const primary = !sameVariant(variants.inner1, savedVariants.inner1) || !sameVariant(variants.footer1, savedVariants.footer1)
    || !sameWidth(widths.home1, savedWidths.home1) || !sameWidth(widths.inner1, savedWidths.inner1) || !sameWidth(widths.footer1, savedWidths.footer1)
  if (primary) return true
  if (!dual) return false
  return !sameVariant(variants.inner2, savedVariants.inner2) || !sameVariant(variants.footer2, savedVariants.footer2)
    || !sameWidth(widths.home2, savedWidths.home2) || !sameWidth(widths.inner2, savedWidths.inner2) || !sameWidth(widths.footer2, savedWidths.footer2)
}

/** Columns to write. Only values the admin changed. Logo 2 is omitted unless two logos are in use. */
export function placementSaveFields(savedVariants: PlacementVariants, draftVariants: PlacementVariants, savedWidths: PlacementWidths, draftWidths: PlacementWidths, dual: boolean) {
  const fields: Record<string, DealerLogoVariant | number | null> = {}
  const variant = (key: PlacementVariantKey, column: string) => {
    if (!sameVariant(draftVariants[key], savedVariants[key])) fields[column] = draftVariants[key]
  }
  const width = (key: PlacementWidthKey, column: string) => {
    if (!sameWidth(draftWidths[key], savedWidths[key])) fields[column] = draftWidths[key]
  }
  variant('inner1', 'logo_inner_variant')
  variant('footer1', 'logo_footer_variant')
  width('home1', 'logo_home_width')
  width('inner1', 'logo_inner_width')
  width('footer1', 'logo_footer_width')
  if (dual) {
    variant('inner2', 'logo_secondary_inner_variant')
    variant('footer2', 'logo_secondary_footer_variant')
    width('home2', 'logo_secondary_home_width')
    width('inner2', 'logo_secondary_inner_width')
    width('footer2', 'logo_secondary_footer_width')
  }
  return Object.keys(fields).length ? fields : null
}

// When an old row still shares the homepage color, preserve its current inner header
// before writing a new homepage color. Never derive a choice from the background.
export function preserveInnerColors(saved: PlacementDealer, changes: Record<string, unknown>, dual: boolean) {
  const keep: Record<string, DealerLogoVariant> = {}
  if (!saved.logo_inner_variant && !('logo_inner_variant' in changes) && 'logo_pages_variant' in changes
      && changes.logo_pages_variant !== (saved.logo_pages_variant ?? null)) {
    keep.logo_inner_variant = normalizeLogoVariant(saved.logo_pages_variant) ?? 'original'
  }
  if (dual && !saved.logo_secondary_inner_variant && !('logo_secondary_inner_variant' in changes)
      && 'logo_secondary_pages_variant' in changes && changes.logo_secondary_pages_variant !== (saved.logo_secondary_pages_variant ?? null)) {
    keep.logo_secondary_inner_variant = normalizeLogoVariant(saved.logo_secondary_pages_variant ?? saved.logo_inner_variant ?? saved.logo_pages_variant) ?? 'original'
  }
  return keep
}

export function emptyPlacementVariants(): PlacementVariants {
  return { ...EMPTY_VARIANTS }
}

export function emptyPlacementWidths(): PlacementWidths {
  return { ...EMPTY_WIDTHS }
}

/**
 * The dealer record the preview should draw for one context.
 * An unsaved homepage size or color is not copied onto the inner-page header.
 * Inner pages with no explicit choice keep the saved header logo, which is what the live site shows today.
 */
export function dealerForLogoPreview<T extends AdminDealer>(draft: T, saved: T, context: LogoPreviewContext): T {
  if (context !== 'inner') return draft
  const innerTouched = (draft.logo_inner_width ?? null) !== (saved.logo_inner_width ?? null)
  const inner2Touched = (draft.logo_secondary_inner_width ?? null) !== (saved.logo_secondary_inner_width ?? null)
  return {
    ...draft,
    logo_pages_variant: draft.logo_inner_variant ?? saved.logo_pages_variant ?? null,
    logo_secondary_pages_variant: draft.logo_secondary_inner_variant ?? saved.logo_secondary_pages_variant ?? null,
    logo_header_width: saved.logo_header_width ?? null,
    logo_secondary_header_width: saved.logo_secondary_header_width ?? null,
    logo_home_width: null,
    logo_secondary_home_width: null,
    logo_inner_width: innerTouched ? draft.logo_inner_width ?? null : (saved.logo_inner_width ?? saved.logo_header_width ?? null),
    logo_secondary_inner_width: inner2Touched ? draft.logo_secondary_inner_width ?? null : (saved.logo_secondary_inner_width ?? saved.logo_secondary_header_width ?? null),
  }
}

export type PortalLogoPlacement = {
  id: 'homepage-header' | 'homepage-hero' | 'inner-header' | 'footer'
  variant: DealerLogoVariant | null
  /** True when this placement has its own saved choice. False means the live site still uses the legacy header logo. */
  explicit: boolean
  width: number | null
  /** File for an explicit choice. Null when that variant was not uploaded. Never a different variant. */
  url: string | null
}

/** The three placements, in the shape the Door Builder should read. Homepage reports header and hero separately. */
export function portalLogoPlacements(dealer: AdminDealer): PortalLogoPlacement[] {
  const homeHeaderVariant = normalizeLogoVariant(dealer.logo_pages_variant)
  const homeHeroVariant = normalizeLogoVariant(dealer.logo_header_variant)
  const homeHeaderWidth = normalizeLogoWidth(dealer.logo_home_width) ?? normalizeLogoWidth(dealer.logo_header_width)
  const innerExplicit = normalizeLogoVariant(dealer.logo_inner_variant)
  const footerExplicit = normalizeLogoVariant(dealer.logo_footer_variant)
  return [
    {
      id: 'homepage-header',
      variant: homeHeaderVariant,
      explicit: homeHeaderVariant != null,
      width: homeHeaderWidth,
      url: homeHeaderVariant ? resolveVariantLogoUrl(dealer, homeHeaderVariant) : null,
    },
    {
      id: 'homepage-hero',
      variant: homeHeroVariant,
      explicit: homeHeroVariant != null,
      width: normalizeLogoWidth(dealer.logo_hero_width),
      url: homeHeroVariant ? resolveVariantLogoUrl(dealer, homeHeroVariant) : null,
    },
    {
      id: 'inner-header',
      variant: innerExplicit,
      explicit: innerExplicit != null,
      width: normalizeLogoWidth(dealer.logo_inner_width) ?? normalizeLogoWidth(dealer.logo_header_width),
      url: innerExplicit ? resolveVariantLogoUrl(dealer, innerExplicit) : null,
    },
    {
      id: 'footer',
      variant: footerExplicit,
      explicit: footerExplicit != null,
      width: normalizeLogoWidth(dealer.logo_footer_width),
      url: footerExplicit ? resolveVariantLogoUrl(dealer, footerExplicit) : null,
    },
  ]
}

export function placementWidthArea(context: LogoPreviewContext, homepage: 'header' | 'hero'): LogoWidthArea {
  if (context === 'footer') return 'footer'
  if (context === 'inner') return 'header'
  return homepage
}
