import { useId, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import {
  CTA_MIN_CONTRAST,
  ctaContrast,
  isDefaultBannerStyle,
  resolveCtaColors,
  type BannerStyle,
  type LogoShadow,
} from '../../features/marketing-banners/bannerStyle.ts'
import type { ResolvedMarketingBanner } from '../../features/marketing-banners/catalog.ts'
import type { CtaColors } from '../../features/marketing-banners/ctaRecolor.ts'
import type { BannerLogoLayout } from '../../features/marketing-banners/logoLayout.ts'
import type { DealerLogoVariant } from '../../features/marketing-banners/logos.ts'
import type { BannerCta } from '../../features/marketing-banners/renderBanner.ts'
import { normalizeHexColor } from '../../utils/doorBuilderAppearance.ts'
import { Modal } from '../Modal'
import { BannerLogoEditor } from './BannerLogoEditor'
import { BannerPreviewCanvas } from './BannerPreviewCanvas'
import { ctaUnsupportedMessage, useCtaSupport, type CtaSupportState } from './useCtaSupport'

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
  cta,
  shadow,
  onClose,
  onCustomize,
  onDownload,
  downloading,
  returnFocusRef,
}: SharedDialogProps & {
  logoUrl: string | null
  logoLayout?: BannerLogoLayout | null
  cta?: BannerCta | null
  shadow?: LogoShadow | null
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
          <BannerPreviewCanvas templateUrl={banner.imageUrl} logoUrl={logoUrl} placement={banner.placement} logoLayout={logoLayout} cta={cta} shadow={shadow} label={`${banner.headline} preview`} />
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
  style,
  onStyle,
  accent,
  onReset,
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
  /** This banner's button colors and logo shadow (session only). */
  style: BannerStyle
  onStyle: (style: BannerStyle) => void
  /** The dealership's effective Accent Color from Branding Studio. */
  accent: string
  /** Logo position and size, button colors and shadow back to the template defaults. */
  onReset: () => void
  onDownload: (format: 'png' | 'jpeg') => void
  downloading: 'png' | 'jpeg' | null
  logoManagementHref: string
  logoManagementLabel: string
}) {
  const selected = variants.find((item) => item.id === logoId) ?? variants[0] ?? null
  const [logoControls, setLogoControls] = useState<HTMLDivElement | null>(null)
  const support = useCtaSupport(banner?.imageUrl, banner?.cta)
  const ctaReady = support.status === 'done' && support.result.ok
  const cta = banner?.cta && ctaReady ? { region: banner.cta, colors: resolveCtaColors(style, accent, banner.cta) } : null
  const changed = Boolean(logoLayout) || !isDefaultBannerStyle(style)
  const lightLogo = Boolean(selected && /light|white/.test(selected.id))
  return (
    <Modal
      open={Boolean(banner)}
      title="Customize Banner"
      description={banner ? `${banner.headline} · ${banner.width} × ${banner.height}` : undefined}
      size="xl"
      className="mbl-dialog mbl-dialog--customize"
      returnFocusRef={returnFocusRef}
      // Edits are kept for this browser tab as soon as they are made, so closing never discards them.
      onClose={onClose}
      footer={banner ? (
        <>
          <button className="button button--outline mbl-reset" type="button" disabled={!changed} onClick={onReset}>Reset to Default</button>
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
                <BannerLogoEditor
                  key={banner.slot}
                  banner={banner}
                  logoUrl={selected.url}
                  layout={logoLayout}
                  onLayoutChange={onLogoLayout}
                  cta={cta}
                  shadow={style.shadow}
                  controlsTarget={logoControls}
                />
              ) : (
                <BannerPreviewCanvas
                  templateUrl={banner.imageUrl}
                  logoUrl={null}
                  placement={banner.placement}
                  cta={cta}
                  label={`${banner.headline} with the selected logo`}
                />
              )}
            </PreviewFit>
            <p className="mbl-help">The logo keeps its proportions, colors, and transparency. The download is drawn exactly like this preview. {banner.placementLabel}.</p>
          </div>
          <div className="mbl-customize__controls">
            <section className="mbl-group" aria-labelledby={`mbl-group-logo-${banner.slot}`}>
              <h3 className="mbl-group__title" id={`mbl-group-logo-${banner.slot}`}>Logo</h3>
              {variants.length === 0 ? (
                <div className="mbl-empty">
                  <p>This dealership does not have a logo yet. Add one through the existing logo workflow, then return here to generate the banner.</p>
                  <ManagementLink href={logoManagementHref} label={logoManagementLabel} />
                </div>
              ) : (
                <fieldset className="mbl-logo-list">
                  <legend className="sr-only">Logo version</legend>
                  {variants.map((variant) => (
                    <label className={`mbl-logo-option${selected?.id === variant.id ? ' is-selected' : ''}`} key={variant.id} title={variant.description}>
                      <input type="radio" name={`banner-logo-${banner.slot}`} value={variant.id} checked={selected?.id === variant.id} onChange={() => onLogoId(variant.id)} />
                      <span className="mbl-logo-swatch"><img src={variant.url} alt="" /></span>
                      <span><strong>{variant.label}</strong><span className="mbl-logo-option__desc">{variant.description}</span></span>
                    </label>
                  ))}
                </fieldset>
              )}
              <div className="mbl-group__slot" ref={setLogoControls} />
              {lightLogo && style.shadow.strength === 0 ? <p className="mbl-help">Tip: a Logo Shadow keeps a white logo visible on bright parts of the banner.</p> : null}
            </section>
            <CtaColorControls banner={banner} style={style} accent={accent} onStyle={onStyle} support={support} colors={cta?.colors ?? null} />
            <ShadowControls slot={banner.slot} style={style} onStyle={onStyle} disabled={!selected} />
          </div>
        </div>
      ) : null}
    </Modal>
  )
}

