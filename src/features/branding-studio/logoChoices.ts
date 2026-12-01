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
import { normalizeLogoWidth } from '../../utils/logoWidth.ts'
import { logoLocations, surfaceLogoSlots, type LogoLocationChoice, type LogoLocationChoices, type LogoLocationSurface } from '../../utils/logoLocations.ts'

/**
 * Logo choices the Studio edits: one variation per logo per LOCATION. Header and Hero are independent.
 * They map one-to-one onto existing dealer columns, so no schema change is needed:
 * - header1 -> logo_pages_variant             (Logo 1 in the header: the homepage header when the spot is Header,
 *                                              and the top bar of every other page)
 * - hero1   -> logo_header_variant            (Logo 1 in the homepage hero, used when the spot is Hero)
 * - header2 -> logo_secondary_pages_variant   (Logo 2 in the header; null follows Logo 1)
 * - hero2   -> logo_secondary_header_variant  (Logo 2 in the hero; null follows Logo 1)
 * logo_placement (header | hero) only says which homepage location is in use. Moving the logo never writes a
 * variation column and changing a variation never writes placement. Door Builder reads the same mapping
 * (home-hero -> logo_header_variant, every header -> logo_pages_variant), see doorBuilderLogoPreview.
 */
export type LogoChoices = {
  header1: DealerLogoVariant | null
  hero1: DealerLogoVariant | null
  header2: DealerLogoVariant | null
  hero2: DealerLogoVariant | null
}

export type LogoChoiceKey = keyof LogoChoices
export type LogoSlot = 'primary' | 'secondary'
export type LogoArea = 'header' | 'hero'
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
  logo_header_choice?: string | null
  logo_hero_choice?: string | null
}

export function choiceKey(slot: LogoSlot, area: LogoArea): LogoChoiceKey {
  if (slot === 'primary') return area === 'header' ? 'header1' : 'hero1'
  return area === 'header' ? 'header2' : 'hero2'
}

export function savedLogoChoices(dealer: LogoChoiceDealer): LogoChoices {
  return {
    header1: normalizeLogoVariant(dealer.logo_pages_variant),
    hero1: normalizeLogoVariant(dealer.logo_header_variant),
    header2: normalizeLogoVariant(dealer.logo_secondary_pages_variant),
    hero2: normalizeLogoVariant(dealer.logo_secondary_header_variant),
  }
}

/** Dealer columns for a set of choices. Used for the draft preview and for saving. */
export function choiceColumns(choices: LogoChoices) {
  return {
    logo_header_variant: choices.hero1,
    logo_pages_variant: choices.header1,
    logo_secondary_header_variant: choices.hero2,
    logo_secondary_pages_variant: choices.header2,
  }
}

/** Logo 2 choices only count while two logos are shown; single-logo saves never write them. */
export function logoChoicesChanged(saved: LogoChoices, draft: LogoChoices | null, dual: boolean) {
  if (!draft) return false
  if (draft.header1 !== saved.header1 || draft.hero1 !== saved.hero1) return true
  return dual && (draft.header2 !== saved.header2 || draft.hero2 !== saved.hero2)
}

export function slotChoicesChanged(slot: LogoSlot, saved: LogoChoices, draft: LogoChoices | null) {
  if (!draft) return false
  return slot === 'primary'
    ? draft.header1 !== saved.header1 || draft.hero1 !== saved.hero1
    : draft.header2 !== saved.header2 || draft.hero2 !== saved.hero2
}

function slotSource(dealer: LogoChoiceDealer, slot: LogoSlot): DealerLogoVariantSource {
  return slot === 'primary' ? dealer : secondaryLogoSource(dealer)
}

