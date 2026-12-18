import { savedPlacementVariants, savedPlacementWidths } from '../features/branding-studio/logoPlacements.ts'
import { normalizeLogoWidth } from './logoWidth.ts'
import { normalizeLogoLocationChoice, type LogoLocationChoice } from './logoLocations.ts'

type QueryResult<T> = { data: T | null; error: unknown }

type SavedLogoFields = {
  logo_generated_light_usable?: boolean | null
  logo_black_url?: string | null
  logo_generated_black_url?: string | null
  logo_generated_black_usable?: boolean | null
  logo_header_variant?: 'original' | 'black' | 'white' | null
  logo_pages_variant?: 'original' | 'black' | 'white' | null
  logo_display?: 'single' | 'dual' | null
  logo_secondary_url?: string | null
  logo_secondary_source_url?: string | null
  logo_secondary_light_url?: string | null
  logo_secondary_generated_light_url?: string | null
  logo_secondary_generated_light_usable?: boolean | null
  logo_secondary_black_url?: string | null
  logo_secondary_generated_black_url?: string | null
  logo_secondary_generated_black_usable?: boolean | null
  logo_secondary_header_variant?: 'original' | 'black' | 'white' | null
  logo_secondary_pages_variant?: 'original' | 'black' | 'white' | null
  logo_website_url?: string | null
  logo_secondary_website_url?: string | null
}

type SecondaryLogoRow = {
  logo_display?: 'single' | 'dual' | null
  logo_secondary_url?: string | null
  logo_secondary_source_url?: string | null
  logo_secondary_light_url?: string | null
  logo_secondary_generated_light_url?: string | null
  logo_secondary_generated_light_usable?: boolean | null
  logo_secondary_black_url?: string | null
  logo_secondary_generated_black_url?: string | null
  logo_secondary_generated_black_usable?: boolean | null
  logo_secondary_header_variant?: string | null
  logo_secondary_pages_variant?: string | null
}

type LogoWebsiteRow = {
  logo_website_url?: string | null
  logo_secondary_website_url?: string | null
}

function storedVariant(value: string | null | undefined) {
  return value === 'original' || value === 'white' || value === 'black' ? value : null
}

export function dealerWithSavedLogos<T extends object>(
  dealer: T,
  light: QueryResult<{ logo_generated_light_usable?: boolean | null }>,
  black: QueryResult<{
    logo_black_url?: string | null
    logo_generated_black_url?: string | null
    logo_generated_black_usable?: boolean | null
    logo_header_variant?: string | null
    logo_pages_variant?: string | null
  }>,
  secondary?: QueryResult<SecondaryLogoRow>,
  websites?: QueryResult<LogoWebsiteRow>,
): T & SavedLogoFields {
  return {
    ...dealer,
    ...(light.error ? {} : { logo_generated_light_usable: light.data?.logo_generated_light_usable ?? null }),
    ...(black.error ? {} : {
      logo_black_url: black.data?.logo_black_url ?? null,
      logo_generated_black_url: black.data?.logo_generated_black_url ?? null,
      logo_generated_black_usable: black.data?.logo_generated_black_usable ?? null,
      // Logo 1's saved Hero (logo_header_variant) and Header (logo_pages_variant) colors, so the Studio shows and
      // keeps them; without them a Dealer Admin's Studio treated both as unset.
      ...('logo_header_variant' in (black.data ?? {}) ? { logo_header_variant: storedVariant(black.data?.logo_header_variant) } : {}),
      ...('logo_pages_variant' in (black.data ?? {}) ? { logo_pages_variant: storedVariant(black.data?.logo_pages_variant) } : {}),
    }),
    ...(secondary && !secondary.error ? {
      logo_display: secondary.data?.logo_display === 'dual' ? 'dual' : 'single',
      logo_secondary_url: secondary.data?.logo_secondary_url ?? null,
      logo_secondary_source_url: secondary.data?.logo_secondary_source_url ?? null,
      logo_secondary_light_url: secondary.data?.logo_secondary_light_url ?? null,
      logo_secondary_generated_light_url: secondary.data?.logo_secondary_generated_light_url ?? null,
      logo_secondary_generated_light_usable: secondary.data?.logo_secondary_generated_light_usable ?? null,
      logo_secondary_black_url: secondary.data?.logo_secondary_black_url ?? null,
      logo_secondary_generated_black_url: secondary.data?.logo_secondary_generated_black_url ?? null,
      logo_secondary_generated_black_usable: secondary.data?.logo_secondary_generated_black_usable ?? null,
      logo_secondary_header_variant: storedVariant(secondary.data?.logo_secondary_header_variant),
      logo_secondary_pages_variant: storedVariant(secondary.data?.logo_secondary_pages_variant),
    } : {}),
    ...(websites && !websites.error ? {
      logo_website_url: websites.data?.logo_website_url ?? null,
      logo_secondary_website_url: websites.data?.logo_secondary_website_url ?? null,
    } : {}),
  } as T & SavedLogoFields
}

