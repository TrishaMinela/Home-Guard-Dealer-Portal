import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MarketingBannerAdminEditor } from '../components/marketing-banners/MarketingBannerAdminEditor'
import { MarketingBannerLibrary } from '../components/marketing-banners/MarketingBannerLibrary'
import { loadDealerMarketingContext } from '../features/marketing-banners/dealerMarketingContext'
import type { DealerAccount } from '../types/account'
import type { AdminDealer } from '../types/admin'
import { PageTitleRow } from '../components/ui'
import { explainPreviewConfiguration } from '../utils/previewConfiguration'

const dealerIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type View = 'templates' | 'customize'
const VIEWS: Array<{ id: View; label: string }> = [
  { id: 'templates', label: 'Templates' },
  { id: 'customize', label: 'Customize for a Dealer' },
]

/**
 * Super Admin > Marketing Banners. One page for the shared banner library:
 * Templates is the existing template editor (upload or replace artwork, default logo region, approval);
 * Customize for a Dealer is the same Banner Library dealers use in Marketing Tools, opened for the chosen dealership's
 * saved logos and colors. Nothing here changes a dealer's branding.
 */
export function AdminMarketingBannersPage({ dealers, canCustomizeForDealers = true, loadDealer = loadDealerMarketingContext }: {
  dealers: AdminDealer[]
  /**
   * Super Admins only: reading a dealership's logos and colors goes through api/dealer-marketing-context, which allows
   * Super Admins. Other Home Guard admins keep the Templates view they already had.
   */
  canCustomizeForDealers?: boolean
  /** Reads one dealership's logos and colors. Tests and previews pass synthetic data. */
  loadDealer?: (dealerId: string) => Promise<DealerAccount>
}) {
  const [params, setParams] = useSearchParams()
  const dealerId = params.get('dealer') ?? ''
  const backToDealer = dealerIdPattern.test(dealerId)
  const view: View = canCustomizeForDealers && params.get('view') === 'customize' ? 'customize' : 'templates'
  const views = canCustomizeForDealers ? VIEWS : VIEWS.filter((item) => item.id === 'templates')
  const baseId = useId()
  const tabRefs = useRef<Partial<Record<View, HTMLButtonElement | null>>>({})

  function showView(next: View, focus = false) {
    setParams((current) => {
      const updated = new URLSearchParams(current)
      if (next === 'templates') updated.delete('view')
      else updated.set('view', next)
      return updated
    }, { replace: true })
    if (focus) window.requestAnimationFrame(() => tabRefs.current[next]?.focus())
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    const next = event.key === 'Home' ? 'templates' : event.key === 'End' ? 'customize' : view === 'templates' ? 'customize' : 'templates'
    showView(next, true)
  }

  return (
    <div className="page-content">
      <header className="page-header page-header--with-action">
        <div>
          <p className="eyebrow">Home Guard Admin</p>
          <PageTitleRow><h1>Marketing Banners</h1></PageTitleRow>
          <p>Manage the shared banner templates and their default logo position, then preview, customize and download banners for any dealership. Dealers can generate banners for their own dealership only. They cannot change these templates.</p>
        </div>
        {backToDealer ? <Link className="button button--outline" to={`/admin/dealers/${dealerId}/marketing`}>Back to dealer</Link> : null}
      </header>
      {views.length > 1 ? <div className="mbl-tabs mbl-page-tabs" role="tablist" aria-label="Marketing Banners" onKeyDown={onTabKeyDown}>
        {views.map((item) => (
          <button
            key={item.id}
            ref={(element) => { tabRefs.current[item.id] = element }}
            id={`${baseId}-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={view === item.id}
            aria-controls={`${baseId}-panel-${item.id}`}
            tabIndex={view === item.id ? 0 : -1}
            onClick={() => showView(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div> : null}
      <div role={views.length > 1 ? 'tabpanel' : undefined} id={`${baseId}-panel-${view}`} aria-labelledby={views.length > 1 ? `${baseId}-tab-${view}` : undefined} className="mbl-page-panel">
        {view === 'templates'
          ? <MarketingBannerAdminEditor dealers={dealers} />
          : <DealerBannerCustomizer dealers={dealers} initialDealerId={backToDealer ? dealerId : ''} loadDealer={loadDealer} />}
      </div>
    </div>
  )
}

type Loaded = { id: string; dealer: DealerAccount | null; error: string }

function DealerBannerCustomizer({ dealers, initialDealerId, loadDealer }: {
  dealers: AdminDealer[]
  initialDealerId: string
  loadDealer: (dealerId: string) => Promise<DealerAccount>
}) {
  const options = useMemo(() => [...dealers].sort((a, b) => a.company_name.localeCompare(b.company_name)), [dealers])
  const [selectedId, setSelectedId] = useState(initialDealerId)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const selectId = useId()
  const current = loaded && loaded.id === selectedId ? loaded : null

  useEffect(() => {
    if (!selectedId) return
    let active = true
    void loadDealer(selectedId).then((dealer) => {
      if (active) setLoaded({ id: selectedId, dealer, error: '' })
    }).catch((caught: unknown) => {
      if (active) setLoaded({ id: selectedId, dealer: null, error: caught instanceof Error ? caught.message : 'Dealer marketing information could not be loaded.' })
    })
    return () => { active = false }
  }, [selectedId, loadDealer])

  return (
    <div className="mbl-admin-customize">
      <label className="mbl-field mbl-dealer-pick" htmlFor={selectId}>
        <span>Dealership</span>
        <select id={selectId} value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
          <option value="">Choose a dealership…</option>
          {options.map((dealer) => (
            <option key={dealer.id} value={dealer.id}>{dealer.company_name}{dealer.is_active === false ? ' (inactive)' : ''}</option>
          ))}
        </select>
      </label>
      {!selectedId ? <div className="data-state" role="status">Choose a dealership to preview every banner with its saved logo and Accent Color. Edits stay in this browser tab and never change the dealership’s branding.</div> : null}
      {selectedId && !current ? <div className="data-state" role="status">Loading the dealership’s logos and colors…</div> : null}
      {current?.error ? <div className="portal-alert" role="alert">{explainPreviewConfiguration(current.error)}</div> : null}
      {current?.dealer ? (
        <MarketingBannerLibrary
          key={current.dealer.id}
          dealer={current.dealer}
          compact
          logoManagementHref={`/admin/dealers/${current.dealer.id}/branding`}
          logoManagementLabel="Open branding logos"
        />
      ) : null}
    </div>
  )
}
