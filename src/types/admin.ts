import type { Lead } from './lead.ts'
import type { DoorBuilderAppearance } from '../utils/doorBuilderAppearance.ts'
import type { LogoLocationChoice } from '../utils/logoLocations.ts'

export type AdminDealer = {
  id: string
  company_name: string
  slug: string
  primary_contact_name: string | null
  email: string | null
  phone: string | null
  logo_url: string | null
  logo_source_url?: string | null
  logo_light_url: string | null
  logo_generated_light_url?: string | null
  logo_generated_light_usable?: boolean | null
  logo_black_url?: string | null
  logo_generated_black_url?: string | null
  logo_generated_black_usable?: boolean | null
  logo_header_variant?: 'original' | 'black' | 'white' | null
  logo_pages_variant?: 'original' | 'black' | 'white' | null
  logo_placement?: 'header' | 'hero' | null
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
  /** Optional desktop logo widths in px (proposed columns). Null keeps the automatic size. */
  logo_header_width?: number | null
  logo_hero_width?: number | null
  logo_secondary_header_width?: number | null
  logo_secondary_hero_width?: number | null
  /** Homepage header width. Null keeps logo_header_width. Independent of the inner-page header. */
  logo_home_width?: number | null
  logo_secondary_home_width?: number | null
  /** Inner-page header variant and width. Null keeps the legacy header logo and logo_header_width. */
  logo_inner_variant?: 'original' | 'black' | 'white' | null
  logo_secondary_inner_variant?: 'original' | 'black' | 'white' | null
  logo_inner_width?: number | null
  logo_secondary_inner_width?: number | null
  /** Stored footer logo from an older studio. Left unchanged and not shown in the footer. */
  logo_footer_variant?: 'original' | 'black' | 'white' | null
  logo_secondary_footer_variant?: 'original' | 'black' | 'white' | null
  logo_footer_width?: number | null
  logo_secondary_footer_width?: number | null
  /** False when the placement columns are not in the database yet. Not a column. */
  logo_placement_extensions_supported?: boolean
  /** Proposed columns: which logo shows in the Header and in the Hero. Both null keeps the legacy spot/display. */
  logo_header_choice?: LogoLocationChoice | null
  logo_hero_choice?: LogoLocationChoice | null
  /** False when the width and choice columns are not in the database yet. Not a column. */
  logo_widths_supported?: boolean
  door_builder_appearance?: DoorBuilderAppearance | null
  website: string | null
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
  primary_color: string | null
  secondary_color: string | null
  heading_font_family?: string | null
  heading_font_weight?: number | null
  heading_font_size?: number | null
  body_font_family?: string | null
  body_font_weight?: number | null
  body_font_size?: number | null
  custom_heading_font_url?: string | null
  custom_heading_font_name?: string | null
  custom_heading_font_weight?: number | null
  custom_body_font_url?: string | null
  custom_body_font_name?: string | null
  custom_body_font_weight?: number | null
  is_active: boolean
  created_at: string
  requested_slug: string | null
  slug_request_status: 'pending' | 'rejected' | null
  slug_requested_at: string | null
}

export type AdminLead = Lead

export type AdminDataState = {
  dealers: AdminDealer[]
  leads: AdminLead[]
  isLoading: boolean
  error: string
  // True only if loading leads stopped before the last page (a safety stop).
  leadsIncomplete: boolean
  refresh: () => void
  replaceDealer: (dealer: AdminDealer) => void
}

export type DealerFormValues = {
  companyName: string
  slug: string
  primaryContactName: string
  email: string
  phone: string
  website: string
  address: string
  city: string
  state: string
  zip: string
  primaryColor: string
  secondaryColor: string
}
