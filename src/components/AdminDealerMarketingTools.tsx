import { useEffect, useState } from 'react'
import { MarketingToolsPage } from '../pages/MarketingToolsPage'
import { supabase } from '../lib/supabase'
import type { DealerAccount } from '../types/account'
import { DealerSectionHeader } from './DealerSectionHeader'
import { DealerVisualizerLink } from './DealerVisualizerLink'
import type { DealerVisualizerSource } from '../utils/dealerDirectory'
import { explainPreviewConfiguration, previewConfigurationNotice } from '../utils/previewConfiguration'

async function loadDealerMarketingContext(dealerId: string): Promise<DealerAccount> {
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

/**
 * Dealers > (dealer) > Marketing. One page, top to bottom: Door Builder Link, Banner Library, Embed Code.
 * The Door Builder Link is the same shared link component (and the same slug and URL logic) as the card above the dealer
 * tabs, which Dealer Details hides on this tab so the address appears only once.
 */
export function AdminDealerMarketingTools({ dealerId, linkDealer, previewDealer }: {
  dealerId: string
  linkDealer: DealerVisualizerSource & { slug: string }
  previewDealer?: DealerAccount
}) {
  const fixture = import.meta.env.DEV ? previewDealer : undefined
  const [dealer, setDealer] = useState<DealerAccount | null>(fixture ?? null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (fixture) return
    let current = true
    void loadDealerMarketingContext(dealerId).then((result) => {
      if (current) setDealer(result)
    }).catch((caught: unknown) => {
      if (current) setError(caught instanceof Error ? caught.message : 'Dealer marketing information could not be loaded.')
    })
    return () => { current = false }
  }, [dealerId, fixture])

  return (
    <section className="content-card dd-section dealer-settings-section dealer-admin-marketing dealer-setup-anchor" id="marketing-tools" tabIndex={-1}>
      <DealerSectionHeader
        icon="megaphone"
        eyebrow="Marketing"
        title="Marketing Tools"
        description="The Door Builder link, banners and embed code for this dealer’s website."
        compact
      />
      <DealerVisualizerLink key={dealerId} dealer={linkDealer} title="Door Builder Link" className="dd-door-link--marketing" />
      {error ? <div className={`portal-alert${explainPreviewConfiguration(error) === previewConfigurationNotice ? ' portal-alert--compact' : ''}`} role={explainPreviewConfiguration(error) === previewConfigurationNotice ? 'status' : 'alert'}>{explainPreviewConfiguration(error)}</div> : null}
      {!error && !dealer ? <div className="data-state">Loading Marketing Tools…</div> : null}
      {dealer ? (
        <MarketingToolsPage
          dealer={dealer}
          embedded
          logoManagementHref={`/admin/dealers/${dealerId}/branding`}
          logoManagementLabel="Open branding logos"
          bannerAdminHref={`/admin/marketing-banners?dealer=${encodeURIComponent(dealerId)}`}
        />
      ) : null}
    </section>
  )
}