/** Proposed columns, read in one query: the four widths and the Header/Hero logo choices. */
export const LOGO_WIDTH_COLUMNS = 'logo_header_width, logo_hero_width, logo_secondary_header_width, logo_secondary_hero_width, logo_header_choice, logo_hero_choice'

export type LogoWidthRow = {
  logo_header_width?: unknown
  logo_hero_width?: unknown
  logo_secondary_header_width?: unknown
  logo_secondary_hero_width?: unknown
  logo_header_choice?: unknown
  logo_hero_choice?: unknown
}

export type SavedLogoWidthFields = {
  logo_header_width: number | null
  logo_hero_width: number | null
  logo_secondary_header_width: number | null
  logo_secondary_hero_width: number | null
  logo_header_choice: LogoLocationChoice | null
  logo_hero_choice: LogoLocationChoice | null
  logo_widths_supported: boolean
}

/**
 * Saved logo widths from their own query. If the columns are not in the database yet the query fails:
 * every width stays automatic (null), the logo choices stay legacy (null) and the Studio keeps those controls switched off.
 */
export function savedLogoWidthFields(result: QueryResult<LogoWidthRow> | null | undefined): SavedLogoWidthFields {
  if (!result || result.error) {
    return { logo_header_width: null, logo_hero_width: null, logo_secondary_header_width: null, logo_secondary_hero_width: null, logo_header_choice: null, logo_hero_choice: null, logo_widths_supported: false }
  }
  return {
    logo_header_width: normalizeLogoWidth(result.data?.logo_header_width),
    logo_hero_width: normalizeLogoWidth(result.data?.logo_hero_width),
    logo_secondary_header_width: normalizeLogoWidth(result.data?.logo_secondary_header_width),
    logo_secondary_hero_width: normalizeLogoWidth(result.data?.logo_secondary_hero_width),
    logo_header_choice: normalizeLogoLocationChoice(result.data?.logo_header_choice),
    logo_hero_choice: normalizeLogoLocationChoice(result.data?.logo_hero_choice),
    logo_widths_supported: true,
  }
}

/** Proposed placement columns, read in their own query so a missing column does not turn off the existing widths. */
export const LOGO_PLACEMENT_EXTENSION_COLUMNS = 'logo_home_width, logo_secondary_home_width, logo_inner_variant, logo_secondary_inner_variant, logo_inner_width, logo_secondary_inner_width, logo_footer_variant, logo_secondary_footer_variant, logo_footer_width, logo_secondary_footer_width'

export function savedPlacementExtensionFields(result: QueryResult<Record<string, unknown>> | null | undefined) {
  if (!result || result.error || !result.data) {
    return {
      logo_home_width: null,
      logo_secondary_home_width: null,
      logo_inner_variant: null,
      logo_secondary_inner_variant: null,
      logo_inner_width: null,
      logo_secondary_inner_width: null,
      logo_footer_variant: null,
      logo_secondary_footer_variant: null,
      logo_footer_width: null,
      logo_secondary_footer_width: null,
      logo_placement_extensions_supported: false,
    }
  }
  const variants = savedPlacementVariants(result.data)
  const widths = savedPlacementWidths(result.data)
  return {
    logo_home_width: widths.home1,
    logo_secondary_home_width: widths.home2,
    logo_inner_variant: variants.inner1,
    logo_secondary_inner_variant: variants.inner2,
    logo_inner_width: widths.inner1,
    logo_secondary_inner_width: widths.inner2,
    logo_footer_variant: variants.footer1,
    logo_secondary_footer_variant: variants.footer2,
    logo_footer_width: widths.footer1,
    logo_secondary_footer_width: widths.footer2,
    logo_placement_extensions_supported: true,
  }
}
