import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { loadMarketingBanners } from '../../features/marketing-banners/bannerStore.ts'
import {
  DEFAULT_BANNER_STYLE,
  dealerBannerAccent,
  isDefaultBannerStyle,
  readStoredStyles,
  resolveCtaColors,
  writeStoredStyles,
  type BannerDealerColors,
  type BannerStyle,
  type BannerStyles,
} from '../../features/marketing-banners/bannerStyle.ts'
import { bannersInCategory, type BannerCategory, type BannerLibraryData, type ResolvedMarketingBanner } from '../../features/marketing-banners/catalog.ts'
import { marketingBannerFilename } from '../../features/marketing-banners/filename.ts'
import { readStoredLayouts, writeStoredLayouts, type BannerLogoLayout, type BannerLogoLayouts } from '../../features/marketing-banners/logoLayout.ts'
import { automaticBannerLogo, dealerLogoVariants, type DealerLogoSource } from '../../features/marketing-banners/logos.ts'
import { exportMarketingBanner, type BannerRenderOptions } from '../../features/marketing-banners/renderBanner.ts'
import '../../features/marketing-banners/marketing-banners.css'
import { BannerCustomizeDialog, BannerPreviewDialog } from './BannerLibraryDialogs'
import { BannerPreviewCanvas } from './BannerPreviewCanvas'

type MarketingBannerLibraryProps = {
  /** Logos and Branding Studio colors of the one dealership this library is for. */
  dealer: DealerLogoSource & BannerDealerColors & { slug: string }
  logoManagementHref?: string
  logoManagementLabel?: string
  adminHref?: string
  /** Dealer Details > Marketing: a one-line intro. The dealer-facing page keeps the longer intro. */
  compact?: boolean
  initialCategory?: BannerCategory
  initialCustomizeSlot?: number | null
  loadBanners?: () => Promise<BannerLibraryData>
}

function browserSessionStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

