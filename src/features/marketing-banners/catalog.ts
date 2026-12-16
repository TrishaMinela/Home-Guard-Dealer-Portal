import type { CtaRegion } from './ctaRecolor.ts'
import { normalizePlacement, type BannerPlacement } from './placement.ts'

export type BannerCategory = 'landscape' | 'square'

export type MarketingBannerDefinition = {
  slot: number
  category: BannerCategory
  headline: string
  width: number
  height: number
  placement: BannerPlacement
  /** Approximate logo region. These positions are unverified defaults. */
  region: string
  /**
   * The button baked into the approved artwork (template pixels). Every approved design is one flattened image; the
   * button colors can change only because the button is a flat fill with white lettering and a soft lettering shadow
   * (checked again in the browser before any recolor). Measured from public/marketing-banner-fixtures.
   */
  cta: CtaRegion | null
}

/** The red and white of the button in every approved design. */
const HGI_CTA = { fill: '#e72024', ink: '#ffffff' } as const

/** All eight designs are offered. Slot numbers stay fixed. */
export function availableMarketingBanners() {
  return MARKETING_BANNERS
}

/**
 * The original "Build a Door Made for Your Home" artwork.
 * A stored upload may exist for these slots, but the library keeps showing
 * the repo fixtures so the restored design is the one dealers see.
 * The stored file and its database row are left unchanged.
 */
const RESTORED_ORIGINAL_SLOTS = new Set([1, 5])

export const MARKETING_BANNERS: readonly MarketingBannerDefinition[] = [
  {
    slot: 1,
    category: 'landscape',
    headline: 'Build a Door Made for Your Home',
    width: 851,
    height: 315,
    region: 'upper left',
    placement: { x: 4, y: 6, width: 30, height: 42, padding: 2, maxLogoWidth: null, maxLogoHeight: null },
    cta: { x: 57, y: 191, width: 237, height: 51, radius: 17.5, ...HGI_CTA },
  },
  {
    slot: 2,
    category: 'landscape',
    headline: 'Your Home. Your Style. Your Door.',
    width: 851,
    height: 315,
    region: 'lower-right brick; too narrow for a wide logo',
    placement: { x: 90.01, y: 50.16, width: 9.4, height: 24.13, padding: 0.4, maxLogoWidth: null, maxLogoHeight: null },
    cta: { x: -40, y: 232, width: 424, height: 51, radius: 19, ...HGI_CTA },
  },
  {
    slot: 3,
    category: 'landscape',
    headline: 'A New Look Starts at Your Door',
    width: 851,
    height: 315,
    region: 'lower right, below the button',
    placement: { x: 66, y: 70, width: 30, height: 26, padding: 1.5, maxLogoWidth: null, maxLogoHeight: null },
    cta: { x: 399, y: 173, width: 298, height: 50, radius: 17, ...HGI_CTA },
  },
  {
    slot: 4,
    category: 'landscape',
    headline: 'See Your Vision Come to Life',
    width: 851,
    height: 315,
    region: 'lower right, below the button',
    placement: { x: 54, y: 74, width: 42, height: 22, padding: 1.5, maxLogoWidth: null, maxLogoHeight: null },
    cta: { x: 413, y: 172, width: 339, height: 51, radius: 17.5, ...HGI_CTA },
  },
  {
    slot: 5,
    category: 'square',
    headline: 'Build a Door Made for Your Home',
    width: 1080,
    height: 1080,
    region: 'upper area, slightly left of center',
    placement: { x: 28, y: 4, width: 36, height: 20, padding: 1.5, maxLogoWidth: null, maxLogoHeight: null },
    cta: { x: 235, y: 847, width: 610, height: 115, radius: 18, ...HGI_CTA },
  },
  {
    slot: 6,
    category: 'square',
    headline: 'Your Home. Your Style. Your Door.',
    width: 1080,
    height: 1080,
    region: 'upper left, above the headline',
    placement: { x: 3, y: 2, width: 42, height: 16, padding: 1.2, maxLogoWidth: null, maxLogoHeight: null },
    cta: { x: -40, y: 654, width: 644, height: 111, radius: 16.5, ...HGI_CTA },
  },
  {
    slot: 7,
    category: 'square',
    headline: 'A New Look Starts at Your Door',
    width: 1080,
    height: 1080,
    region: 'left side, above the headline',
    placement: { x: 0.8, y: 44, width: 18.5, height: 13, padding: 0.6, maxLogoWidth: null, maxLogoHeight: null },
    cta: { x: 64, y: 887, width: 675, height: 116, radius: 17.5, ...HGI_CTA },
  },
  {
    slot: 8,
    category: 'square',
    headline: 'See Your Vision Come to Life',
    width: 1080,
    height: 1080,
    region: 'upper right',
    placement: { x: 62, y: 5, width: 32, height: 22, padding: 1.5, maxLogoWidth: null, maxLogoHeight: null },
    cta: { x: 79, y: 908, width: 790, height: 119, radius: 17.5, ...HGI_CTA },
  },
]

