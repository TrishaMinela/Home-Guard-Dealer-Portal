import { useEffect, useState, type ChangeEvent, type SyntheticEvent } from 'react'
import type { AdminDealer } from '../types/admin'
import { inspectLogoAgainstSurface } from '../utils/readLogoForRemoval'
import type { LogoInkSample } from '../utils/logoBackground'
import {
  doorBuilderHeaderSurface,
  isLightBrandColor,
  logoVariantOffers,
  resolveBlackLogoUrl,
  resolveWhiteLogoUrl,
  secondaryLogoSource,
  type DealerLogoVariant,
  type LogoInkStatus,
  type LogoVariantOffer,
} from '../utils/dealerLogoVariants'
import {
  VARIANT_LABEL,
  areaBackground,
  choiceKey,
  effectiveLogo,
  type LogoChoiceKey,
  type LogoChoices,
  type LogoSlot,
  type LogoWidths,
} from '../features/branding-studio/logoChoices'
import type { LogoLocationChoice } from '../utils/logoLocations'
import { logoChoiceAvailable, logoSelectionOptions, type LogoPlacementChoice } from '../features/branding-studio/logoPlacement'
import { automaticLogoWidth, clampLogoWidth, logoWidthRange, type LogoNaturalSize, type LogoWidthArea } from '../utils/logoWidth'
import { LOGO_FILE_ACCEPT } from '../features/branding-studio/logoFileRules'
import type { LogoPreviewContext, PlacementVariants, PlacementWidths } from '../features/branding-studio/logoPlacements'
import { LogoPlacementPicker } from './LogoPlacementPicker'
import { LogoFileStatus, type LogoFileStatusState } from './LogoFileStatus'

const VARIANTS: DealerLogoVariant[] = ['original', 'white', 'black']
const SLOT_LABEL: Record<LogoSlot, string> = { primary: 'Logo 1', secondary: 'Logo 2' }

export type StudioLogoActions = {
  uploadPrimary: (event: ChangeEvent<HTMLInputElement>) => void
  uploadSecondary: (event: ChangeEvent<HTMLInputElement>) => void
  /** Independent Original, White, or Black upload. Nothing is generated or recolored. */
  uploadVariant: (slot: LogoSlot, variant: DealerLogoVariant, event: ChangeEvent<HTMLInputElement>) => void
  removeVariant: (slot: LogoSlot, variant: DealerLogoVariant) => void
  removePrimary: () => void
  removeSecondary: () => void
  restoreOriginal: () => void
  chooseFromLibrary: (slot: LogoSlot) => void
}

type Props = {
  /** Saved dealer record (files). */
  dealer: AdminDealer
  /** Dealer with every unsaved draft applied, used for backgrounds. */
  draftDealer: AdminDealer
  choices: LogoChoices
  widths: LogoWidths
  /** False only before the width columns exist; the size control is then hidden. */
  widthsSupported: boolean
  /** Header or Hero: the one place the logo shows. */
  placement: LogoPlacementChoice
  /** Which logo is shown there: Logo 1, Logo 2, or both side by side. */
  logoChoice: Exclude<LogoLocationChoice, 'none'>
  /** A saved Both / No Logo record that is shown as Header until the dealer saves. */
  fallback: 'both' | 'none' | null
  primaryLink: string
  secondaryLink: string
  uploading: boolean
  removalNotice: string
  actions: StudioLogoActions
  onPlacement: (placement: LogoPlacementChoice) => void
  onLogoChoice: (choice: Exclude<LogoLocationChoice, 'none'>) => void
  onChoice: (key: LogoChoiceKey, value: DealerLogoVariant | null) => void
  onWidth: (key: LogoChoiceKey, value: number | null) => void
  /** True once logo_home_width, logo_inner_*, and logo_footer_* can be saved. */
  extensionsSupported: boolean
  placementVariants: PlacementVariants
  placementWidths: PlacementWidths
  onPlacementVariant: (key: keyof PlacementVariants, value: DealerLogoVariant | null) => void
  onPlacementWidth: (key: keyof PlacementWidths, value: number | null) => void
  onPrimaryLink: (value: string) => void
  onSecondaryLink: (value: string) => void
  /** Main HGI Door Builder: Logo 1 only. No second logo, no Logo 1 + 2, no logo link. Dealers never set this. */
  singleLogo?: boolean
  /** Homepage, inner pages, or footer. Only that placement's controls are shown. */
  placementView?: LogoPreviewContext
  onPlacementView?: (value: LogoPreviewContext) => void
}