export function MarketingBannerLibrary({
  dealer,
  logoManagementHref = '/company#dealer-logos',
  logoManagementLabel = 'Add a logo in Company Profile',
  adminHref,
  compact = false,
  initialCategory = 'landscape',
  initialCustomizeSlot = null,
  loadBanners = loadMarketingBanners,
}: MarketingBannerLibraryProps) {
  const [library, setLibrary] = useState<BannerLibraryData | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [category, setCategory] = useState<BannerCategory>(initialCategory)
  const [logoId, setLogoId] = useState<string | null>(null)
  const [previewSlot, setPreviewSlot] = useState<number | null>(null)
  const [customizeSlot, setCustomizeSlot] = useState<number | null>(initialCustomizeSlot)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  // Where this dealer placed the logo on each banner. Kept in this browser tab only (sessionStorage), as percentages
  // of the template. It is never written to the database or to the dealer's branding.
  const [layouts, setLayouts] = useState<BannerLogoLayouts>(() => readStoredLayouts(browserSessionStorage(), dealer.id))
  // Button colors and logo shadow per banner, kept the same way (this tab only). The dealer's Branding Studio colors are only read.
  const [styles, setStyles] = useState<BannerStyles>(() => readStoredStyles(browserSessionStorage(), dealer.id))
  const accent = useMemo(() => dealerBannerAccent(dealer), [dealer])
  const tabFocus = useRef<BannerCategory | null>(null)
  const tabRefs = useRef<Partial<Record<BannerCategory, HTMLButtonElement | null>>>({})
  const baseId = useId()
  // The card button that opened a dialog. Focus goes back to it when the dialog closes, even after Preview hands off to Customize.
  const dialogTrigger = useRef<HTMLElement | null>(null)
  const variants = useMemo(() => dealerLogoVariants(dealer), [dealer])
  const automaticLogo = useMemo(() => automaticBannerLogo(dealer), [dealer])
  const selectedLogo = (logoId ? variants.find((item) => item.id === logoId) : null)
    ?? variants.find((item) => item.url === automaticLogo)
    ?? null

  useEffect(() => {
    let current = true
    void loadBanners().then((result) => {
      if (!current) return
      setLoadError(false)
      setLibrary(result)
    }).catch((caught: unknown) => {
      if (!current) return
      console.error('Failed to load marketing banners.', caught)
      setLoadError(true)
    })
    return () => { current = false }
  }, [loadBanners])

  function changeLayout(slot: number, layout: BannerLogoLayout | null) {
    setLayouts((current) => {
      const next = { ...current }
      if (layout) next[slot] = layout
      else delete next[slot]
      writeStoredLayouts(browserSessionStorage(), dealer.id, next)
      return next
    })
  }

  function changeStyle(slot: number, style: BannerStyle | null) {
    setStyles((current) => {
      const next = { ...current }
      if (style && !isDefaultBannerStyle(style)) next[slot] = style
      else delete next[slot]
      writeStoredStyles(browserSessionStorage(), dealer.id, next)
      return next
    })
  }

  function styleFor(slot: number) {
    return styles[slot] ?? DEFAULT_BANNER_STYLE
  }

  /** The same button colors and shadow for the card, the preview, the editor and every download. */
  function renderOptions(banner: ResolvedMarketingBanner): BannerRenderOptions {
    const style = styleFor(banner.slot)
    return {
      cta: banner.cta ? { region: banner.cta, colors: resolveCtaColors(style, accent, banner.cta) } : null,
      shadow: style.shadow,
    }
  }

  useEffect(() => {
    if (!tabFocus.current) return
    tabRefs.current[tabFocus.current]?.focus()
    tabFocus.current = null
  }, [category])

  const status = loadError ? 'error' : library ? 'ready' : 'loading'
  const visible = library ? bannersInCategory(library.templates, category) : []
  const previewBanner = library?.templates.find((item) => item.slot === previewSlot) ?? null
  const customizeBanner = library?.templates.find((item) => item.slot === customizeSlot) ?? null

  function rememberDialogTrigger(event: MouseEvent<HTMLElement>) {
    const button = event.target instanceof Element ? event.target.closest('button') : null
    if (button && !button.closest('dialog')) dialogTrigger.current = button
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    const order: BannerCategory[] = ['landscape', 'square']
    const index = order.indexOf(category)
    const next = event.key === 'Home'
      ? 'landscape'
      : event.key === 'End'
        ? 'square'
        : order[(index + (event.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length] ?? 'landscape'
    tabFocus.current = next
    setCategory(next)
  }

  async function download(banner: ResolvedMarketingBanner, format: 'png' | 'jpeg') {
    if (!selectedLogo) {
      setCustomizeSlot(banner.slot)
      setPreviewSlot(null)
      return
    }
    const key = `${banner.slot}-${format}`
    setBusy(key)
    setError('')
    setMessage('')
    try {
      const plan = await exportMarketingBanner({
        templateUrl: banner.imageUrl,
        logoUrl: selectedLogo.url,
        placement: banner.placement,
        logoLayout: layouts[banner.slot] ?? null,
        ...renderOptions(banner),
        format,
        filename: marketingBannerFilename({
          slot: banner.slot,
          headline: banner.headline,
          dealerSlug: dealer.slug,
          extension: format === 'jpeg' ? 'jpg' : 'png',
        }),
      })
      setMessage(`Downloaded a ${Math.round(plan.canvasWidth)} × ${Math.round(plan.canvasHeight)} ${format === 'jpeg' ? 'JPG' : 'PNG'}.`)
    } catch (downloadError) {
      console.error('Failed to export marketing banner.', downloadError)
      setError('The banner could not be created. Refresh the page and try the download again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="content-card mbl" aria-labelledby={`${baseId}-title`} onClickCapture={rememberDialogTrigger}>
      <div className="content-card__header">
        <h2 id={`${baseId}-title`}>Banner Library</h2>
        <p className="mbl-intro">{compact
          ? `Customize a design with ${dealer.company_name}’s logo, then download it.`
          : <>Choose a Home Guard design and place {dealer.company_name}’s logo on it. The logo position is a suggested starting point.</>}</p>
      </div>
      <div className="mbl-body">
        {message ? <div className="portal-alert portal-alert--success" role="status">{message}</div> : null}
        {error ? <div className="portal-alert" role="alert">{error}</div> : null}
        {library?.notice ? <p className="mbl-notice" role="status">{library.notice}</p> : null}
        <div className="mbl-toolbar">
          <div className="mbl-tabs" role="tablist" aria-label="Banner shape" onKeyDown={onTabKeyDown}>
            {(['landscape', 'square'] as const).map((item) => (
              <button
                ref={(element) => { tabRefs.current[item] = element }}
                id={`${baseId}-tab-${item}`}
                key={item}
                type="button"
                role="tab"
                aria-selected={category === item}
                aria-controls={`${baseId}-panel`}
                tabIndex={category === item ? 0 : -1}
                onClick={() => setCategory(item)}
              >
                {item === 'landscape' ? 'Landscape' : 'Square'}
              </button>
            ))}
          </div>
          {adminHref ? <Link className="mbl-admin-link" to={adminHref}>Edit template placements</Link> : null}
        </div>
        <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${category}`}>
          {status === 'loading' ? <div className="mbl-grid mbl-grid--landscape" role="status">{[0, 1, 2, 3].map((item) => <div className="mbl-skeleton" key={item} />)}</div> : null}
          {status === 'error' ? (
            <div className="data-state data-state--error" role="alert">
              The banner library could not be loaded.
              <button className="button button--outline" type="button" onClick={() => window.location.reload()}>Try again</button>
            </div>
          ) : null}
          {status === 'ready' && visible.length === 0 ? <div className="data-state" role="status">No {category} banners are available.</div> : null}
          {status === 'ready' && visible.length > 0 ? (
            <ul className={`mbl-grid mbl-grid--${category}`}>
              {visible.map((banner) => (
                <li className="mbl-card" key={banner.slot}>
                  <div
                    className="mbl-card__media"
                    role="button"
                    tabIndex={0}
                    aria-label={`Preview ${banner.headline}`}
                    onClick={() => setPreviewSlot(banner.slot)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault()
                      setPreviewSlot(banner.slot)
                    }}
                  >
                    <BannerPreviewCanvas templateUrl={banner.imageUrl} logoUrl={selectedLogo?.url ?? null} placement={banner.placement} logoLayout={layouts[banner.slot] ?? null} {...renderOptions(banner)} label="" />
                  </div>
                  <div className="mbl-card__body">
                    {/* Suggested positions are already explained in the intro and notice above; only an approved position gets a badge. */}
                    {banner.placementVerified ? (
                      <div className="mbl-card__meta">
                        <span className="mbl-badge mbl-badge--verified">{banner.placementLabel}</span>
                      </div>
                    ) : null}
                    <h3>{banner.headline}</h3>
                    <p>Banner {banner.slot} · {banner.width} × {banner.height}</p>
                    <div className="mbl-card__actions">
                      <button className="button button--primary" type="button" onClick={() => setCustomizeSlot(banner.slot)}>Customize Banner</button>
                      <button className="button button--outline" type="button" disabled={busy === `${banner.slot}-png`} onClick={() => void download(banner, 'png')}>
                        {busy === `${banner.slot}-png` ? 'Preparing PNG…' : 'Download PNG'}
                      </button>
                      <button className="button button--outline" type="button" disabled={busy === `${banner.slot}-jpeg`} onClick={() => void download(banner, 'jpeg')}>
                        {busy === `${banner.slot}-jpeg` ? 'Preparing JPG…' : 'Download JPG'}
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      <BannerPreviewDialog
        banner={previewBanner}
        returnFocusRef={dialogTrigger}
        logoUrl={selectedLogo?.url ?? null}
        logoLayout={previewBanner ? layouts[previewBanner.slot] ?? null : null}
        {...(previewBanner ? renderOptions(previewBanner) : {})}
        downloading={busy === `${previewBanner?.slot ?? 0}-png`}
        onClose={() => setPreviewSlot(null)}
        onCustomize={() => { setCustomizeSlot(previewBanner?.slot ?? null); setPreviewSlot(null) }}
        onDownload={() => { if (previewBanner) void download(previewBanner, 'png') }}
      />
      <BannerCustomizeDialog
        banner={customizeBanner}
        returnFocusRef={dialogTrigger}
        variants={variants}
        logoId={selectedLogo?.id ?? null}
        onLogoId={setLogoId}
        logoLayout={customizeBanner ? layouts[customizeBanner.slot] ?? null : null}
        onLogoLayout={(layout) => { if (customizeBanner) changeLayout(customizeBanner.slot, layout) }}
        style={customizeBanner ? styleFor(customizeBanner.slot) : DEFAULT_BANNER_STYLE}
        onStyle={(style) => { if (customizeBanner) changeStyle(customizeBanner.slot, style) }}
        accent={accent}
        onReset={() => { if (customizeBanner) { changeLayout(customizeBanner.slot, null); changeStyle(customizeBanner.slot, null) } }}
        downloading={busy === `${customizeBanner?.slot ?? 0}-png` ? 'png' : busy === `${customizeBanner?.slot ?? 0}-jpeg` ? 'jpeg' : null}
        logoManagementHref={logoManagementHref}
        logoManagementLabel={logoManagementLabel}
        onClose={() => setCustomizeSlot(null)}
        onDownload={(format) => { if (customizeBanner) void download(customizeBanner, format) }}
      />
    </section>
  )
}
