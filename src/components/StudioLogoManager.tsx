import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent, type SyntheticEvent } from 'react'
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
import { logoSelectionOptions, type LogoPlacementChoice } from '../features/branding-studio/logoPlacement'
import { automaticLogoWidth, clampLogoWidth, logoWidthRange, type LogoNaturalSize, type LogoWidthArea } from '../utils/logoWidth'
import { LOGO_FILE_ACCEPT } from '../features/branding-studio/logoFileRules'
import { logoResolutionWarning } from '../features/branding-studio/logoResolution'
import type { LogoPreviewContext, PlacementVariants, PlacementWidths } from '../features/branding-studio/logoPlacements'
import { LogoPlacementPicker } from './LogoPlacementPicker'

export type LogoSettingsView = Exclude<LogoPreviewContext, 'footer'>

const VARIANTS: DealerLogoVariant[] = ['original', 'white', 'black']
const SLOT_LABEL: Record<LogoSlot, string> = { primary: 'Logo 1', secondary: 'Logo 2' }

export type StudioLogoActions = {
  uploadPrimary: (event: ChangeEvent<HTMLInputElement>) => void
  uploadSecondary: (event: ChangeEvent<HTMLInputElement>) => void
  uploadVariant: (slot: LogoSlot, variant: DealerLogoVariant, event: ChangeEvent<HTMLInputElement>) => void
  generateVariant: (slot: LogoSlot, variant: 'white' | 'black') => void
  removeVariant: (slot: LogoSlot, variant: DealerLogoVariant) => void
  removePrimary: () => void
  removeSecondary: () => void
  restoreOriginal: () => void
  chooseFromLibrary: (slot: LogoSlot) => void
}

type Props = {
  dealer: AdminDealer
  draftDealer: AdminDealer
  choices: LogoChoices
  widths: LogoWidths
  widthsSupported: boolean
  placement: LogoPlacementChoice
  logoChoice: Exclude<LogoLocationChoice, 'none'>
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
  extensionsSupported: boolean
  placementVariants: PlacementVariants
  placementWidths: PlacementWidths
  onPlacementVariant: (key: keyof PlacementVariants, value: DealerLogoVariant | null) => void
  onPlacementWidth: (key: keyof PlacementWidths, value: number | null) => void
  onPrimaryLink: (value: string) => void
  onSecondaryLink: (value: string) => void
  singleLogo?: boolean
  placementView?: LogoSettingsView
  onPlacementView?: (value: LogoSettingsView) => void
}

function variantStatus(opts: {
  url: string | null
  custom: boolean
  generated: boolean
  natural: LogoNaturalSize | null
}): string {
  if (!opts.url) return 'Missing'
  const size = opts.natural ? `${opts.natural.width} × ${opts.natural.height}` : null
  const kind = opts.custom ? 'Custom' : opts.generated ? 'Generated' : 'Ready'
  return size ? `${kind} · ${size}` : kind
}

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
        <button type="button" className="studio-width__reset" title="Use automatic size" aria-label="Use automatic size" onClick={() => { setTyped(null); onChange(null) }}>Auto</button>
      </div>
    </div>
  )
}

function stop(event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
}