function fileName(url: string) {
  if (url.startsWith('data:')) return 'Current logo'
  const path = url.split('?')[0] ?? url
  return decodeURIComponent(path.split('/').pop() || 'logo')
}

function variantFile(customUrl: string | null | undefined, generatedUrl: string | null | undefined, usable: boolean | null | undefined): { state: LogoFileStatusState; name: string } {
  if (customUrl) return { state: 'saved', name: fileName(customUrl) }
  if (!generatedUrl) return { state: 'unavailable', name: '' }
  if (usable === false) return { state: 'failed', name: fileName(generatedUrl) }
  if (usable == null) return { state: 'unsaved', name: fileName(generatedUrl) }
  return { state: 'saved', name: fileName(generatedUrl) }
}

/** Original, White and Black file status for one logo (shown under More options). */
function LogoFiles({ dealer, slot }: { dealer: AdminDealer; slot: LogoSlot }) {
  const files = slot === 'primary'
    ? {
        original: dealer.logo_url ? { state: 'saved' as const, name: fileName(dealer.logo_url) } : { state: 'unavailable' as const, name: '' },
        white: variantFile(dealer.logo_light_url, dealer.logo_generated_light_url, dealer.logo_generated_light_usable),
        black: variantFile(dealer.logo_black_url, dealer.logo_generated_black_url, dealer.logo_generated_black_usable),
      }
    : {
        original: dealer.logo_secondary_url ? { state: 'saved' as const, name: fileName(dealer.logo_secondary_url) } : { state: 'unavailable' as const, name: '' },
        white: variantFile(dealer.logo_secondary_light_url, dealer.logo_secondary_generated_light_url, dealer.logo_secondary_generated_light_usable),
        black: variantFile(dealer.logo_secondary_black_url, dealer.logo_secondary_generated_black_url, dealer.logo_secondary_generated_black_usable),
      }
  return (
    <ul className="studio-more__files" aria-label={`${SLOT_LABEL[slot]} files`}>
      {VARIANTS.map((variant) => (
        <li key={variant}><span className="studio-logo__kind">{VARIANT_LABEL[variant]}</span><LogoFileStatus {...files[variant]} /></li>
      ))}
    </ul>
  )
}

/** Reads each logo file once to confirm it is transparent. Missing, unreadable or solid files stay disabled. */
function useVariantOffers(dealer: AdminDealer) {
  const background = doorBuilderHeaderSurface(dealer)
  const second = secondaryLogoSource(dealer)
  const urls = {
    primary: { original: dealer.logo_url ?? null, white: resolveWhiteLogoUrl(dealer), black: resolveBlackLogoUrl(dealer) },
    secondary: { original: second.logo_url ?? null, white: resolveWhiteLogoUrl(second), black: resolveBlackLogoUrl(second) },
  }
  const all = [...Object.values(urls.primary), ...Object.values(urls.secondary)].filter((url): url is string => Boolean(url))
  const key = `${background}::${[...new Set(all)].join('|')}`
  const [samples, setSamples] = useState<Record<string, LogoInkSample | 'unreadable'>>({})
  useEffect(() => {
    const [surface, list = ''] = key.split('::')
    let active = true
    for (const url of list.split('|').filter(Boolean)) {
      void inspectLogoAgainstSurface(url, surface ?? background).then((sample) => {
        if (active) setSamples((current) => ({ ...current, [url]: sample ?? 'unreadable' }))
      })
    }
    return () => { active = false }
  }, [key, background])
  const status = (url: string | null): LogoInkStatus => (url ? samples[url] ?? 'pending' : 'missing')
  const offers = (slot: LogoSlot) => logoVariantOffers(false, {
    original: status(urls[slot].original),
    white: status(urls[slot].white),
    black: status(urls[slot].black),
  })
  return { urls, primary: offers('primary'), secondary: offers('secondary') }
}

