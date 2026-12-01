/**
 * Which logo each website location shows. The Portal (Branding Studio draft preview) and the Door Builder (live
 * site) keep byte-identical copies of this file so both read the saved choices the same way.
 *
 * Locations:
 * - header: the bar across the top of every page (the homepage header and every other page's top bar)
 * - hero:   the homepage hero, above the headline
 *
 * Saved in dealers.logo_header_choice / dealers.logo_hero_choice (proposed migration). When both are null the
 * dealer never used the location picker, and the existing logo_placement + logo_display columns decide exactly as
 * they do today (see legacyLogoLocations). Variations and widths stay per logo per location in their own columns.
 */
export type LogoLocation = 'header' | 'hero'
export type LogoLocationChoice = 'primary' | 'secondary' | 'both' | 'none'
export type LogoSlotName = 'primary' | 'secondary'
export type LogoLocationSurface = 'home-header' | 'home-hero' | 'page-header'

export const LOGO_LOCATION_CHOICES: readonly LogoLocationChoice[] = ['primary', 'secondary', 'both', 'none']

export type LogoLocationChoices = Record<LogoLocation, LogoLocationChoice>

export type LogoLocations = LogoLocationChoices & {
  /** True once a choice is saved. False means the legacy columns decide, unchanged. */
  explicit: boolean
}

export function normalizeLogoLocationChoice(value: unknown): LogoLocationChoice | null {
  return value === 'primary' || value === 'secondary' || value === 'both' || value === 'none' ? value : null
}

/**
 * Today's columns in the location model. logo_display 'dual' shows Logo 1 and Logo 2 side by side.
 * logo_placement 'header' shows the logo in every header and none in the hero; 'hero' shows it in the hero and in
 * every other page's top bar, and the homepage header leaves it out because the hero already shows it.
 */
export function legacyLogoLocations(placement: unknown, display: unknown): LogoLocationChoices {
  const shown: LogoLocationChoice = display === 'dual' ? 'both' : 'primary'
  return placement === 'header' ? { header: shown, hero: 'none' } : { header: shown, hero: shown }
}

export function logoLocations(input: { headerChoice?: unknown; heroChoice?: unknown; placement?: unknown; display?: unknown }): LogoLocations {
  const header = normalizeLogoLocationChoice(input.headerChoice)
  const hero = normalizeLogoLocationChoice(input.heroChoice)
  const legacy = legacyLogoLocations(input.placement, input.display)
  if (header == null && hero == null) return { ...legacy, explicit: false }
  return { header: header ?? legacy.header, hero: hero ?? legacy.hero, explicit: true }
}

export function choiceSlots(choice: LogoLocationChoice): LogoSlotName[] {
  if (choice === 'both') return ['primary', 'secondary']
  if (choice === 'primary' || choice === 'secondary') return [choice]
  return []
}

export function surfaceLocation(surface: LogoLocationSurface): LogoLocation {
  return surface === 'home-hero' ? 'hero' : 'header'
}

/** Logos one surface shows, in order. The homepage header leaves out a logo the hero already shows. */
export function surfaceLogoSlots(locations: LogoLocationChoices, surface: LogoLocationSurface): LogoSlotName[] {
  if (surface === 'home-hero') return choiceSlots(locations.hero)
  const header = choiceSlots(locations.header)
  if (surface === 'page-header') return header
  const hero = choiceSlots(locations.hero)
  return header.filter((slot) => !hero.includes(slot))
}

/**
 * The closest legacy columns for a set of choices. The Studio saves them with the choices so a reader that only
 * knows logo_placement + logo_display (or a rollback of the new columns) stays as close as possible.
 */
export function legacyColumnsForLocations(choices: LogoLocationChoices): { logo_placement: 'header' | 'hero'; logo_display: 'single' | 'dual' } {
  const usesLogo2 = choiceSlots(choices.header).includes('secondary') || choiceSlots(choices.hero).includes('secondary')
  return { logo_placement: choices.hero === 'none' ? 'header' : 'hero', logo_display: usesLogo2 ? 'dual' : 'single' }
}
