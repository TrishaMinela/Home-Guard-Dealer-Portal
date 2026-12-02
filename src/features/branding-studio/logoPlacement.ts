import { choiceSlots, legacyLogoLocations, logoLocations, type LogoLocationChoice, type LogoLocationChoices } from '../../utils/logoLocations.ts'
import { automaticLogoWidth, logoWidthScale, type LogoNaturalSize } from '../../utils/logoWidth.ts'
import { choiceKey, type LogoArea, type LogoChoiceKey, type LogoChoices, type LogoWidths } from './logoChoices.ts'

/**
 * Logo placement on the Logos tab: exactly TWO options, and only one can be on.
 * - header: the logo shows in the website navigation header, none in the homepage hero
 * - hero:   the logo shows in the homepage hero, none in the header
 *
 * It is a view over the two saved location choices (dealers.logo_header_choice / logo_hero_choice), so no new
 * column or migration is needed. Saving writes Header as { header: <logo>, hero: 'none' } and Hero as
 * { header: 'none', hero: <logo> }, plus the closest old logo_placement / logo_display values (the existing
 * update_my_dealer_logo_layout call). A third placement (Both, No Logo) is never offered or written.
 *
 * READ FALLBACK for records saved before this change. Nothing in the database is rewritten when a dealer opens
 * the Studio; the record only changes when the dealer saves.
 * - Never used the location picker (both choice columns empty): logo_placement decides, exactly as today.
 * - Saved choices show a logo in the header only -> Header; in the hero only -> Hero.
 * - Saved choices show a logo in BOTH header and hero ("Both") -> Header (fallback, `fallback: 'both'`).
 * - Saved choices show no logo in either ("No Logo") -> Header (fallback, `fallback: 'none'`).
 */
export type LogoPlacementChoice = 'header' | 'hero'

export const LOGO_PLACEMENT_CHOICES: readonly LogoPlacementChoice[] = ['header', 'hero']

export const LOGO_PLACEMENT_LABEL: Record<LogoPlacementChoice, string> = { header: 'Header', hero: 'Hero' }

export const LOGO_PLACEMENT_DESCRIPTION: Record<LogoPlacementChoice, string> = {
  header: 'Show your logo in the website navigation header.',
  hero: 'Show your logo in the homepage hero.',
}

export const LOGO_AREAS: readonly LogoArea[] = ['header', 'hero']

export type LogoFiles = { primary: boolean; secondary: boolean }

/** Which logo a location may show with the files that exist now. None is always possible. */
export function logoChoiceAvailable(choice: LogoLocationChoice, files: LogoFiles) {
  if (choice === 'none') return true
  if (choice === 'both') return files.primary && files.secondary
  return files[choice]
}

/** The logo shown when nothing is chosen yet: Logo 1, else Logo 2. */
export function defaultLogoChoice(files: LogoFiles): LogoLocationChoice {
  return files.primary || !files.secondary ? 'primary' : 'secondary'
}

/** The logos a dealer can pick from, in order: Logo 1, Logo 2, and the two side by side. A saved pick whose file is gone stays visible. */
export function logoSelectionOptions(files: LogoFiles, current: LogoLocationChoice): Array<Exclude<LogoLocationChoice, 'none'>> {
  const all: Array<Exclude<LogoLocationChoice, 'none'>> = ['primary', 'secondary', 'both']
  return all.filter((value) => logoChoiceAvailable(value, files) || current === value)
}

export type SimplePlacement = {
  placement: LogoPlacementChoice
  /** The two-option form of the saved record: one location shows the logo, the other shows none. */
  locations: LogoLocationChoices
  /** 'both' / 'none' when the saved record was a third option that is now shown as Header. */
  fallback: 'both' | 'none' | null
  /** True once the dealer saved Header/Hero logo choices. False means logo_placement + logo_display decide. */
  explicit: boolean
}

export type PlacementRecord = {
  logo_header_choice?: unknown
  logo_hero_choice?: unknown
  logo_placement?: unknown
  logo_display?: unknown
}

