import { useMemo, useState } from 'react'
import { getDealerVisualizerUrl } from '../config/visualizer'
import { MarketingBannerLibrary } from '../components/marketing-banners/MarketingBannerLibrary'
import type { DealerAccount } from '../types/account'
import { PageTitleRow } from '../components/ui'

type MarketingToolsPageProps = {
  dealer: DealerAccount
  embedded?: boolean
  logoManagementHref?: string
  logoManagementLabel?: string
  bannerAdminHref?: string
}

async function copyText(value: string) {
  await navigator.clipboard.writeText(value)
}

export function MarketingToolsPage({
  dealer,
  embedded = false,
  logoManagementHref = '/company#dealer-logos',
  logoManagementLabel = 'Add a logo in Company Profile',
  bannerAdminHref,
}: MarketingToolsPageProps) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const visualizerUrl = getDealerVisualizerUrl(dealer.slug)
  const embedCode = useMemo(
    () => `<a href="${visualizerUrl}">\n  <img src="YOUR-BANNER-IMAGE-URL" alt="Design Your New Front Door">\n</a>`,
    [visualizerUrl],
  )

  async function handleCopy(value: string, successMessage: string) {
    setError('')
    try {
      await copyText(value)
      setMessage(successMessage)
    } catch (copyError) {
      console.error('Failed to copy banner content.', copyError)
      setError('Copying was unavailable. Please select and copy the text manually.')
    }
  }

  return (
    <div className={embedded ? 'dealer-admin-marketing__content' : 'page-content'}>
      {embedded ? null : <header className="page-header">
        <PageTitleRow><h1>Marketing Tools</h1></PageTitleRow>
        <p>Create website-ready graphics using your approved dealer branding.</p>
      </header>}

      {message && <div className="portal-alert portal-alert--success" role="status">{message}</div>}
      {error && <div className="portal-alert" role="alert">{error}</div>}

      {/* In Dealer Details (embedded) the Door Builder Link section sits above this content, so the link is not repeated here. */}
      {embedded ? null : (
        <section className="content-card banner-link-card" aria-labelledby="use-on-website-title">
          <div className="content-card__header">
            <h2 id="use-on-website-title">Use this on your website</h2>
            <p>Copy the Door Builder link first. Then download a banner and place that image on your site. Banner designs use the dealer logo. They do not recolor themselves with the dealer’s brand colors.</p>
          </div>
          <div className="banner-copy-row">
            <code>{visualizerUrl}</code>
            <button className="button button--primary" type="button" onClick={() => void handleCopy(visualizerUrl, 'Door Builder link copied.')}>Copy Door Builder Link</button>
          </div>
        </section>
      )}

      <MarketingBannerLibrary
        dealer={dealer}
        logoManagementHref={logoManagementHref}
        logoManagementLabel={logoManagementLabel}
        adminHref={bannerAdminHref}
        compact={embedded}
      />

      <section className={`content-card banner-link-card${embedded ? ' banner-embed-card--compact' : ''}`} aria-labelledby="embed-code-title">
        <div className="content-card__header"><h2 id="embed-code-title">Embed Code</h2></div>
        <div className="banner-embed-body">
          <pre><code>{embedCode}</code></pre>
          {embedded
            ? <p>Replace YOUR-BANNER-IMAGE-URL with the address of a banner uploaded to the dealer’s website.</p>
            : <p>Download a PNG or JPG, upload that file to your own website, then replace YOUR-BANNER-IMAGE-URL with the address of the uploaded file. This portal does not host that image for you.</p>}
          <button className="button button--outline" type="button" onClick={() => void handleCopy(embedCode, 'Embed code copied.')}>{embedded ? 'Copy Code' : 'Copy Embed Code'}</button>
        </div>
      </section>
    </div>
  )
}
