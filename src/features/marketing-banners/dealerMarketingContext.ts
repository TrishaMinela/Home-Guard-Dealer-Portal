import { supabase } from '../../lib/supabase'
import type { DealerAccount } from '../../types/account'

/**
 * One dealership's logos and Branding Studio colors for banners, read on the server for Super Admins
 * (api/dealer-marketing-context checks the role). Nothing is written.
 */
export async function loadDealerMarketingContext(dealerId: string): Promise<DealerAccount> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your session has expired. Please sign in again.')
  const response = await fetch(`/api/dealer-marketing-context?dealerId=${encodeURIComponent(dealerId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const contentType = response.headers.get('content-type') ?? ''
  const result = contentType.includes('application/json') ? await response.json() as { dealer?: DealerAccount; error?: string } : {}
  if (!response.ok || !result.dealer) throw new Error(result.error ?? 'Dealer marketing information could not be loaded.')
  return result.dealer
}
