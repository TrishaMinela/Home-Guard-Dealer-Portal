import { useCallback, useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { AccountAccess, DealerAccount } from '../types/account'
import { appearanceFromStorage } from '../utils/doorBuilderAppearance'
import { LOGO_PLACEMENT_EXTENSION_COLUMNS, LOGO_WIDTH_COLUMNS, dealerWithSavedLogos, savedLogoWidthFields, savedPlacementExtensionFields } from '../utils/dealerSavedLogos'
import { isDealerAdminRole } from '../utils/dealerRole'
import { DEALER_UNAVAILABLE_MESSAGE } from '../utils/dealerUnavailable'

export function useAccountAccess(user: User | null) {
  const [access, setAccess] = useState<AccountAccess | null>(null)

  useEffect(() => {
    if (!user) return

    let isCurrent = true

    async function resolveAccess(authenticatedUser: User) {
      const { data: adminRecord, error: adminError } = await supabase
        .from('home_guard_admins')
        .select('id')
        .eq('user_id', authenticatedUser.id)
        .maybeSingle()

      if (!isCurrent) return

      if (adminError) {
        console.error('Unable to verify Home Guard admin access.', adminError)
        setAccess({
          userId: authenticatedUser.id,
          type: 'none',
          dealer: null,
          message: 'Unable to verify your account access.',
        })
        return
      }

      if (adminRecord) {
        const [billingAdminResult, accessManagerResult] = await Promise.all([
          supabase.from('billing_internal_admins').select('id').eq('user_id', authenticatedUser.id).maybeSingle(),
          supabase.rpc('is_billing_access_manager'),
        ])

        if (billingAdminResult.error) {
          console.warn('Internal billing authorization is not configured yet.')
        }
        if (accessManagerResult.error) console.warn('Billing access-management authorization is not configured yet.')
        setAccess({
          userId: authenticatedUser.id,
          type: 'admin',
          dealer: null,
          message: '',
          isInternalBillingAdmin: Boolean(billingAdminResult.data),
          isBillingAccessManager: accessManagerResult.data === true,
        })
        return
      }

      const { data: billingAccounts, error: billingMembershipError } = await supabase
        .rpc('list_billing_client_accounts')

      if (!isCurrent) return
      if (billingMembershipError) {
        console.warn('Billing-client authorization is not configured yet.')
      } else if (billingAccounts?.length) {
        setAccess({ userId: authenticatedUser.id, type: 'billing_client', dealer: null, message: '', billingAccounts })
        return
      }

      const { data: memberships, error: membershipError } = await supabase
        .from('dealer_users')
        .select('dealer_id, role')
        .eq('user_id', authenticatedUser.id)

      if (!isCurrent) return

      if (membershipError) {
        console.error('Unable to load dealer membership.', membershipError)
        setAccess({
          userId: authenticatedUser.id,
          type: 'none',
          dealer: null,
          message: 'Unable to load your dealer membership.',
        })
        return
      }

      if (!memberships?.length) {
        setAccess({
          userId: authenticatedUser.id,
          type: 'none',
          dealer: null,
          message: 'Your account is signed in, but it does not currently have authorized Portal access. Contact your Portal administrator.',
        })
        return
      }

      if (memberships.length > 1) {
        console.warn('Multiple dealer memberships require an explicit dealer selection before Portal access can continue.')
        setAccess({
          userId: authenticatedUser.id,
          type: 'none',
          dealer: null,
          message: 'Your account is connected to more than one dealer. Contact your Portal administrator to select an active dealer.',
        })
        return
      }

      const membership = memberships[0]

      const { data: dealerRecord, error: dealerError } = await supabase
        .from('dealers')
        .select('id, company_name, slug, logo_url, logo_light_url, logo_generated_light_url, logo_placement, primary_contact_name, email, phone, website, address, city, state, zip, primary_color, secondary_color, is_active, created_at, requested_slug, slug_request_status, slug_requested_at, heading_font_family, heading_font_weight, heading_font_size, body_font_family, body_font_weight, body_font_size, custom_heading_font_url, custom_heading_font_name, custom_heading_font_weight, custom_body_font_url, custom_body_font_name, custom_body_font_weight')
        .eq('id', membership.dealer_id)
        .single()

      if (!isCurrent) return

      if (dealerError || !dealerRecord) {
        const status = await supabase.rpc('my_dealer_portal_status')
        const statusRow = Array.isArray(status.data)
          ? status.data.find((row: { dealer_id?: string; is_active?: boolean }) => row.dealer_id === membership.dealer_id)
          : null
        if (!isCurrent) return
        if (statusRow && statusRow.is_active === false) {
          setAccess({
            userId: authenticatedUser.id,
            type: 'dealer_unavailable',
            dealer: null,
            message: DEALER_UNAVAILABLE_MESSAGE,
          })
          return
        }
        console.error('Unable to load dealer information.', dealerError)
        setAccess({
          userId: authenticatedUser.id,
          type: 'none',
          dealer: null,
          message: 'Unable to load your dealer information.',
        })
        return
      }

      if (dealerRecord.is_active === false) {
        setAccess({
          userId: authenticatedUser.id,
          type: 'dealer_unavailable',
          dealer: null,
          message: DEALER_UNAVAILABLE_MESSAGE,
        })
        return
      }

      const [lightLogos, blackLogos, secondaryLogos, logoWebsites, savedAppearance, logoWidths, placementExtensions] = await Promise.all([
        supabase.from('dealers').select('logo_generated_light_usable').eq('id', dealerRecord.id).maybeSingle(),
        supabase.from('dealers').select('logo_black_url, logo_generated_black_url, logo_generated_black_usable, logo_header_variant, logo_pages_variant').eq('id', dealerRecord.id).maybeSingle(),
        supabase.from('dealers').select('logo_display, logo_secondary_url, logo_secondary_source_url, logo_secondary_light_url, logo_secondary_generated_light_url, logo_secondary_generated_light_usable, logo_secondary_black_url, logo_secondary_generated_black_url, logo_secondary_generated_black_usable, logo_secondary_header_variant, logo_secondary_pages_variant').eq('id', dealerRecord.id).maybeSingle(),
        supabase.from('dealers').select('logo_website_url, logo_secondary_website_url').eq('id', dealerRecord.id).maybeSingle(),
        supabase.from('dealers').select('door_builder_appearance').eq('id', dealerRecord.id).maybeSingle(),
        supabase.from('dealers').select(LOGO_WIDTH_COLUMNS).eq('id', dealerRecord.id).maybeSingle(),
        supabase.from('dealers').select(LOGO_PLACEMENT_EXTENSION_COLUMNS).eq('id', dealerRecord.id).maybeSingle(),
      ])
      if (!isCurrent) return
      const dealer = { ...dealerWithSavedLogos(dealerRecord, lightLogos, blackLogos, secondaryLogos, logoWebsites), ...savedLogoWidthFields(logoWidths), ...savedPlacementExtensionFields(placementExtensions) } as DealerAccount
      if (!savedAppearance.error) dealer.door_builder_appearance = appearanceFromStorage(savedAppearance.data?.door_builder_appearance)
      setAccess({
        userId: authenticatedUser.id,
        type: 'dealer',
        dealer,
        dealerRole: isDealerAdminRole(membership.role) ? 'dealer_admin' : 'member',
        message: '',
      })
    }

    void resolveAccess(user)

    return () => {
      isCurrent = false
    }
  }, [user])

  const updateDealer = useCallback((dealer: AccountAccess['dealer']) => {
    if (!dealer) return
    setAccess((current) =>
      current?.type === 'dealer' && current.dealer
        ? { ...current, dealer: { ...current.dealer, ...dealer } }
        : current,
    )
  }, [])

  return {
    access,
    isLoading: Boolean(user && access?.userId !== user.id),
    updateDealer,
  }
}