/** The two-option placement for a saved dealer record (see the read fallback above). */
export function simplePlacement(record: PlacementRecord, files: LogoFiles): SimplePlacement {
  const saved = logoLocations({ headerChoice: record.logo_header_choice, heroChoice: record.logo_hero_choice, placement: record.logo_placement, display: record.logo_display })
  if (!saved.explicit) {
    // The old two-value setting: Hero shows the logo in the hero; Header shows it in the header.
    const logo = legacyLogoLocations(record.logo_placement, record.logo_display).header
    return record.logo_placement === 'header'
      ? { placement: 'header', locations: { header: logo, hero: 'none' }, fallback: null, explicit: false }
      : { placement: 'hero', locations: { header: 'none', hero: logo }, fallback: null, explicit: false }
  }
  const headerOn = saved.header !== 'none'
  const heroOn = saved.hero !== 'none'
  if (headerOn && !heroOn) return { placement: 'header', locations: { header: saved.header, hero: 'none' }, fallback: null, explicit: true }
  if (heroOn && !headerOn) return { placement: 'hero', locations: { header: 'none', hero: saved.hero }, fallback: null, explicit: true }
  if (headerOn && heroOn) return { placement: 'header', locations: { header: saved.header, hero: 'none' }, fallback: 'both', explicit: true }
  return { placement: 'header', locations: { header: defaultLogoChoice(files), hero: 'none' }, fallback: 'none', explicit: true }
}

/** Placement of two-option locations (the header wins if a draft somehow has both). */
export function placementOf(locations: LogoLocationChoices): LogoPlacementChoice {
  return locations.header !== 'none' || locations.hero === 'none' ? 'header' : 'hero'
}

export function placementAreas(placement: LogoPlacementChoice): LogoArea[] {
  return [placement]
}

/** Locations for a placement: the chosen spot shows the logo, the other shows none. Exactly one is ever on. */
export function locationsForPlacement(placement: LogoPlacementChoice, logo: LogoLocationChoice): LogoLocationChoices {
  const shown: LogoLocationChoice = logo === 'none' ? 'primary' : logo
  return placement === 'header' ? { header: shown, hero: 'none' } : { header: 'none', hero: shown }
}

export function sameLocations(a: LogoLocationChoices, b: LogoLocationChoices) {
  return a.header === b.header && a.hero === b.hero
}

/**
 * What Save publishes. Only the location that shows a logo is published: the other location keeps its saved
 * variations and widths in the database (they are not overwritten).
 */
const AREA_KEYS: Record<LogoArea, LogoChoiceKey[]> = { header: ['header1', 'header2'], hero: ['hero1', 'hero2'] }

export function publishedLogoDraft<T extends LogoChoices | LogoWidths>(saved: T, draft: T, locations: LogoLocationChoices): T {
  const next = { ...draft }
  for (const area of LOGO_AREAS) {
    if (locations[area] !== 'none') continue
    for (const key of AREA_KEYS[area]) (next as Record<LogoChoiceKey, unknown>)[key] = saved[key]
  }
  return next
}

/** Logos shown in one location, for the per-location settings. */
export function locationSlots(choice: LogoLocationChoice, files: LogoFiles) {
  return choiceSlots(choice).filter((slot) => files[slot])
}

export type LogoDimension = { slot: 'primary' | 'secondary'; label: string; width: number; height: number }

/**
 * Size each shown logo has on a desktop website, in CSS px: the saved width, or the automatic width. Height follows
 * the logo's own shape (it is never stretched). `viewport` shrinks the width the way the website does on a phone.
 * Null when a logo's pixel size is not known yet.
 */
export function logoDimensions(
  area: LogoArea,
  choice: LogoLocationChoice,
  widths: LogoWidths,
  natural: Record<'primary' | 'secondary', LogoNaturalSize | null>,
  files: LogoFiles,
  viewport?: number,
): LogoDimension[] {
  const slots = locationSlots(choice, files)
  const pair = slots.length > 1
  const rows: LogoDimension[] = []
  for (const slot of slots) {
    const size = natural[slot]
    if (!size || size.width <= 0 || size.height <= 0) continue
    const base = widths[choiceKey(slot, area)] ?? automaticLogoWidth(area, pair, size)
    if (base == null) continue
    const scale = viewport ? logoWidthScale(area, pair, viewport) : 1
    const width = Math.max(1, Math.round(base * scale))
    rows.push({ slot, label: slot === 'primary' ? 'Logo 1' : 'Logo 2', width, height: Math.max(1, Math.round(width * (size.height / size.width))) })
  }
  return rows
}