export function fixtureImageUrl(slot: number): string {
  const definition = MARKETING_BANNERS.find((item) => item.slot === slot)
  const shape = definition?.category ?? 'landscape'
  return `/marketing-banner-fixtures/banner-${String(slot).padStart(2, '0')}-${shape}.png`
}

export type RemoteBannerInput = {
  slot: number
  headline?: string | null
  imageUrl?: string | null
  imageWidth?: number | null
  imageHeight?: number | null
  placement?: unknown
  placementVerified?: boolean | null
  /** Public dealer-logos URL when the template references a library file instead of a private copy. */
  libraryImageUrl?: string | null
}

export function bannerUsesStoredArtwork(slot: number): boolean {
  return !RESTORED_ORIGINAL_SLOTS.has(slot)
}

export type ResolvedMarketingBanner = {
  slot: number
  category: BannerCategory
  headline: string
  width: number
  height: number
  region: string
  placement: BannerPlacement
  placementVerified: boolean
  placementLabel: string
  imageUrl: string
  imageSource: 'fixture' | 'storage'
  /** Where the artwork's button is, or null when its colors cannot be changed (see ctaRecolor.ts). */
  cta: CtaRegion | null
}

export type BannerLibraryData = {
  templates: ResolvedMarketingBanner[]
  source: 'remote' | 'fixtures'
  notice: string | null
}

const FIXTURE_NOTICE = 'These logo positions are suggested starting points. A Home Guard admin can adjust them.'

function fixtureBanner(definition: MarketingBannerDefinition): ResolvedMarketingBanner {
  return {
    slot: definition.slot,
    category: definition.category,
    headline: definition.headline,
    width: definition.width,
    height: definition.height,
    region: definition.region,
    placement: definition.placement,
    placementVerified: false,
    placementLabel: 'Suggested logo position',
    imageUrl: fixtureImageUrl(definition.slot),
    imageSource: 'fixture',
    cta: definition.cta,
  }
}

function mergeBanner(definition: MarketingBannerDefinition, remote: RemoteBannerInput | undefined): ResolvedMarketingBanner {
  const fallback = fixtureBanner(definition)
  if (!remote) return fallback
  const placement = normalizePlacement(remote.placement) ?? definition.placement
  const libraryImage = remote.libraryImageUrl?.trim() ?? ''
  const storedImage = libraryImage || remote.imageUrl?.trim() || ''
  const useStoredImage = storedImage.length > 0 && !RESTORED_ORIGINAL_SLOTS.has(definition.slot)
  const imageUrl = useStoredImage ? storedImage : fallback.imageUrl
  const imageSource = useStoredImage ? 'storage' as const : 'fixture' as const
  const width = imageSource === 'storage' && remote.imageWidth && remote.imageWidth > 0 ? remote.imageWidth : definition.width
  const height = imageSource === 'storage' && remote.imageHeight && remote.imageHeight > 0 ? remote.imageHeight : definition.height
  const headline = remote.headline?.trim() ? remote.headline.trim() : definition.headline
  const placementVerified = remote.placementVerified === true
  return {
    ...fallback,
    headline,
    width,
    height,
    placement,
    placementVerified,
    placementLabel: placementVerified ? 'Approved logo position' : 'Suggested logo position',
    imageUrl,
    imageSource,
    // An uploaded replacement keeps the measured button only at the same pixel size; the browser still checks its pixels.
    cta: imageSource === 'fixture' || (width === definition.width && height === definition.height) ? definition.cta : null,
  }
}

export function resolveMarketingBanners(remote: RemoteBannerInput[] | null): BannerLibraryData {
  const listed = availableMarketingBanners()
  if (!remote) {
    return {
      source: 'fixtures',
      notice: FIXTURE_NOTICE,
      templates: listed.map(fixtureBanner),
    }
  }
  const templates = listed.map((definition) => mergeBanner(definition, remote.find((item) => item.slot === definition.slot)))
  const usingDemoArt = templates.some((item) => item.imageSource === 'fixture')
  return {
    source: 'remote',
    notice: usingDemoArt
      ? 'Some designs still use the standard Home Guard artwork. Logo positions stay as suggestions until a Home Guard admin approves them.'
      : null,
    templates,
  }
}

export function bannersInCategory(templates: readonly ResolvedMarketingBanner[], category: BannerCategory) {
  return templates.filter((item) => item.category === category)
}