function offerReason(offer: LogoVariantOffer, hasLogo: boolean) {
  if (offer.enabled) return null
  if (!hasLogo) return 'Upload this logo first.'
  return offer.reason ?? 'Upload this logo first.'
}

function SizeControl({ id, slot, area, pair, natural, value, onChange, title }: {
  id: string
  slot: LogoSlot
  area: LogoWidthArea
  pair: boolean
  natural: LogoNaturalSize | null
  value: number | null
  onChange: (value: number | null) => void
  title: string
}) {
  const range = logoWidthRange(area, pair, natural)
  const auto = automaticLogoWidth(area, pair, natural)
  const [typed, setTyped] = useState<string | null>(null)
  const shown = value ?? auto
  const commit = (raw: string) => {
    setTyped(null)
    if (raw.trim() === '') return
    const number = Number(raw)
    if (Number.isFinite(number)) onChange(clampLogoWidth(number, area, pair, natural))
  }
  return (
    <div className="studio-width">
      <div className="studio-width__head">
        <label htmlFor={`${id}-range`}>{title}</label>
        <output htmlFor={`${id}-range ${id}-number`} className="studio-width__value" aria-live="polite">
          {value != null ? `${value} px` : auto != null ? `Automatic (${auto} px)` : 'Auto'}
        </output>
      </div>
      <div className="studio-width__inputs">
        <input
          id={`${id}-range`}
          type="range"
          min={range.min}
          max={range.max}
          step={1}
          value={Math.min(range.max, Math.max(range.min, shown ?? range.max))}
          aria-valuetext={value != null ? `${value} pixels` : 'Automatic size'}
          onChange={(event) => onChange(clampLogoWidth(Number(event.target.value), area, pair, natural))}
        />
        <input
          id={`${id}-number`}
          className="studio-width__number"
          type="number"
          inputMode="numeric"
          min={range.min}
          max={range.max}
          step={1}
          value={typed ?? (value != null ? String(value) : '')}
          placeholder={auto != null ? String(auto) : 'Auto'}
          aria-label={`${SLOT_LABEL[slot]} ${title} in pixels`}
          onChange={(event) => {
            const raw = event.target.value
            setTyped(raw)
            const number = Number(raw)
            if (raw.trim() !== '' && Number.isInteger(number) && number >= range.min && number <= range.max) onChange(number)
          }}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commit(event.currentTarget.value) } }}
        />
        <span className="studio-width__unit" aria-hidden="true">px</span>
      </div>
      {value != null ? <button type="button" className="studio-width__reset" onClick={() => { setTyped(null); onChange(null) }}>Use automatic size</button> : null}
    </div>
  )
}

