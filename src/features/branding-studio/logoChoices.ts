import {
  doorBuilderHeaderSurface,
  doorBuilderLogoWhenVariantUnset,
  isLightBrandColor,
  normalizeLogoDisplay,
  normalizeLogoVariant,
  resolveDisplayedLogo,
  resolveVariantLogoUrl,
  secondaryLogoSource,
  type DealerLogoVariant,
  type DealerLogoVariantSource,
} from '../../utils/dealerLogoVariants.ts'

/**
 * Logo choices the Studio edits. They map one-to-one onto existing dealer columns, so no schema change is needed:
 * - homepage1  -> logo_header_variant            (Logo 1 on the homepage, in whichever spot logo_placement picks)
 * - pages1     -> logo_pages_variant             (Logo 1 in the top bar of every other page)
 * - homepage2  -> logo_secondary_header_variant  (Logo 2 on the homepage; null follows Logo 1)
 * - pages2     -> logo_secondary_pages_variant   (Logo 2 on other pages; null follows Logo 1)
 * logo_placement (header | hero) and logo_display (single | dual) are separate columns, so changing where a logo
 * appears never writes a variant column, and changing a variant never writes placement.
 */
export type LogoChoices = {
  homepage1: DealerLogoVariant | null
  pages1: DealerLogoVariant | null
  homepage2: DealerLogoVariant | null
  pages2: DealerLogoVariant | null
}

export type LogoChoiceKey = keyof LogoChoices
export type LogoSlot = 'primary' | 'secondary'
export type LogoArea = 'homepage' | 'pages'
export type HomepageSpot = 'header' | 'hero'

export type LogoChoiceDealer = DealerLogoVariantSource & {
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
}

export function choiceKey(slot: LogoSlot, area: LogoArea): LogoChoiceKey {
  if (slot === 'primary') return area === 'homepage' ? 'homepage1' : 'pages1'
  return area === 'homepage' ? 'homepage2' : 'pages2'
}

export function savedLogoChoices(dealer: LogoChoiceDealer): LogoChoices {
  return {
    homepage1: normalizeLogoVariant(dealer.logo_header_variant),
    pages1: normalizeLogoVariant(dealer.logo_pages_variant),
    homepage2: normalizeLogoVariant(dealer.logo_secondary_header_variant),
    pages2: normalizeLogoVariant(dealer.logo_secondary_pages_variant),
  }
}

/** Dealer columns for a set of choices. Used for the draft preview and for saving. */
export function choiceColumns(choices: LogoChoices) {
  return {
    logo_header_variant: choices.homepage1,
    logo_pages_variant: choices.pages1,
    logo_secondary_header_variant: choices.homepage2,
    logo_secondary_pages_variant: choices.pages2,
  }
}

/** Logo 2 choices only count while two logos are shown; single-logo saves never write them. */
export function logoChoicesChanged(saved: LogoChoices, draft: LogoChoices | null, dual: boolean) {
  if (!draft) return false
  if (draft.homepage1 !== saved.homepage1 || draft.pages1 !== saved.pages1) return true
  return dual && (draft.homepage2 !== saved.homepage2 || draft.pages2 !== saved.pages2)
}

export function slotChoicesChanged(slot: LogoSlot, saved: LogoChoices, draft: LogoChoices | null) {
  if (!draft) return false
  return slot === 'primary'
    ? draft.homepage1 !== saved.homepage1 || draft.pages1 !== saved.pages1
    : draft.homepage2 !== saved.homepage2 || draft.pages2 !== saved.pages2
}

function slotSource(dealer: LogoChoiceDealer, slot: LogoSlot): DealerLogoVariantSource {
  return slot === 'primary' ? dealer : secondaryLogoSource(dealer)
}

/** Background the logo sits on: the header color for the homepage header and every other page, white for the hero. */
export function areaBackground(dealer: LogoChoiceDealer, area: LogoArea, spot: HomepageSpot) {
  return area === 'homepage' && spot === 'hero' ? '#ffffff' : doorBuilderHeaderSurface(dealer)
}

export type EffectiveLogo = {
  /** Variant the live site draws, when it matches a known file. */
  variant: DealerLogoVariant | null
  url: string | null
  /** True when no choice is saved and the Door Builder picks automatically. */
  automatic: boolean
  /** Logo 2 with no choice of its own follows Logo 1. */
  followsLogo1: boolean
}