function VariantRows({
  slot, area, value, shownVariant, followsLogo1, offers, urls, background, uploading, dealer, naturals, onMeasure, onChange, onUpload, onGenerate, requireExplicit = false, fieldsetClass = 'studio-variants',
}: {
  slot: LogoSlot
  area: string
  value: DealerLogoVariant | null
  shownVariant: DealerLogoVariant | null
  followsLogo1: boolean
  offers: Record<DealerLogoVariant, LogoVariantOffer>
  urls: Record<DealerLogoVariant, string | null>
  background: string
  uploading: boolean
  dealer: AdminDealer
  naturals: Record<string, LogoNaturalSize>
  onMeasure: (url: string, size: LogoNaturalSize) => void
  onChange: (value: DealerLogoVariant) => void
  onUpload: (variant: DealerLogoVariant, event: ChangeEvent<HTMLInputElement>) => void
  onGenerate: (variant: 'white' | 'black') => void
  requireExplicit?: boolean
  fieldsetClass?: string
}) {
  const name = `studio-${slot}-${area}-variant`
  const showing = value ?? shownVariant
  const light = background === '#ffffff' || isLightBrandColor(background)
  const warn = showing && ((showing === 'white' && light) || (showing === 'black' && !light))
    ? `${VARIANT_LABEL[showing]} may be hard to see on this ${light ? 'light' : 'dark'} background. This is only a tip; you can still save it.`
    : null
  const custom = {
    original: Boolean(slot === 'primary' ? dealer.logo_url : dealer.logo_secondary_url),
    white: Boolean(slot === 'primary' ? dealer.logo_light_url : dealer.logo_secondary_light_url),
    black: Boolean(slot === 'primary' ? dealer.logo_black_url : dealer.logo_secondary_black_url),
  }
  const generated = {
    original: false,
    white: Boolean(slot === 'primary' ? dealer.logo_generated_light_url : dealer.logo_secondary_generated_light_url) && !custom.white,
    black: Boolean(slot === 'primary' ? dealer.logo_generated_black_url : dealer.logo_secondary_generated_black_url) && !custom.black,
  }
  const originalReady = Boolean(urls.original)
  return (
    <fieldset className={fieldsetClass} data-slot={slot} id={slot === 'primary' ? (area === 'hero' ? 'homepage-logo-selection' : area === 'header' ? 'pages-logo-selection' : `${area}-logo-selection`) : undefined} tabIndex={slot === 'primary' ? -1 : undefined}>
      <legend className="studio-sr">Original, White, and Black</legend>
      {slot === 'primary' ? <span className="studio-anchor" id={area === 'hero' ? 'pages-logo-selection' : 'homepage-logo-selection'} tabIndex={-1} /> : null}
      <div className="studio-variant-rows">
        {VARIANTS.map((variant) => {
          const url = urls[variant]
          const selected = value === variant
          const offer = offers[variant]
          const reason = url ? offerReason(offer, true) : 'Upload this logo first.'
          const canSelect = Boolean(url) && offer.enabled
          const thumbClass = variant === 'white' ? 'is-dark' : 'is-light'
          const status = variantStatus({ url, custom: custom[variant], generated: generated[variant], natural: url ? naturals[url] ?? null : null })
          return (
            <div
              key={variant}
              className={`studio-variant-row${selected ? ' is-selected' : ''}${url ? '' : ' is-missing'}${canSelect ? '' : ' is-disabled'}`}
              id={slot === 'primary' && variant !== 'original' ? `logo-${variant}` : undefined}
            >
              <label className="studio-variant" title={reason ?? undefined}>
                <input
                  type="radio"
                  name={name}
                  value={variant}
                  checked={selected}
                  disabled={!canSelect}
                  onChange={() => onChange(variant)}
                />
                <span className={`studio-variant__thumb ${thumbClass}`} aria-hidden="true">
                  {url ? <img src={url} alt="" onLoad={(event: SyntheticEvent<HTMLImageElement>) => {
                    const image = event.currentTarget
                    onMeasure(url, { width: image.naturalWidth, height: image.naturalHeight })
                  }} /> : <span>—</span>}
                </span>
                <span className="studio-variant__meta">
                  <span className="studio-variant__label">{VARIANT_LABEL[variant]}{selected ? ' ✓' : ''}</span>
                  <span className="studio-variant__status">{status}</span>
                </span>
                {selected ? <span className="studio-variant__picked" aria-label="selected">Selected</span> : null}
              </label>
              <div className="studio-variant__actions">
                {variant !== 'original' ? (
                  <button
                    type="button"
                    className="studio-icon-btn"
                    title={url ? `Regenerate ${VARIANT_LABEL[variant]}` : `Generate ${VARIANT_LABEL[variant]}`}
                    aria-label={url ? `Regenerate ${VARIANT_LABEL[variant]}` : `Generate ${VARIANT_LABEL[variant]}`}
                    disabled={uploading || !originalReady}
                    onClick={(event) => { stop(event); onGenerate(variant) }}
                  >
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10a6 6 0 0 1 10.2-4.2L16 7.5V4h-1.5v2.1A7.5 7.5 0 1 0 17.5 10H16a6 6 0 1 1-12 0Z" /></svg>
                  </button>
                ) : null}
                <label
                  className="studio-icon-btn"
                  title={url ? `Replace ${VARIANT_LABEL[variant]}` : `Upload ${VARIANT_LABEL[variant]}`}
                  aria-label={variant === 'original' && url ? 'Replace Logo' : url ? `Replace ${VARIANT_LABEL[variant]}` : `Upload ${VARIANT_LABEL[variant]}`}
                  onClick={(event) => event.stopPropagation()}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9m0-9 3.2 3.2M10 3 6.8 6.2M4 13.5V16h12v-2.5" /></svg>
                  <input type="file" accept={LOGO_FILE_ACCEPT} hidden disabled={uploading} aria-label={`${url ? 'Replace' : 'Upload'} ${VARIANT_LABEL[variant]}`} onChange={(event) => onUpload(variant, event)} />
                </label>
              </div>
            </div>
          )
        })}
      </div>
      {requireExplicit && value == null ? <p className="studio-note">No variant chosen. Pick Original, White, or Black.</p> : null}
      {!requireExplicit && value == null && showing ? <p className="studio-note">Automatic: the website shows {VARIANT_LABEL[showing]}{followsLogo1 ? ' (follows Logo 1)' : ''}.</p> : null}
      {warn ? <p className="studio-note studio-note--warn" role="note">{warn}</p> : null}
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
  const [fileSizes, setFileSizes] = useState<Record<string, LogoNaturalSize>>({})
  const measure = (slot: LogoSlot) => (event: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: width, naturalHeight: height } = event.currentTarget
    setNatural((current) => (current[slot]?.width === width && current[slot]?.height === height ? current : { ...current, [slot]: { width, height } }))
  }
  const remember = (url: string, size: LogoNaturalSize) => {
    setFileSizes((current) => (current[url]?.width === size.width && current[url]?.height === size.height ? current : { ...current, [url]: size }))
    if (url === dealer.logo_url) setNatural((current) => (current.primary?.width === size.width ? current : { ...current, primary: size }))
    if (url === dealer.logo_secondary_url) setNatural((current) => (current.secondary?.width === size.width ? current : { ...current, secondary: size }))
  }
  const singleLogo = props.singleLogo === true
  const view = props.placementView ?? 'homepage'
  const placementTabs: Array<[LogoSettingsView, string]> = [['homepage', 'Homepage'], ['inner', 'Inner pages']]
  const options = logoSelectionOptions(files, logoChoice).filter((option) => !singleLogo || option === 'primary')
  const [inspectorChoice, setInspectorChoice] = useState(logoChoice)
  const syncedChoice = useRef(logoChoice)
  useEffect(() => {
    if (syncedChoice.current === logoChoice) return
    syncedChoice.current = logoChoice
    setInspectorChoice(logoChoice)
  }, [logoChoice])
  const selectedSlots: LogoSlot[] = inspectorChoice === 'both' ? ['primary', 'secondary'] : [inspectorChoice]
  const pair = inspectorChoice === 'both' && files.primary && files.secondary
  const urlFor: Record<LogoSlot, string | null> = { primary: dealer.logo_url ?? null, secondary: dealer.logo_secondary_url ?? null }
  const sourceWidth = (slot: LogoSlot) => {
    const source = slot === 'primary' ? dealer.logo_source_url ?? dealer.logo_url : dealer.logo_secondary_source_url ?? dealer.logo_secondary_url
    return (source && fileSizes[source]?.width) || natural[slot]?.width || null
  }

  return (
    <div className="studio-logos is-simple is-inspector" id="logo-original">
      <div className="studio-seg studio-place-tabs" role="group" aria-label="Logo placement settings">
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

      {!singleLogo ? (
        <label className="studio-logo-select">
          <span>Logo</span>
          <select
            name="studio-logo-choice"
            aria-label="Logo 1 or Logo 2"
            value={inspectorChoice}
            onChange={(event) => {
              const next = event.target.value as Exclude<LogoLocationChoice, 'none'>
              setInspectorChoice(next)
              props.onLogoChoice(next)
            }}
          >
            <option value="primary">Logo 1</option>
            <option value="secondary">Logo 2</option>
            {options.includes('both') || logoChoice === 'both' ? <option value="both">Logo 1 + 2</option> : null}
          </select>
        </label>
      ) : null}

      {view === 'homepage' ? <LogoPlacementPicker value={placement} hasLogo={singleLogo || files.primary || files.secondary} onChange={props.onPlacement} /> : null}
      {view === 'homepage' && singleLogo && !files.primary ? <p className="studio-note" id="studio-builtin-logo-note">The website shows the built-in Home Guard logo. Upload a logo to replace it and choose its color and size.</p> : null}
      {view === 'homepage' && placement === 'hero' ? <p className="studio-note" id="studio-hero-note">Inner pages have no hero, so they show no logo.</p> : null}

      {!singleLogo && !files.secondary && inspectorChoice !== 'secondary' && inspectorChoice !== 'both' ? (
        <div className="studio-slot" data-slot="secondary" id="logo-secondary">
          <label className="button button--outline studio-slot__replace">
            Add second logo
            <input type="file" accept={LOGO_FILE_ACCEPT} hidden onChange={actions.uploadSecondary} />
          </label>
        </div>
      ) : null}

      {selectedSlots.map((slot) => {
        const slotUrls = offers.urls[slot]
        const ready = Boolean(slotUrls.original || slotUrls.white || slotUrls.black)
        const homeKey = slot === 'primary' ? 'home1' as const : 'home2' as const
        const innerKey = slot === 'primary' ? 'inner1' as const : 'inner2' as const
        const key = choiceKey(slot, placement)
        const shown = effectiveLogo({ ...draftDealer, logo_display: 'dual' }, choices, slot, placement)
        const homeValue = extensionsSupported && placement === 'header' ? placementWidths[homeKey] : widths[key]
        const displayWidth = view === 'inner' ? placementWidths[innerKey] : homeValue
        const warning = logoResolutionWarning(sourceWidth(slot), displayWidth)
        if (!ready) {
          return (
            <div key={slot} className="studio-slot" data-slot={slot} id={slot === 'secondary' ? 'logo-secondary' : undefined}>
              <label className="button button--outline studio-slot__replace">
                {slot === 'primary' ? 'Upload logo' : 'Add second logo'}
                <input type="file" accept={LOGO_FILE_ACCEPT} hidden onChange={slot === 'primary' ? actions.uploadPrimary : actions.uploadSecondary} />
              </label>
              <button type="button" className="button button--outline" onClick={() => actions.chooseFromLibrary(slot)}>Choose from Media Library</button>
            </div>
          )
        }
        return (
          <div key={slot} className="studio-slot" data-slot={slot}>
            {pair ? <p className="studio-slot__name">{SLOT_LABEL[slot]}</p> : null}
            {urlFor[slot] ? <img className="studio-sr" src={urlFor[slot] ?? ''} alt="" onLoad={measure(slot)} /> : null}
            {view === 'homepage' ? (
              <VariantRows
                slot={slot}
                area={placement}
                value={choices[key]}
                shownVariant={shown.variant}
                followsLogo1={shown.followsLogo1}
                offers={offers[slot]}
                urls={slotUrls}
                background={areaBackground(draftDealer, placement)}
                uploading={uploading}
                dealer={dealer}
                naturals={fileSizes}
                onMeasure={remember}
                onChange={(value) => onChoice(key, value)}
                onUpload={(variant, event) => actions.uploadVariant(slot, variant, event)}
                onGenerate={(variant) => actions.generateVariant(slot, variant)}
              />
            ) : (
              <VariantRows
                slot={slot}
                area="inner"
                fieldsetClass="studio-placement-variants"
                value={slot === 'primary' ? placementVariants.inner1 : placementVariants.inner2}
                shownVariant={null}
                followsLogo1={false}
                offers={offers[slot]}
                urls={slotUrls}
                background={areaBackground(draftDealer, 'header')}
                uploading={uploading}
                dealer={dealer}
                naturals={fileSizes}
                onMeasure={remember}
                requireExplicit
                onChange={(value) => onPlacementVariant(slot === 'primary' ? 'inner1' : 'inner2', value)}
                onUpload={(variant, event) => actions.uploadVariant(slot, variant, event)}
                onGenerate={(variant) => actions.generateVariant(slot, variant)}
              />
            )}
            {warning ? <p className="studio-note studio-note--warn" role="note">{warning}</p> : null}
            {widthsSupported ? (
              view === 'homepage' ? (
                <SizeControl id={`studio-${slot}-${placement}-width`} slot={slot} area={placement} pair={pair} natural={natural[slot]} title="Logo width" value={homeValue} onChange={(value) => (extensionsSupported && placement === 'header' ? onPlacementWidth(homeKey, value) : onWidth(key, value))} />
              ) : (
                <SizeControl id={`studio-${slot}-inner-width`} slot={slot} area="header" pair={pair} natural={natural[slot]} title="Logo width" value={placementWidths[innerKey]} onChange={(value) => onPlacementWidth(innerKey, value)} />
              )
            ) : null}
            <div className="studio-slot__tools">
              <button type="button" className="studio-text-btn" onClick={() => actions.chooseFromLibrary(slot)}>Choose from Media Library</button>
              {slot === 'primary' && dealer.logo_source_url ? <button type="button" className="studio-text-btn" onClick={actions.restoreOriginal}>Restore Original</button> : null}
              <button type="button" className="studio-text-btn" onClick={slot === 'primary' ? actions.removePrimary : actions.removeSecondary}>{slot === 'primary' ? 'Remove logo' : 'Remove second logo'}</button>
            </div>
            {singleLogo ? null : (
              <label className="studio-logo-link">Link
                <input value={slot === 'primary' ? props.primaryLink : props.secondaryLink} onChange={(event) => (slot === 'primary' ? props.onPrimaryLink : props.onSecondaryLink)(event.target.value)} placeholder="https://example.com" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
              </label>
            )}
          </div>
        )
      })}
      {dealer.logo_source_url && dealer.logo_source_url !== dealer.logo_url ? <img className="studio-sr" src={dealer.logo_source_url} alt="" onLoad={(event) => remember(dealer.logo_source_url!, { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} /> : null}
      {dealer.logo_secondary_source_url && dealer.logo_secondary_source_url !== dealer.logo_secondary_url ? <img className="studio-sr" src={dealer.logo_secondary_source_url} alt="" onLoad={(event) => remember(dealer.logo_secondary_source_url!, { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} /> : null}
      {singleLogo ? null : <p className="studio-note">Marketing banners keep using Logo 1.</p>}
      {uploading ? <p className="studio-note" role="status">Working on your logo…</p> : null}
      {props.removalNotice ? <p className="studio-note" role="status">{props.removalNotice}</p> : null}
      {extensionsSupported || view !== 'inner' ? null : <p className="studio-note">Inner-page size previews here. It is stored after the database update is applied.</p>}
    </div>
  )
}