function CtaColorControls({ banner, style, accent, onStyle, support, colors }: {
  banner: ResolvedMarketingBanner
  style: BannerStyle
  accent: string
  onStyle: (style: BannerStyle) => void
  support: CtaSupportState
  colors: CtaColors | null
}) {
  const titleId = `mbl-group-cta-${banner.slot}`
  const contrast = colors ? ctaContrast(colors) : null
  return (
    <section className="mbl-group" aria-labelledby={titleId} data-testid="cta-colors">
      <h3 className="mbl-group__title" id={titleId}>CTA Colors</h3>
      {support.status === 'checking' ? <p className="mbl-help" role="status">Checking this design’s button…</p> : null}
      {support.status === 'done' && !support.result.ok ? (
        <p className="mbl-notice mbl-notice--muted" role="status" data-testid="cta-unavailable">{ctaUnsupportedMessage(support.result)}</p>
      ) : null}
      {colors && banner.cta ? (
        <>
          <label className="mbl-check mbl-check--compact">
            <input
              type="checkbox"
              checked={style.ctaMatchAccent}
              onChange={(event) => onStyle({ ...style, ctaMatchAccent: event.target.checked, ctaColor: style.ctaColor ?? colors.fill })}
            />
            Match Accent Color
          </label>
          <HexColorField
            label="CTA Button Color"
            value={colors.fill}
            disabled={style.ctaMatchAccent}
            hint={style.ctaMatchAccent ? `Your Accent Color from Branding Studio (${accent.toUpperCase()}).` : undefined}
            onChange={(hex) => onStyle({ ...style, ctaMatchAccent: false, ctaColor: hex })}
          />
          <HexColorField
            label="CTA Text Color"
            value={colors.ink}
            hint={style.ctaTextColor ? undefined : 'Automatic: white unless it would be hard to read.'}
            onChange={(hex) => onStyle({ ...style, ctaTextColor: hex })}
          />
          {contrast !== null && contrast < CTA_MIN_CONTRAST ? (
            <p className="mbl-warning" role="status" data-testid="cta-contrast-warning">
              Low contrast ({contrast.toFixed(1)}:1). The button text may be hard to read. Try a darker button or a lighter text color.
            </p>
          ) : null}
          <p className="mbl-help">The button wording and link stay the same. Your Branding Studio colors are not changed.</p>
        </>
      ) : null}
    </section>
  )
}