function variantForUrl(source: DealerLogoVariantSource, url: string | null): DealerLogoVariant | null {
  if (!url) return null
  for (const variant of ['original', 'white', 'black'] as const) {
    if (resolveVariantLogoUrl(source, variant) === url) return variant
  }
  return null
}

/**
 * What the Door Builder shows for one logo in one area. Mirrors Door Builder `dealerSurfaceLogo`:
 * an explicit choice is used as chosen. With no choice saved, the legacy rule picks the white file on a dark header
 * and the original everywhere else. That legacy rule is why moving an unset logo to Header used to turn it white.
 */
export function effectiveLogo(dealer: LogoChoiceDealer, choices: LogoChoices, slot: LogoSlot, area: LogoArea, spot: HomepageSpot): EffectiveLogo {
  const source = slotSource(dealer, slot)
  const own = choices[choiceKey(slot, area)]
  const logo1 = choices[choiceKey('primary', area)]
  const chosen = slot === 'secondary' ? own ?? logo1 : own
  if (chosen) {
    const url = slot === 'secondary' ? resolveVariantLogoUrl(source, chosen) : resolveDisplayedLogo(source, chosen)
    return { variant: variantForUrl(source, url) ?? (url ? chosen : null), url, automatic: false, followsLogo1: slot === 'secondary' && !own }
  }
  const legacySurface = area === 'homepage' && spot === 'hero'
    ? 'light-surface'
    : isLightBrandColor(doorBuilderHeaderSurface(dealer)) ? 'light-surface' : 'dark-header'
  const url = doorBuilderLogoWhenVariantUnset(source, legacySurface)
  return { variant: variantForUrl(source, url), url, automatic: true, followsLogo1: slot === 'secondary' }
}

/**
 * Moving the homepage logo between Header and Hero must not change which file is shown. A dealer with no saved
 * homepage choice gets the automatic file pinned as an explicit draft choice before the move, so the legacy
 * dark-header rule cannot swap it. Explicit choices are returned untouched. Nothing is written until Save Changes.
 */
export function pinChoicesForSpotChange(dealer: LogoChoiceDealer, choices: LogoChoices, from: HomepageSpot): LogoChoices {
  const next = { ...choices }
  if (next.homepage1 == null && dealer.logo_url) {
    const shown = effectiveLogo(dealer, choices, 'primary', 'homepage', from)
    if (shown.variant) next.homepage1 = shown.variant
  }
  if (normalizeLogoDisplay(dealer.logo_display) === 'dual' && next.homepage2 == null && choices.homepage1 == null && dealer.logo_secondary_url) {
    const shown = effectiveLogo(dealer, choices, 'secondary', 'homepage', from)
    if (shown.variant) next.homepage2 = shown.variant
  }
  return next
}

export type LocationRow = {
  id: 'homepage' | 'pages'
  label: string
  logos: Array<{ slot: LogoSlot; label: string; variant: DealerLogoVariant | null; automatic: boolean; followsLogo1: boolean; missing: boolean }>
}

export const VARIANT_LABEL: Record<DealerLogoVariant, string> = { original: 'Original', white: 'White', black: 'Black' }

/** Plain summary of which logo and which variation each website location uses. */
export function logoLocationSummary(dealer: LogoChoiceDealer, choices: LogoChoices, spot: HomepageSpot): LocationRow[] {
  const dual = normalizeLogoDisplay(dealer.logo_display) === 'dual' && Boolean(dealer.logo_secondary_url)
  const row = (id: LogoArea, label: string): LocationRow => {
    const logos: LocationRow['logos'] = []
    if (dealer.logo_url) {
      const shown = effectiveLogo(dealer, choices, 'primary', id, spot)
      logos.push({ slot: 'primary', label: 'Logo 1', variant: shown.variant, automatic: shown.automatic, followsLogo1: false, missing: !shown.url })
      if (dual && shown.url) {
        const second = effectiveLogo(dealer, choices, 'secondary', id, spot)
        logos.push({ slot: 'secondary', label: 'Logo 2', variant: second.variant, automatic: second.automatic, followsLogo1: second.followsLogo1, missing: !second.url })
      }
    }
    return { id, label, logos }
  }
  return [
    row('homepage', spot === 'header' ? 'Homepage header' : 'Homepage hero (above the headline)'),
    row('pages', 'Top bar on every other page'),
  ]
}
