import type { CSSProperties, ReactNode, RefObject } from 'react'
import { Link } from 'react-router-dom'
import type { ResolvedMarketingBanner } from '../../features/marketing-banners/catalog.ts'
import type { BannerLogoLayout } from '../../features/marketing-banners/logoLayout.ts'
import type { DealerLogoVariant } from '../../features/marketing-banners/logos.ts'
import { Modal } from '../Modal'
import { BannerLogoEditor } from './BannerLogoEditor'
import { BannerPreviewCanvas } from './BannerPreviewCanvas'

type SharedDialogProps = {
  banner: ResolvedMarketingBanner | null
  onClose: () => void
  /** The card button that opened the dialog, so focus returns there even when one dialog hands off to the other. */
  returnFocusRef?: RefObject<HTMLElement | null>
}

function ManagementLink({ href, label }: { href: string; label: string }) {
  // No destination (Dealer Members cannot manage logos): show the guidance as text instead of a link.
  if (!href) return <p className="mbl-help">{label}</p>
  if (href.startsWith('/')) return <Link className="button button--outline" to={href}>{label}</Link>
  return <a className="button button--outline" href={href}>{label}</a>
}

/**
 * Keeps the preview at the banner's own proportions but never taller than the space the dialog allows.
 * This wrapper only sets a width; the preview inside is untouched and measures itself as before.
 */
/**
 * Keeps the banner at its own proportions and short enough for the window. With the logo editor, only its banner stage is
 * narrowed (CSS), so the Reset Position and size controls under it keep the whole row.
 */
function PreviewFit({ banner, editor = false, children }: { banner: ResolvedMarketingBanner; editor?: boolean; children: ReactNode }) {
  return <div className={`mbl-preview-fit${editor ? ' mbl-preview-fit--editor' : ''}`} style={{ '--mbl-ratio': banner.width / banner.height } as CSSProperties}>{children}</div>
}

export function BannerPreviewDialog({
  banner,
  logoUrl,
  logoLayout,
  onClose,
  onCustomize,
  onDownload,
  downloading,
  returnFocusRef,
}: SharedDialogProps & {
  logoUrl: string | null
  logoLayout?: BannerLogoLayout | null
  onCustomize: () => void
  onDownload: () => void
  downloading: boolean
}) {
  return (
    <Modal
      open={Boolean(banner)}
      title={banner?.headline ?? ''}
      description={banner ? `Banner ${banner.slot} · ${banner.placementLabel}` : undefined}
      size="lg"
      className="mbl-dialog"
      returnFocusRef={returnFocusRef}
      onClose={onClose}
      footer={banner ? (
        <>
          <button className="button button--outline" type="button" disabled={downloading || !logoUrl} onClick={onDownload}>{downloading ? 'Preparing PNG…' : 'Download'}</button>
          <button className="button button--primary" type="button" onClick={onCustomize}>Customize Banner</button>
        </>
      ) : undefined}
    >
      {banner ? (
        <PreviewFit banner={banner}>
          <BannerPreviewCanvas templateUrl={banner.imageUrl} logoUrl={logoUrl} placement={banner.placement} logoLayout={logoLayout} label={`${banner.headline} preview`} />
        </PreviewFit>
      ) : null}
    </Modal>
  )
}

export function BannerCustomizeDialog({
  banner,
  variants,
  logoId,
  onLogoId,
  logoLayout,
  onLogoLayout,
  onClose,
  onDownload,
  downloading,
  logoManagementHref,
  logoManagementLabel,
  returnFocusRef,
}: SharedDialogProps & {
  variants: DealerLogoVariant[]
  logoId: string | null
  onLogoId: (id: string) => void
  logoLayout: BannerLogoLayout | null
  onLogoLayout: (layout: BannerLogoLayout | null) => void
  onDownload: (format: 'png' | 'jpeg') => void
  downloading: 'png' | 'jpeg' | null
  logoManagementHref: string
  logoManagementLabel: string
}) {
  const selected = variants.find((item) => item.id === logoId) ?? variants[0] ?? null
  return (
    <Modal
      open={Boolean(banner)}
      title="Customize Banner"
      description={banner ? `${banner.headline} · ${banner.width} × ${banner.height}` : undefined}
      size="xl"
      className="mbl-dialog mbl-dialog--customize"
      returnFocusRef={returnFocusRef}
      // Downloading is not a save, so nothing here needs a discard prompt today. Pass dirty when the editor holds unsaved edits.
      onClose={onClose}
      footer={banner ? (
        <>
          <button className="button button--primary" type="button" disabled={!selected || downloading !== null} onClick={() => onDownload('png')}>{downloading === 'png' ? 'Preparing PNG…' : 'Download PNG'}</button>
          <button className="button button--outline" type="button" disabled={!selected || downloading !== null} onClick={() => onDownload('jpeg')}>{downloading === 'jpeg' ? 'Preparing JPG…' : 'Download JPG'}</button>
        </>
      ) : undefined}
    >
      {banner ? (
        <div className="mbl-customize">
          <div className="mbl-customize__preview">
            <PreviewFit banner={banner} editor={Boolean(selected)}>
              {selected ? (
                <BannerLogoEditor key={banner.slot} banner={banner} logoUrl={selected.url} layout={logoLayout} onLayoutChange={onLogoLayout} />
              ) : (
                <BannerPreviewCanvas
                  templateUrl={banner.imageUrl}
                  logoUrl={null}
                  placement={banner.placement}
                  label={`${banner.headline} with the selected logo`}
                />
              )}
            </PreviewFit>
            <p className="mbl-help">The logo keeps its proportions, colors, and transparency. The download uses the same placement as this preview. {banner.placementLabel}.</p>
          </div>
          <div className="mbl-customize__controls">
            {variants.length === 0 ? (
              <div className="mbl-empty">
                <p>This dealership does not have a logo yet. Add one through the existing logo workflow, then return here to generate the banner.</p>
                <ManagementLink href={logoManagementHref} label={logoManagementLabel} />
              </div>
            ) : (
              <fieldset className="mbl-logo-list">
                <legend>Logo</legend>
                {variants.map((variant) => (
                  <label className={`mbl-logo-option${selected?.id === variant.id ? ' is-selected' : ''}`} key={variant.id}>
                    <input type="radio" name={`banner-logo-${banner.slot}`} value={variant.id} checked={selected?.id === variant.id} onChange={() => onLogoId(variant.id)} />
                    <span className="mbl-logo-swatch"><img src={variant.url} alt="" /></span>
                    <span><strong>{variant.label}</strong>{variant.description}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        </div>
      ) : null}
    </Modal>
  )
}