function ColorRow({ slot, area, label, value, shownVariant, followsLogo1, offers, urls, background, uploading, onChange, onUpload, requireExplicit = false, fieldsetClass = 'studio-variants' }: {
  slot: LogoSlot
  area: string
  label: string | null
  value: DealerLogoVariant | null
  shownVariant: DealerLogoVariant | null
  followsLogo1: boolean
  offers: Record<DealerLogoVariant, LogoVariantOffer>
  urls: Record<DealerLogoVariant, string | null>
  background: string
  uploading: boolean
  onChange: (value: DealerLogoVariant) => void
  onUpload: (variant: DealerLogoVariant, event: ChangeEvent<HTMLInputElement>) => void
  /** Inner pages and the footer never pre-select a variant, including white. */
  requireExplicit?: boolean
  /** Homepage keeps studio-variants so existing logo tests find that fieldset. Other placements use their own class. */
  fieldsetClass?: string
}) {
  const name = `studio-${slot}-${area}-variant`
  const showing = value ?? shownVariant
  const light = background === '#ffffff' || isLightBrandColor(background)
  const warn = showing && ((showing === 'white' && light) || (showing === 'black' && !light))
    ? `${VARIANT_LABEL[showing]} may be hard to see on this ${light ? 'light' : 'dark'} background. This is only a tip; you can still save it.`
    : null
  const blocked = VARIANTS.map((variant) => ({ variant, reason: urls[variant] ? offerReason(offers[variant], true) : null })).find((item) => item.reason)
  const note = (showing ? offers[showing].note : undefined) ?? null
  return (
    <fieldset className={fieldsetClass} id={slot === 'primary' ? (area === 'hero' ? 'homepage-logo-selection' : area === 'header' ? 'pages-logo-selection' : `${area}-logo-selection`) : undefined} tabIndex={slot === 'primary' ? -1 : undefined}>
      <legend>{label ? `${label} color` : 'Color'}</legend>
      {slot === 'primary' ? <span className="studio-anchor" id={area === 'hero' ? 'pages-logo-selection' : 'homepage-logo-selection'} tabIndex={-1} /> : null}
      <div className="studio-variants__options">
        {VARIANTS.map((variant) => {
          const offer = offers[variant]
          const url = urls[variant]
          if (!url) {
            return (
              <div key={variant} className="studio-variant is-missing">
                <span className="studio-variant__swatch" aria-hidden="true"><span>—</span></span>
                <span className="studio-variant__label">{VARIANT_LABEL[variant]}</span>
                <label className="studio-variant__upload">
                  Upload
                  <input type="file" accept={LOGO_FILE_ACCEPT} aria-label={`Upload ${VARIANT_LABEL[variant]}`} hidden disabled={uploading} onChange={(event) => onUpload(variant, event)} />
                </label>
                <span className="studio-variant__hint">Upload this logo first.</span>
              </div>
            )
          }
          const selected = value === variant
          const reason = offerReason(offer, Boolean(url))
          return (
            <label key={variant} className={`studio-variant${selected ? ' is-selected' : ''}${offer.enabled ? '' : ' is-disabled'}`} title={reason ?? undefined} id={slot === 'primary' && variant !== 'original' ? `logo-${variant}` : undefined}>
              <input type="radio" name={name} value={variant} checked={selected} disabled={!offer.enabled} onChange={() => onChange(variant)} />
              <span className="studio-variant__swatch" style={{ background }} aria-hidden="true">{url && offer.enabled ? <img src={url} alt="" /> : <span>n/a</span>}</span>
              <span className="studio-variant__label">{VARIANT_LABEL[variant]}{selected ? ' ✓' : ''}</span>
            </label>
          )
        })}
      </div>
      {requireExplicit && value == null ? <p className="studio-note">No variant chosen. Pick Original, White, or Black. A missing file is not selected for you.</p> : null}
      {!requireExplicit && value == null && showing ? <p className="studio-note">Automatic: the website shows {VARIANT_LABEL[showing]}{followsLogo1 ? ' (follows Logo 1)' : ''}. Pick one to lock it in.</p> : null}
      {blocked ? <p className="studio-note">{VARIANT_LABEL[blocked.variant]} is not available: {blocked.reason}</p> : null}
      {warn ? <p className="studio-note studio-note--warn" role="note">{warn}</p> : null}
      {note ? <p className="studio-note" role="note">{note}</p> : null}
      {value != null && !offers[value].enabled ? <p className="studio-note">This saved choice&apos;s file is not available right now. It stays saved until you pick another.</p> : null}
    </fieldset>
  )
}