function ShadowControls({ slot, style, onStyle, disabled }: { slot: number; style: BannerStyle; onStyle: (style: BannerStyle) => void; disabled: boolean }) {
  const titleId = `mbl-group-shadow-${slot}`
  const set = (patch: Partial<LogoShadow>) => onStyle({ ...style, shadow: { ...style.shadow, ...patch } })
  const { shadow } = style
  return (
    <section className="mbl-group" aria-labelledby={titleId} data-testid="logo-shadow">
      <h3 className="mbl-group__title" id={titleId}>Logo Shadow</h3>
      <RangeField label="Shadow Strength" min={0} max={100} value={shadow.strength} display={`${shadow.strength}%`} disabled={disabled} onChange={(value) => set({ strength: value })} />
      <RangeField label="Horizontal Offset" min={-100} max={100} value={shadow.offsetX} display={offsetLabel(shadow.offsetX, 'Left', 'Right')} disabled={disabled} onChange={(value) => set({ offsetX: value })} />
      <RangeField label="Vertical Offset" min={-100} max={100} value={shadow.offsetY} display={offsetLabel(shadow.offsetY, 'Up', 'Down')} disabled={disabled} onChange={(value) => set({ offsetY: value })} />
      <RangeField label="Blur" min={0} max={100} value={shadow.blur} display={`${shadow.blur}%`} disabled={disabled} onChange={(value) => set({ blur: value })} />
      {shadow.strength === 0 ? <p className="mbl-help">At 0% there is no shadow.</p> : null}
    </section>
  )
}

function offsetLabel(value: number, negative: string, positive: string) {
  if (value === 0) return 'Centered'
  return `${Math.abs(value)}% ${value < 0 ? negative : positive}`
}

function RangeField({ label, min, max, value, display, disabled, onChange }: {
  label: string
  min: number
  max: number
  value: number
  display: string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const id = useId()
  return (
    <div className="mbl-range">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{display}</output>
      <input id={id} type="range" min={min} max={max} step={1} value={value} disabled={disabled} aria-valuetext={display} onChange={(event) => onChange(Number(event.target.value))} />
    </div>
  )
}

function HexColorField({ label, value, disabled = false, hint, onChange }: {
  label: string
  value: string
  disabled?: boolean
  hint?: string
  onChange: (hex: string) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<{ value: string; text: string } | null>(null)
  const text = draft && draft.value === value ? draft.text : value.toUpperCase()
  function commit(next: string) {
    const hex = normalizeHexColor(next.startsWith('#') ? next : `#${next}`, '')
    if (hex) onChange(hex)
    return hex
  }
  return (
    <div className="mbl-color">
      <label className="mbl-color__label" htmlFor={`${id}-hex`}>{label}</label>
      <div className="mbl-color__inputs">
        <input
          className="mbl-color__swatch"
          type="color"
          aria-label={`${label} picker`}
          value={value}
          disabled={disabled}
          onChange={(event) => { setDraft(null); onChange(event.target.value.toLowerCase()) }}
        />
        <input
          id={`${id}-hex`}
          className="mbl-color__hex"
          type="text"
          inputMode="text"
          spellCheck={false}
          autoComplete="off"
          maxLength={7}
          value={text}
          disabled={disabled}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => {
            const next = event.target.value.trim()
            setDraft({ value, text: next })
            if (/^#?[0-9a-f]{6}$/i.test(next)) {
              const hex = commit(next)
              if (hex) setDraft({ value: hex, text: next.toUpperCase() })
            }
          }}
          onBlur={() => setDraft(null)}
        />
      </div>
      {hint ? <p className="mbl-help" id={`${id}-hint`}>{hint}</p> : null}
    </div>
  )
}
