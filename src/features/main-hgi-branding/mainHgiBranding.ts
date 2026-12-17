import type { AdminDealer } from '../../types/admin.ts'
import { appearanceFromStorage, resolveAppearanceValue, type DoorBuilderAppearance } from '../../utils/doorBuilderAppearance.ts'

/**
 * Main HGI Branding Studio: the root Door Builder (www.hgidoorbuilder.com) branding.
 *
 * The saved values live on the existing home_guard_settings singleton row, in columns with the same names and rules as
 * the dealer branding columns. The dealer Branding Studio is reused by giving it this row shaped as an AdminDealer
 * whose id is MAIN_HGI_ID: logo files are stored under dealer-logos/main-hgi/, which no dealer (UUID folders) can use.
 * Writes go only through update_main_hgi_branding (Super Admin only, checked in the database). No dealer row is read
 * or written here.
 */
export const MAIN_HGI_ID = 'main-hgi'
export const MAIN_HGI_COMPANY = 'Home Guard Industries'

/** Branding columns the Studio may write. Matches v_allowed in update_main_hgi_branding. */
export const MAIN_HGI_BRANDING_KEYS = [
  'logo_url', 'logo_source_url', 'logo_light_url', 'logo_black_url',
  'logo_generated_light_url', 'logo_generated_light_usable', 'logo_generated_black_url', 'logo_generated_black_usable',
  'logo_header_variant', 'logo_pages_variant', 'logo_placement', 'logo_display',
  'logo_header_width', 'logo_hero_width', 'logo_header_choice', 'logo_hero_choice',
  'logo_home_width', 'logo_inner_variant', 'logo_inner_width', 'logo_footer_variant', 'logo_footer_width',
  'primary_color', 'secondary_color', 'door_builder_appearance',
] as const
export type MainHgiBrandingKey = typeof MAIN_HGI_BRANDING_KEYS[number]

/** The built-in HGI logos the root Door Builder shows when no logo was uploaded (copies of its /assets/branding files). */
export const MAIN_HGI_DEFAULT_LOGOS = {
  original: '/appearance-preview/hgi-logo-black.webp',
  black: '/appearance-preview/hgi-logo-black.webp',
  white: '/appearance-preview/hgi-logo-white.png',
} as const

/**
 * Today's built-in root look, used for any color not saved yet (same values in the Door Builder's server/mainHgiBranding.ts):
 * white header, near-black buttons and footer. The Accent Color follows the Button color unless it is customized.
 */
export const MAIN_HGI_DEFAULT_COLORS = { button: '#05040b', footer: '#05040b', header: '#ffffff' } as const

export type MainHgiSettingsRow = Record<string, unknown> & { id: string; updated_at?: string; created_at?: string }

/** True once the branding columns exist (the database update was applied). */
export function mainHgiBrandingReady(row: Record<string, unknown> | null | undefined) {
  return Boolean(row && 'door_builder_appearance' in row && 'logo_header_choice' in row)
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
const variant = (value: unknown) => (value === 'original' || value === 'black' || value === 'white' ? value : null)
const width = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) ? value : null)
const flag = (value: unknown) => (value === true || value === false ? value : null)
const choice = (value: unknown) => (value === 'primary' || value === 'none' ? value : null)

/**
 * Main HGI colors as the shared dealer code expects them. Header and Footer are always explicit (saved, or today's
 * built-in white header / near-black footer), and the "secondary" color is the Header color: the shared code picks the
 * automatic logo color (black on a light header, white on a dark one) from it. Same rule as the Door Builder's
 * server/mainHgiBranding.ts, so the Studio preview and the live root always choose the same logo file.
 */
export function mainHgiColors(appearanceInput: DoorBuilderAppearance | null | undefined, primary: string | null, secondary: string | null) {
  const appearance = appearanceInput ?? {}
  const brand = { primary: primary ?? MAIN_HGI_DEFAULT_COLORS.button, secondary: secondary ?? MAIN_HGI_DEFAULT_COLORS.header }
  const header = resolveAppearanceValue(appearance.headerBackground, brand) ?? MAIN_HGI_DEFAULT_COLORS.header
  const footer = resolveAppearanceValue(appearance.footerBackground, brand) ?? MAIN_HGI_DEFAULT_COLORS.footer
  return {
    primary_color: brand.primary,
    secondary_color: header,
    door_builder_appearance: { ...appearance, headerBackground: header, footerBackground: footer } as DoorBuilderAppearance,
  }
}

