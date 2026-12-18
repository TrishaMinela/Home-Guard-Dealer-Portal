import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { LOGO_PLACEMENT_EXTENSION_COLUMNS, LOGO_WIDTH_COLUMNS, savedLogoWidthFields, savedPlacementExtensionFields, type LogoWidthRow } from '../utils/dealerSavedLogos'
import { appearanceFromStorage } from '../utils/doorBuilderAppearance'
import type { AdminDataState, AdminDealer, AdminLead } from '../types/admin'
import { leadCursorOf, leadsAfterCursorFilter, loadAllPages, ROW_PAGE_SIZE, type LeadCursor } from '../utils/rowPages'

export function useAdminData(): AdminDataState {
  const [dealers, setDealers] = useState<AdminDealer[]>([])
  const [leads, setLeads] = useState<AdminLead[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [leadsIncomplete, setLeadsIncomplete] = useState(false)
  const [refreshVersion, setRefreshVersion] = useState(0)

  const refresh = useCallback(() => {
    setIsLoading(true)
    setRefreshVersion((version) => version + 1)
  }, [])

  const replaceDealer = useCallback((updatedDealer: AdminDealer) => {
    setDealers((current) =>
      current
        .map((dealer) =>
          dealer.id === updatedDealer.id ? { ...dealer, ...updatedDealer } : dealer,
        )
        .sort((a, b) => a.company_name.localeCompare(b.company_name)),
    )
  }, [])

  useEffect(() => {
    let isCurrent = true

    async function loadAdminData() {
      const [dealerResult, leadResult] = await Promise.all([
        supabase
          .from('dealers')
          .select('id, company_name, slug, logo_url, logo_light_url, logo_generated_light_url, logo_placement, primary_contact_name, email, phone, website, address, city, state, zip, primary_color, secondary_color, is_active, created_at, requested_slug, slug_request_status, slug_requested_at, heading_font_family, heading_font_weight, heading_font_size, body_font_family, body_font_weight, body_font_size, custom_heading_font_url, custom_heading_font_name, custom_heading_font_weight, custom_body_font_url, custom_body_font_name, custom_body_font_weight')
          .order('company_name', { ascending: true }),
        // Every page of leads, newest first, so nothing is cut at the per-request row limit.
        loadAllPages<AdminLead, LeadCursor>((cursor) => {
          const query = supabase
            .from('leads')
            .select('id, submission_id, dealer_id, first_name, last_name, email, phone, address, city, state, zip, preferred_contact_method, project_timeline, comments, status, source, visualizer_url, utm_source, utm_medium, utm_campaign, utm_content, door_configuration, created_at, updated_at')
          return (cursor ? query.or(leadsAfterCursorFilter(cursor)) : query)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(ROW_PAGE_SIZE)
        }, leadCursorOf, (lead) => lead.id),
      ])

      if (!isCurrent) return

      if (dealerResult.error || leadResult.error) {
        if (dealerResult.error) {
          console.error('Failed to load dealers for Home Guard Admin.', dealerResult.error)
        }
        if (leadResult.error) {
          console.error('Failed to load leads for Home Guard Admin.', leadResult.error)
        }
        setError('We could not load all Home Guard Admin data. Please try again later.')
      } else {
        setError('')
      }

      const loadedDealers = dealerResult.data ?? []
      const usableFlags = dealerResult.error
        ? null
        : await supabase.from('dealers').select('id, logo_generated_light_usable')
      const usableById = !usableFlags || usableFlags.error
        ? null
        : new Map(usableFlags.data?.map((row) => [row.id, row.logo_generated_light_usable]) ?? [])
      const secondaryFlags = dealerResult.error
        ? null
        : await supabase.from('dealers').select('id, logo_display, logo_secondary_url, logo_secondary_source_url, logo_secondary_light_url, logo_secondary_generated_light_url, logo_secondary_generated_light_usable, logo_secondary_black_url, logo_secondary_generated_black_url, logo_secondary_generated_black_usable, logo_secondary_header_variant, logo_secondary_pages_variant')
      const secondaryById = !secondaryFlags || secondaryFlags.error
        ? null
        : new Map(secondaryFlags.data?.map((row) => [row.id, row]) ?? [])
      const logoWebsites = dealerResult.error
        ? null
        : await supabase.from('dealers').select('id, logo_website_url, logo_secondary_website_url')
      const websiteById = !logoWebsites || logoWebsites.error
        ? null
        : new Map(logoWebsites.data?.map((row) => [row.id, row]) ?? [])
      const logoWidths = dealerResult.error
        ? null
        : await supabase.from('dealers').select(`id, ${LOGO_WIDTH_COLUMNS}`)
      const widthsById = !logoWidths || logoWidths.error
        ? null
        : new Map((logoWidths.data as Array<LogoWidthRow & { id: string }> | null)?.map((row) => [row.id, row]) ?? [])
      const placementExtensions = dealerResult.error
        ? null
        : await supabase.from('dealers').select(`id, ${LOGO_PLACEMENT_EXTENSION_COLUMNS}`)
      const placementById = !placementExtensions || placementExtensions.error
        ? null
        : new Map((placementExtensions.data as Array<Record<string, unknown> & { id: string }> | null)?.map((row) => [row.id, row]) ?? [])
      // Saved Branding Studio colors (header, footer, accent, text). Without them the Super Admin Studio previewed the
      // built-in colors instead of the dealer's saved ones, its Saved view did not match the live Door Builder, and a color
      // change saved from it started from an empty appearance instead of the saved one.
      const appearances = dealerResult.error
        ? null
        : await supabase.from('dealers').select('id, door_builder_appearance')
      const appearanceById = !appearances || appearances.error
        ? null
        : new Map(appearances.data?.map((row) => [row.id, appearanceFromStorage(row.door_builder_appearance)]) ?? [])
      if (!isCurrent) return
      setDealers(loadedDealers.map((dealer) => ({
        ...dealer,
        ...(usableById ? { logo_generated_light_usable: usableById.get(dealer.id) ?? null } : {}),
        ...(secondaryById?.get(dealer.id) ?? {}),
        ...(websiteById?.get(dealer.id) ?? {}),
        ...savedLogoWidthFields(widthsById ? { data: widthsById.get(dealer.id) ?? null, error: null } : null),
        ...savedPlacementExtensionFields(placementById ? { data: placementById.get(dealer.id) ?? null, error: placementById.has(dealer.id) ? null : { message: 'missing' } } : { data: null, error: { message: 'unavailable' } }),
        ...(appearanceById ? { door_builder_appearance: appearanceById.get(dealer.id) ?? null } : {}),
      })))
      setLeads(leadResult.error ? [] : leadResult.rows)
      setLeadsIncomplete(!leadResult.error && !leadResult.complete)
      setIsLoading(false)
    }

    void loadAdminData()

    return () => {
      isCurrent = false
    }
  }, [refreshVersion])

  return { dealers, leads, isLoading, error, leadsIncomplete, refresh, replaceDealer }
}
