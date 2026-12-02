import { choiceSlots, type LogoLocationChoice, type LogoLocationChoices } from '../../utils/logoLocations.ts'
import type { LogoArea, LogoChoiceKey, LogoChoices, LogoWidths } from './logoChoices.ts'

/**
 * "Where should your logo appear?": the first decision on the Logos tab. It is a view over the two saved location
 * choices (logo_header_choice / logo_hero_choice), so no new column is needed:
 * - header: Header shows a logo, Hero shows none
 * - hero:   Hero shows a logo, Header shows none (other pages have no hero, so they show no logo)
 * - both:   Header and Hero each show a logo
 * - none:   neither shows a logo; uploaded files, colors and widths stay saved
 */
export type LogoPlacementChoice = 'header' | 'hero' | 'both' | 'none'

export const LOGO_PLACEMENT_CHOICES: readonly LogoPlacementChoice[] = ['header', 'hero', 'both', 'none']

export const LOGO_PLACEMENT_LABEL: Record<LogoPlacementChoice, string> = { header: 'Header', hero: 'Hero', both: 'Both', none: 'No Logo' }

export const LOGO_PLACEMENT_DESCRIPTION: Record<LogoPlacementChoice, string> = {
  header: 'In the navigation bar at the top of the website.',
  hero: 'Above the main headline on the homepage.',
  both: 'In the header and homepage hero.',
  none: 'Hide the logo from both locations.',
}

export const LOGO_AREAS: readonly LogoArea[] = ['header', 'hero']

export function placementOf(locations: LogoLocationChoices): LogoPlacementChoice {
  const header = locations.header !== 'none'
  const hero = locations.hero !== 'none'
  if (header && hero) return 'both'
  if (header) return 'header'
  if (hero) return 'hero'
  return 'none'
}

export function placementAreas(placement: LogoPlacementChoice): LogoArea[] {
  if (placement === 'both') return ['header', 'hero']
  if (placement === 'header' || placement === 'hero') return [placement]
  return []
}

export type LogoFiles = { primary: boolean; secondary: boolean }

/** Which logo a location may show with the files that exist now. None is always possible. */
export function logoChoiceAvailable(choice: LogoLocationChoice, files: LogoFiles) {
  if (choice === 'none') return true
  if (choice === 'both') return files.primary && files.secondary
  return files[choice]
}

/** The logo a location shows when it is switched on and nothing earlier is remembered: Logo 1, else Logo 2. */
export function defaultLogoChoice(files: LogoFiles): LogoLocationChoice {
  return files.primary || !files.secondary ? 'primary' : 'secondary'
}

/** Logo (1, 2 or both) each location showed before it was switched off. Only kept in the draft, never saved. */
export type RememberedLocations = Partial<Record<LogoArea, LogoLocationChoice>>

/** Adds each location's current logo, when it shows one, to what is remembered. */
export function rememberLocations(remembered: RememberedLocations, current: LogoLocationChoices): RememberedLocations {
  const next = { ...remembered }
  for (const area of LOGO_AREAS) if (current[area] !== 'none') next[area] = current[area]
  return next
}

/**
 * Location choices for a placement. A location that stays on keeps its logo. A location switched back on gets the
 * logo it showed before (if that file still exists), otherwise Logo 1. A location switched off shows none.
 * Variations and widths are separate columns per logo per location, so a placement change never touches them.
 */
export function locationsForPlacement(placement: LogoPlacementChoice, current: LogoLocationChoices, remembered: RememberedLocations, files: LogoFiles): LogoLocationChoices {
  const on = placementAreas(placement)
  const pick = (area: LogoArea): LogoLocationChoice => {
    if (!on.includes(area)) return 'none'
    if (current[area] !== 'none') return current[area]
    const earlier = remembered[area]
    if (earlier && earlier !== 'none' && logoChoiceAvailable(earlier, files)) return earlier
    return defaultLogoChoice(files)
  }
  return { header: pick('header'), hero: pick('hero') }
}

const AREA_KEYS: Record<LogoArea, LogoChoiceKey[]> = { header: ['header1', 'header2'], hero: ['hero1', 'hero2'] }

/**
 * What Save publishes. Only locations that show a logo are published: a location switched off keeps its saved
 * variations and widths in the database (they are not overwritten), while the draft keeps any edits so switching
 * back before saving restores them.
 */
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