/** Background the logo sits on: the header color for every header, white for the hero. */
export function areaBackground(dealer: LogoChoiceDealer, area: LogoArea) {
  return area === 'hero' ? '#ffffff' : doorBuilderHeaderSurface(dealer)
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
 * What the Door Builder shows for one logo in one location. Mirrors Door Builder `dealerSurfaceLogo`:
 * an explicit choice is used exactly as chosen, whatever the background. Only when NO choice has ever been saved
 * does the Door Builder's legacy fallback pick a file (white on a dark header, original in the hero). The Studio
 * labels that case "automatic" and never turns it into a saved choice on its own.
 */
export function effectiveLogo(dealer: LogoChoiceDealer, choices: LogoChoices, slot: LogoSlot, area: LogoArea): EffectiveLogo {
  const source = slotSource(dealer, slot)
  const own = choices[choiceKey(slot, area)]
  const logo1 = choices[choiceKey('primary', area)]
  const chosen = slot === 'secondary' ? own ?? logo1 : own
  if (chosen) {
    const url = slot === 'secondary' ? resolveVariantLogoUrl(source, chosen) : resolveDisplayedLogo(source, chosen)
    return { variant: variantForUrl(source, url) ?? (url ? chosen : null), url, automatic: false, followsLogo1: slot === 'secondary' && !own }
  }
  const legacySurface = area === 'hero'
    ? 'light-surface'
    : isLightBrandColor(doorBuilderHeaderSurface(dealer)) ? 'light-surface' : 'dark-header'
  const url = doorBuilderLogoWhenVariantUnset(source, legacySurface)
  return { variant: variantForUrl(source, url), url, automatic: true, followsLogo1: slot === 'secondary' }
}

export type LocationRow = {
  /** homepage + pages before a Header/Hero logo choice is saved; home-header, home-hero + pages after. */
  id: 'homepage' | 'home-header' | 'home-hero' | 'pages'
  area: LogoArea
  label: string
  logos: Array<{ slot: LogoSlot; label: string; variant: DealerLogoVariant | null; automatic: boolean; followsLogo1: boolean; missing: boolean }>
}

export const VARIANT_LABEL: Record<DealerLogoVariant, string> = { original: 'Original', white: 'White', black: 'Black' }

/** Plain summary of which logo and which variation each website location uses. */
export function logoLocationSummary(dealer: LogoChoiceDealer, choices: LogoChoices, spot: HomepageSpot): LocationRow[] {
  const locations = logoLocations({ headerChoice: dealer.logo_header_choice, heroChoice: dealer.logo_hero_choice, placement: dealer.logo_placement, display: dealer.logo_display })
  if (locations.explicit) {
    const files = { primary: Boolean(dealer.logo_url), secondary: Boolean(dealer.logo_secondary_url) }
    const row = (id: LocationRow['id'], surface: LogoLocationSurface, area: LogoArea, label: string): LocationRow => ({
      id,
      area,
      label,
      logos: surfaceLogoSlots(locations, surface).filter((slot) => files[slot]).map((slot) => {
        const shown = effectiveLogo(dealer, choices, slot, area)
        return { slot, label: slot === 'primary' ? 'Logo 1' : 'Logo 2', variant: shown.variant, automatic: shown.automatic, followsLogo1: shown.followsLogo1, missing: !shown.url }
      }),
    })
    return [
      row('home-header', 'home-header', 'header', 'Homepage header'),
      row('home-hero', 'home-hero', 'hero', 'Homepage hero'),
      row('pages', 'page-header', 'header', 'Top bar on every other page'),
    ]
  }
  const dual = normalizeLogoDisplay(dealer.logo_display) === 'dual' && Boolean(dealer.logo_secondary_url)
  const row = (id: LocationRow['id'], area: LogoArea, label: string): LocationRow => {
    const logos: LocationRow['logos'] = []
    if (dealer.logo_url) {
      const shown = effectiveLogo(dealer, choices, 'primary', area)
      logos.push({ slot: 'primary', label: 'Logo 1', variant: shown.variant, automatic: shown.automatic, followsLogo1: false, missing: !shown.url })
      if (dual && shown.url) {
        const second = effectiveLogo(dealer, choices, 'secondary', area)
        logos.push({ slot: 'secondary', label: 'Logo 2', variant: second.variant, automatic: second.automatic, followsLogo1: second.followsLogo1, missing: !second.url })
      }
    }
    return { id, area, label, logos }
  }
  return [
    row('homepage', spot, spot === 'header' ? 'Homepage header' : 'Homepage hero (above the headline)'),
    row('pages', 'header', 'Top bar on every other page'),
  ]
}

/**
 * Optional logo widths the Studio edits: one desktop width (px) per logo per LOCATION, like the variations.
 * Null keeps the automatic size the website shows today. Columns (added by the proposed logo-widths migration):
 * - header1 -> logo_header_width, hero1 -> logo_hero_width
 * - header2 -> logo_secondary_header_width, hero2 -> logo_secondary_hero_width
 * Moving the homepage spot never writes a width, and a width never writes placement or a variation.
 */
export type LogoWidths = Record<LogoChoiceKey, number | null>

export type LogoWidthDealer = {
  logo_header_width?: number | null
  logo_hero_width?: number | null
  logo_secondary_header_width?: number | null
  logo_secondary_hero_width?: number | null
}

export function savedLogoWidths(dealer: LogoWidthDealer): LogoWidths {
  return {
    header1: normalizeLogoWidth(dealer.logo_header_width),
    hero1: normalizeLogoWidth(dealer.logo_hero_width),
    header2: normalizeLogoWidth(dealer.logo_secondary_header_width),
    hero2: normalizeLogoWidth(dealer.logo_secondary_hero_width),
  }
}

/** Dealer columns for a set of widths. Used for the draft preview and for saving. */
export function widthColumns(widths: LogoWidths) {
  return {
    logo_header_width: widths.header1,
    logo_hero_width: widths.hero1,
    logo_secondary_header_width: widths.header2,
    logo_secondary_hero_width: widths.hero2,
  }
}

/** Logo 2 widths only count while two logos are shown, the same rule as Logo 2 variations. */
export function logoWidthsChanged(saved: LogoWidths, draft: LogoWidths | null, dual: boolean) {
  if (!draft) return false
  if (draft.header1 !== saved.header1 || draft.hero1 !== saved.hero1) return true
  return dual && (draft.header2 !== saved.header2 || draft.hero2 !== saved.hero2)
}

/** Columns to write. A single-logo save keeps Logo 2's saved widths as they are. */
export function logoWidthSaveFields(saved: LogoWidths, draft: LogoWidths, dual: boolean) {
  const next = dual ? draft : { ...draft, header2: saved.header2, hero2: saved.hero2 }
  return widthColumns(next)
}

export function slotWidthsChanged(slot: LogoSlot, saved: LogoWidths, draft: LogoWidths | null) {
  if (!draft) return false
  return slot === 'primary'
    ? draft.header1 !== saved.header1 || draft.hero1 !== saved.hero1
    : draft.header2 !== saved.header2 || draft.hero2 !== saved.hero2
}

/** Header and Hero logo choices the Studio edits. Before one is saved they come from logo_placement + logo_display. */
export function savedLogoLocations(dealer: LogoChoiceDealer): LogoLocationChoices {
  const { header, hero } = logoLocations({ headerChoice: dealer.logo_header_choice, heroChoice: dealer.logo_hero_choice, placement: dealer.logo_placement, display: dealer.logo_display })
  return { header, hero }
}

export function logoLocationsChanged(saved: LogoLocationChoices, draft: LogoLocationChoices | null) {
  return draft != null && (draft.header !== saved.header || draft.hero !== saved.hero)
}

export const LOCATION_CHOICE_LABEL: Record<LogoLocationChoice, string> = { primary: 'Logo 1', secondary: 'Logo 2', both: 'Both logos', none: 'None' }

/** The four variation arguments, in logoVariantSavePlan order (hero1, header1, hero2, header2), for a set of choices. */
export function variantArgs(choices: LogoChoices): [DealerLogoVariant | null, DealerLogoVariant | null, DealerLogoVariant | null, DealerLogoVariant | null] {
  const columns = choiceColumns(choices)
  return [columns.logo_header_variant, columns.logo_pages_variant, columns.logo_secondary_header_variant, columns.logo_secondary_pages_variant]
}

/**
 * Logo layout columns one Studio save writes together (update_my_dealer_logo_layout): all of them or none of them.
 * A column that is not present keeps its saved value.
 */
export type LogoLayoutChanges = Partial<{
  logo_header_choice: LogoLocationChoice | null
  logo_hero_choice: LogoLocationChoice | null
  logo_display: 'single' | 'dual'
  logo_placement: HomepageSpot
  logo_header_variant: DealerLogoVariant | null
  logo_pages_variant: DealerLogoVariant | null
  logo_secondary_header_variant: DealerLogoVariant | null
  logo_secondary_pages_variant: DealerLogoVariant | null
  logo_header_width: number | null
  logo_hero_width: number | null
  logo_secondary_header_width: number | null
  logo_secondary_hero_width: number | null
}>

/** Combines the changed logo settings into one write. Unchanged groups are passed as null and add nothing. */
export function logoLayoutChanges(changed: {
  locations: LogoLocationChoices | null
  display: 'single' | 'dual' | null
  placement: HomepageSpot | null
  variants: Partial<Record<'logo_header_variant' | 'logo_pages_variant' | 'logo_secondary_header_variant' | 'logo_secondary_pages_variant', DealerLogoVariant | null>> | null
  widths: ReturnType<typeof widthColumns> | null
}): LogoLayoutChanges | null {
  const changes: LogoLayoutChanges = {
    ...(changed.locations ? { logo_header_choice: changed.locations.header, logo_hero_choice: changed.locations.hero } : {}),
    ...(changed.display ? { logo_display: changed.display } : {}),
    ...(changed.placement ? { logo_placement: changed.placement } : {}),
    ...(changed.variants ?? {}),
    ...(changed.widths ?? {}),
  }
  return Object.keys(changes).length ? changes : null
}