export function StudioLogoManager(props: Props) {
  const { dealer, draftDealer, choices, widths, widthsSupported, placement, logoChoice, fallback, uploading, actions, onChoice, onWidth } = props
  const { extensionsSupported, placementVariants, placementWidths, onPlacementVariant, onPlacementWidth } = props
  const offers = useVariantOffers(dealer)
  const files: Record<LogoSlot, boolean> = { primary: Boolean(dealer.logo_url), secondary: Boolean(dealer.logo_secondary_url) }
  const [natural, setNatural] = useState<Record<LogoSlot, LogoNaturalSize | null>>({ primary: null, secondary: null })
  const measure = (slot: LogoSlot) => (event: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: width, naturalHeight: height } = event.currentTarget
    setNatural((current) => (current[slot]?.width === width && current[slot]?.height === height ? current : { ...current, [slot]: { width, height } }))
  }
  const singleLogo = props.singleLogo === true
  const view = props.placementView ?? 'homepage'
  const placementTabs: Array<[LogoPreviewContext, string]> = [['homepage', 'Homepage'], ['inner', 'Inner pages'], ['footer', 'Footer']]
  const slots: LogoSlot[] = singleLogo ? ['primary'] : ['primary', 'secondary']
  const options = logoSelectionOptions(files, logoChoice).filter((option) => !singleLogo || option === 'primary')
  const selectedSlots: LogoSlot[] = logoChoice === 'both' ? ['primary', 'secondary'] : [logoChoice]
  const pair = logoChoice === 'both' && files.primary && files.secondary
  const urlFor: Record<LogoSlot, string | null> = { primary: dealer.logo_url ?? null, secondary: dealer.logo_secondary_url ?? null }
  const uploadFor = (slot: LogoSlot) => (slot === 'primary' ? actions.uploadPrimary : actions.uploadSecondary)
  const accept = LOGO_FILE_ACCEPT
  const libraryLabel = 'Choose from Media Library'

  const tileThumb = (slot: LogoSlot) => (
    <span className="studio-tile__thumb" style={{ background: areaBackground(draftDealer, placement) }}>
      {urlFor[slot] ? <img src={urlFor[slot] ?? ''} alt="" onLoad={measure(slot)} /> : null}
    </span>
  )

  return (
    <div className="studio-logos is-simple">
      <div className="studio-place-tabs" role="group" aria-label="Logo placement settings">
        {placementTabs.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => props.onPlacementView?.(id)}>{label}</button>
        ))}
      </div>

      {view === 'homepage' && fallback ? (
        <p className="studio-note studio-note--fallback" role="note" id="studio-logo-fallback">
          {fallback === 'both'
            ? 'Your website currently shows the logo in both the header and the hero. It is shown here as Header. Choose Header or Hero and save to change this placement.'
            : 'Your website currently shows no logo. It is shown here as Header. Choose Header or Hero and save to show the logo.'}
        </p>
      ) : null}

      {view === 'homepage' ? <LogoPlacementPicker value={placement} hasLogo={singleLogo || files.primary || files.secondary} onChange={props.onPlacement} /> : null}
      {view === 'homepage' && singleLogo && !files.primary ? <p className="studio-note" id="studio-builtin-logo-note">The website shows the built-in Home Guard logo. Upload a logo to replace it and choose its color and size.</p> : null}
      {view === 'homepage' && placement === 'hero' ? <p className="studio-note studio-note--after-cards" id="studio-hero-note">Inner pages have no hero, so they show no logo.</p> : null}

      {view === 'homepage' ? (
        <section className="studio-section" id="logo-original" aria-labelledby="studio-logo-choice-title">
          <h3 id="studio-logo-choice-title">Which logo shows</h3>
          <div className="studio-tiles" role="radiogroup" aria-labelledby="studio-logo-choice-title">
            {slots.map((slot) => files[slot] || (options.includes(slot) && (files.primary || files.secondary)) ? (
              <label key={slot} className={`studio-tile${logoChoice === slot ? ' is-selected' : ''}${files[slot] ? '' : ' is-disabled'}`}>
                <input type="radio" name="studio-logo-choice" value={slot} checked={logoChoice === slot} disabled={!files[slot] && logoChoice !== slot} onChange={() => props.onLogoChoice(slot)} />
                {tileThumb(slot)}
                <span className="studio-tile__label">{singleLogo ? 'Logo' : SLOT_LABEL[slot]}{logoChoice === slot ? ' ✓' : ''}</span>
              </label>
            ) : (
              <label key={slot} className="studio-tile studio-tile--add" id={slot === 'primary' ? undefined : 'logo-secondary'}>
                <input type="file" accept={accept} hidden onChange={uploadFor(slot)} />
                <span className="studio-tile__thumb studio-tile__thumb--add" aria-hidden="true">+</span>
                <span className="studio-tile__label">{slot === 'primary' ? 'Upload logo' : 'Add second logo'}</span>
              </label>
            ))}
            {options.includes('both') ? (
              <label className={`studio-tile${logoChoice === 'both' ? ' is-selected' : ''}`}>
                <input type="radio" name="studio-logo-choice" value="both" checked={logoChoice === 'both'} disabled={!logoChoiceAvailable('both', files) && logoChoice !== 'both'} onChange={() => props.onLogoChoice('both')} />
                <span className="studio-tile__thumb studio-tile__thumb--pair" style={{ background: areaBackground(draftDealer, placement) }}>
                  {urlFor.primary ? <img src={urlFor.primary} alt="" /> : null}
                  {urlFor.secondary ? <img src={urlFor.secondary} alt="" /> : null}
                </span>
                <span className="studio-tile__label">Logo 1 + 2{logoChoice === 'both' ? ' ✓' : ''}</span>
              </label>
            ) : null}
          </div>
          {slots.filter((slot) => !files[slot]).map((slot) => (
            <button key={slot} type="button" className="button button--outline studio-tile__library" onClick={() => actions.chooseFromLibrary(slot)}>
              {libraryLabel}{singleLogo || slots.length === 1 ? '' : slot === 'primary' ? ' for Logo 1' : ' for Logo 2'}
            </button>
          ))}
          {uploading ? <p className="studio-note" role="status">Working on your logo…</p> : null}
          {props.removalNotice ? <p className="studio-note" role="status">{props.removalNotice}</p> : null}
          {selectedSlots.map((slot) => {
            const key = choiceKey(slot, placement)
            const shown = effectiveLogo({ ...draftDealer, logo_display: 'dual' }, choices, slot, placement)
            const slotUrls = offers.urls[slot]
            const ready = Boolean(slotUrls.original || slotUrls.white || slotUrls.black)
            const homeKey = slot === 'primary' ? 'home1' as const : 'home2' as const
            const homeValue = extensionsSupported && placement === 'header' ? placementWidths[homeKey] : widths[key]
            const homeTitle = `${pair ? `${SLOT_LABEL[slot]} ` : ''}${placement === 'header' ? 'Header' : 'Hero'} width`
            return (
              <div key={slot} className="studio-slot" data-slot={slot}>
                {ready ? (
                  <>
                    <div className="studio-slot__head">
                      {pair ? <strong>{SLOT_LABEL[slot]}</strong> : <span />}
                      <div className="studio-slot__sources">
                        <label className="button button--outline studio-slot__replace">Replace logo<input type="file" accept={accept} hidden onChange={uploadFor(slot)} /></label>
                        <button type="button" className="button button--outline" onClick={() => actions.chooseFromLibrary(slot)}>{libraryLabel}</button>
                      </div>
                    </div>
                    <ColorRow
                      slot={slot}
                      area={placement}
                      label={pair ? SLOT_LABEL[slot] : null}
                      value={choices[key]}
                      shownVariant={shown.variant}
                      followsLogo1={shown.followsLogo1}
                      offers={offers[slot]}
                      urls={slotUrls}
                      background={areaBackground(draftDealer, placement)}
                      uploading={uploading}
                      onChange={(value) => onChoice(key, value)}
                      onUpload={(variant, event) => actions.uploadVariant(slot, variant, event)}
                    />
                    {widthsSupported ? (
                      <SizeControl id={`studio-${slot}-${placement}-width`} slot={slot} area={placement} pair={pair} natural={natural[slot]} title={homeTitle} value={homeValue} onChange={(value) => (extensionsSupported && placement === 'header' ? onPlacementWidth(homeKey, value) : onWidth(key, value))} />
                    ) : null}
                  </>
                ) : (
                  singleLogo ? null : <p className="studio-note">{slot === 'primary' ? 'Upload Logo 1 to choose its color and size.' : 'Add Logo 2 to choose its color and size.'}</p>
                )}
              </div>
            )
          })}
        </section>
      ) : null}

      {view === 'inner' ? (
        <section className="studio-section" aria-labelledby="studio-inner-title">
          <h3 id="studio-inner-title">Inner-page header</h3>
          {selectedSlots.map((slot) => {
            const slotUrls = offers.urls[slot]
            const ready = Boolean(slotUrls.original || slotUrls.white || slotUrls.black)
            const innerKey = slot === 'primary' ? 'inner1' as const : 'inner2' as const
            if (!ready) return <p key={slot} className="studio-note">{slot === 'primary' ? 'Upload a logo on Homepage first.' : 'Add Logo 2 on Homepage first.'}</p>
            return (
              <div key={slot} className="studio-slot" data-slot={slot}>
                <ColorRow
                  slot={slot}
                  area="inner"
                  fieldsetClass="studio-placement-variants"
                  label={pair ? `${SLOT_LABEL[slot]} inner-page header` : 'Inner-page header'}
                  value={slot === 'primary' ? placementVariants.inner1 : placementVariants.inner2}
                  shownVariant={null}
                  followsLogo1={false}
                  offers={offers[slot]}
                  urls={slotUrls}
                  background={areaBackground(draftDealer, 'header')}
                  uploading={uploading}
                  requireExplicit
                  onChange={(value) => onPlacementVariant(slot === 'primary' ? 'inner1' : 'inner2', value)}
                  onUpload={(variant, event) => actions.uploadVariant(slot, variant, event)}
                />
                {widthsSupported ? (
                  <SizeControl id={`studio-${slot}-inner-width`} slot={slot} area="header" pair={pair} natural={natural[slot]} title={`${pair ? `${SLOT_LABEL[slot]} ` : ''}Width`} value={placementWidths[innerKey]} onChange={(value) => onPlacementWidth(innerKey, value)} />
                ) : null}
              </div>
            )
          })}
          {extensionsSupported ? null : <p className="studio-note">Inner-page size previews here. It is stored after the database update is applied.</p>}
        </section>
      ) : null}

      {view === 'footer' ? (
        <section className="studio-section" aria-labelledby="studio-footer-title">
          <h3 id="studio-footer-title">{singleLogo ? 'Footer logo' : 'Dealer footer logo'}</h3>
          <p className="studio-note">{singleLogo ? 'This replaces the Home Guard mark in the footer.' : 'Your logo in the footer. The Home Guard mark under “provided by” stays and is separate.'}</p>
          {selectedSlots.map((slot) => {
            const slotUrls = offers.urls[slot]
            const ready = Boolean(slotUrls.original || slotUrls.white || slotUrls.black)
            const footerKey = slot === 'primary' ? 'footer1' as const : 'footer2' as const
            if (!ready) return <p key={slot} className="studio-note">{slot === 'primary' ? 'Upload a logo on Homepage first.' : 'Add Logo 2 on Homepage first.'}</p>
            return (
              <div key={slot} className="studio-slot" data-slot={slot}>
                <ColorRow
                  slot={slot}
                  area="footer"
                  fieldsetClass="studio-placement-variants"
                  label={pair ? SLOT_LABEL[slot] : null}
                  value={slot === 'primary' ? placementVariants.footer1 : placementVariants.footer2}
                  shownVariant={null}
                  followsLogo1={false}
                  offers={offers[slot]}
                  urls={slotUrls}
                  background={areaBackground(draftDealer, 'header')}
                  uploading={uploading}
                  requireExplicit
                  onChange={(value) => onPlacementVariant(slot === 'primary' ? 'footer1' : 'footer2', value)}
                  onUpload={(variant, event) => actions.uploadVariant(slot, variant, event)}
                />
                {widthsSupported ? (
                  <SizeControl id={`studio-${slot}-footer-width`} slot={slot} area="footer" pair={pair} natural={natural[slot]} title={`${pair ? `${SLOT_LABEL[slot]} ` : ''}Width`} value={placementWidths[footerKey]} onChange={(value) => onPlacementWidth(footerKey, value)} />
                ) : null}
              </div>
            )
          })}
          {extensionsSupported ? null : <p className="studio-note">Footer size previews here. It is stored after the database update is applied.</p>}
        </section>
      ) : null}

      {files.primary || files.secondary ? (
        <details className="studio-more studio-files">
          <summary><h3>Logo files</h3></summary>
          <p className="studio-note">Upload Original, White, and Black separately. Nothing is generated or recolored.</p>
          {slots.map((slot) => (
            <div key={slot} className="studio-uploads" aria-label={`${singleLogo ? 'Logo' : SLOT_LABEL[slot]} files`}>
              {!singleLogo ? <h4>{SLOT_LABEL[slot]}</h4> : null}
              {VARIANTS.map((variant) => {
                const url = offers.urls[slot][variant]
                const custom = variant === 'original'
                  ? Boolean(slot === 'primary' ? dealer.logo_url : dealer.logo_secondary_url)
                  : variant === 'white'
                    ? Boolean(slot === 'primary' ? dealer.logo_light_url : dealer.logo_secondary_light_url)
                    : Boolean(slot === 'primary' ? dealer.logo_black_url : dealer.logo_secondary_black_url)
                return (
                  <article key={variant} className="studio-upload">
                    <h4>{VARIANT_LABEL[variant]} Logo</h4>
                    <span className="studio-upload__preview">{url ? <img src={url} alt="" /> : <span>No file</span>}</span>
                    <p>{url ? (custom ? 'Uploaded' : 'Previously generated file kept') : 'Not uploaded'}</p>
                    <div className="studio-upload__actions">
                      <label className="button button--outline">{url ? 'Replace' : 'Upload'}
                        <input type="file" accept={accept} hidden disabled={uploading} aria-label={`${url ? 'Replace' : 'Upload'} ${VARIANT_LABEL[variant]} ${singleLogo ? 'logo' : SLOT_LABEL[slot]}`} onChange={(event) => actions.uploadVariant(slot, variant, event)} />
                      </label>
                      {custom ? <button type="button" className="button button--outline" onClick={() => actions.removeVariant(slot, variant)}>Remove</button> : null}
                    </div>
                  </article>
                )
              })}
            </div>
          ))}
          {slots.filter((slot) => files[slot]).map((slot) => (
            <div key={slot} className="studio-more__slot" data-slot={slot}>
              <strong>{SLOT_LABEL[slot]}</strong>
              <LogoFiles dealer={dealer} slot={slot} />
              {singleLogo ? null : <label className="studio-more__link">Link when clicked <span>optional</span>
                <input value={slot === 'primary' ? props.primaryLink : props.secondaryLink} onChange={(event) => (slot === 'primary' ? props.onPrimaryLink : props.onSecondaryLink)(event.target.value)} placeholder="https://example.com" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
              </label>}
              <div className="studio-more__actions">
                {slot === 'primary' && dealer.logo_source_url ? <button type="button" className="button button--outline" onClick={actions.restoreOriginal}>Restore Original</button> : null}
                <button type="button" className="button button--outline" onClick={slot === 'primary' ? actions.removePrimary : actions.removeSecondary}>{slot === 'primary' ? 'Remove logo' : 'Remove second logo'}</button>
              </div>
            </div>
          ))}
          {singleLogo ? null : <p className="studio-note">Marketing banners keep using Logo 1.</p>}
        </details>
      ) : null}
    </div>
  )
}