/** The home_guard_settings row as the dealer Branding Studio expects a dealer. Main site: one logo, no Logo 2, no links. */
export function mainHgiDealer(row: MainHgiSettingsRow): AdminDealer {
  return {
    id: MAIN_HGI_ID,
    company_name: MAIN_HGI_COMPANY,
    slug: '',
    primary_contact_name: null,
    email: null,
    phone: null,
    website: null,
    address: null,
    city: null,
    state: null,
    zip: null,
    is_active: true,
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
    requested_slug: null,
    slug_request_status: null,
    slug_requested_at: null,
    logo_url: text(row.logo_url),
    logo_source_url: text(row.logo_source_url),
    logo_light_url: text(row.logo_light_url),
    logo_black_url: text(row.logo_black_url),
    logo_generated_light_url: text(row.logo_generated_light_url),
    logo_generated_light_usable: flag(row.logo_generated_light_usable),
    logo_generated_black_url: text(row.logo_generated_black_url),
    logo_generated_black_usable: flag(row.logo_generated_black_usable),
    logo_header_variant: variant(row.logo_header_variant),
    logo_pages_variant: variant(row.logo_pages_variant),
    // Today's root shows the HGI logo in the header, so an unsaved placement reads as Header.
    logo_placement: row.logo_placement === 'hero' ? 'hero' : 'header',
    logo_display: 'single',
    logo_secondary_url: null,
    logo_website_url: null,
    logo_secondary_website_url: null,
    logo_header_width: width(row.logo_header_width),
    logo_hero_width: width(row.logo_hero_width),
    logo_secondary_header_width: null,
    logo_secondary_hero_width: null,
    logo_home_width: width(row.logo_home_width),
    logo_inner_variant: variant(row.logo_inner_variant),
    logo_inner_width: width(row.logo_inner_width),
    logo_footer_variant: variant(row.logo_footer_variant),
    logo_footer_width: width(row.logo_footer_width),
    logo_placement_extensions_supported: 'logo_home_width' in row,
    logo_header_choice: choice(row.logo_header_choice),
    logo_hero_choice: choice(row.logo_hero_choice),
    logo_widths_supported: mainHgiBrandingReady(row),
    ...mainHgiColors(appearanceFromStorage(row.door_builder_appearance), text(row.primary_color), text(row.secondary_color)),
  }
}

/**
 * For the preview only: the draft colors applied the same way as on the live root (header color drives the automatic
 * logo color), and with no uploaded logo the built-in HGI logos, as the root site shows them.
 */
export function mainHgiPreviewDealer(input: AdminDealer, draftAppearance?: DoorBuilderAppearance | null): AdminDealer {
  const dealer = draftAppearance === undefined ? input : { ...input, secondary_color: mainHgiColors(draftAppearance, input.primary_color, input.secondary_color).secondary_color }
  if (dealer.logo_url) return dealer
  return {
    ...dealer,
    logo_url: MAIN_HGI_DEFAULT_LOGOS.original,
    logo_light_url: MAIN_HGI_DEFAULT_LOGOS.white,
    logo_black_url: MAIN_HGI_DEFAULT_LOGOS.black,
    logo_generated_light_usable: true,
  }
}

/**
 * Keeps only the keys update_main_hgi_branding accepts. The shared save code also sends the (empty) Logo 2 columns
 * alongside Logo 1 sizes and colors; those are dropped while empty. Any other key, or a Logo 2 value, is a
 * programming error and nothing is sent.
 */
export function mainHgiChanges(fields: Record<string, unknown>): Partial<Record<MainHgiBrandingKey, unknown>> {
  const changes: Partial<Record<MainHgiBrandingKey, unknown>> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (key.startsWith('logo_secondary_') && (value == null || value === '')) continue
    if (!(MAIN_HGI_BRANDING_KEYS as readonly string[]).includes(key)) throw new Error(`The main Door Builder does not use ${key}.`)
    changes[key as MainHgiBrandingKey] = value === undefined ? null : value
  }
  return changes
}
