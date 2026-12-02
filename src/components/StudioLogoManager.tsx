import { useEffect, useState, type ChangeEvent, type ReactNode, type SyntheticEvent } from 'react'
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
  type DealerLogoDisplay,
  type DealerLogoVariant,
  type LogoInkStatus,
  type LogoVariantOffer,
} from '../utils/dealerLogoVariants'
import {
  VARIANT_LABEL,
  areaBackground,
  choiceKey,
  effectiveLogo,
  logoLocationSummary,
  slotChoicesChanged,
  slotWidthsChanged,
  type HomepageSpot,
  type LogoArea,
  type LogoChoiceKey,
  type LogoChoices,
  type LogoSlot,
  type LogoWidths,
  LOCATION_CHOICE_LABEL,
} from '../features/branding-studio/logoChoices'
import { LOGO_LOCATION_CHOICES, choiceSlots, type LogoLocationChoice, type LogoLocationChoices } from '../utils/logoLocations'
import { automaticLogoWidth, clampLogoWidth, logoWidthRange, type LogoNaturalSize } from '../utils/logoWidth'
import { LogoFileStatus, type LogoFileStatusState } from './LogoFileStatus'
import { LogoPlacementPicker } from './LogoPlacementPicker'
import { placementAreas, type LogoPlacementChoice } from '../features/branding-studio/logoPlacement'

const VARIANTS: DealerLogoVariant[] = ['original', 'white', 'black']

export type StudioLogoActions = {
  uploadPrimary: (event: ChangeEvent<HTMLInputElement>) => void
  uploadSecondary: (event: ChangeEvent<HTMLInputElement>) => void
  generatePrimary: (tone: 'white' | 'black') => void
  generateSecondary: (tone: 'white' | 'black') => void
  removePrimary: () => void
  removeSecondary: () => void
  removeCustomWhite: () => void
  restoreOriginal: () => void
}

type Props = {
  /** Saved dealer record (files, saved choices). */
  dealer: AdminDealer
  /** Dealer with every unsaved draft applied, used for backgrounds and the location summary. */
  draftDealer: AdminDealer
  choices: LogoChoices
  savedChoices: LogoChoices
  widths: LogoWidths
  savedWidths: LogoWidths
  /** False until the logo width and choice columns exist. Until then the old spot and Logo 2 display controls stay. */
  widthsSupported: boolean
  /** Which logo the Header and the Hero show (Logo 1, Logo 2, both, none). Used once widthsSupported. */
  locations: LogoLocationChoices
  savedLocations: LogoLocationChoices
  spot: HomepageSpot
  savedSpot: HomepageSpot
  display: DealerLogoDisplay
  savedDisplay: DealerLogoDisplay
  primaryLink: string
  secondaryLink: string
  primaryLinkDirty: boolean
  secondaryLinkDirty: boolean
  uploading: boolean
  removalNotice: string
  actions: StudioLogoActions
  onChoice: (key: LogoChoiceKey, value: DealerLogoVariant | null) => void
  onWidth: (key: LogoChoiceKey, value: number | null) => void
  onSpot: (spot: HomepageSpot) => void
  onLocation: (area: LogoArea, choice: LogoLocationChoice) => void
  /** "Where should your logo appear?" (derived from the Header and Hero choices). Used once widthsSupported. */
  placement: LogoPlacementChoice
  savedPlacement: LogoPlacementChoice
  onPlacement: (placement: LogoPlacementChoice) => void
  /** Header/Hero last edited: the preview scrolls to show it. */
  onFocusArea?: (area: LogoArea) => void
  onDisplay: (display: DealerLogoDisplay) => void
  onPrimaryLink: (value: string) => void
  onSecondaryLink: (value: string) => void
}

function fileName(url: string | null | undefined) {
  if (!url) return ''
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

function offerReason(variant: DealerLogoVariant, offer: LogoVariantOffer, hasLogo: boolean) {
  if (offer.enabled) return null
  if (!hasLogo) return 'Upload this logo first.'
  if (variant === 'original') return offer.reason
  return `Choose Generate ${VARIANT_LABEL[variant]} first.`
}

function WidthControl({
  id,
  area,
  pair,
  natural,
  value,
  supported,
  disabled,
  onChange,
}: {
  id: string
  area: LogoArea
  pair: boolean
  natural: LogoNaturalSize | null
  value: number | null
  supported: boolean
  disabled: boolean
  onChange: (value: number | null) => void
}) {
  const range = logoWidthRange(area, pair, natural)
  const auto = automaticLogoWidth(area, pair, natural)
  const [typed, setTyped] = useState<string | null>(null)
  const place = area === 'header' ? 'header' : 'hero'
  const off = disabled || !supported
  const shown = value ?? auto
  const commit = (raw: string) => {
    setTyped(null)
    if (raw.trim() === '') return
    const number = Number(raw)
    if (Number.isFinite(number)) onChange(clampLogoWidth(number, area, pair, natural))
  }
  return (
    <div className={`studio-width${off ? ' is-disabled' : ''}`}>
      <div className="studio-width__head">
        <label htmlFor={`${id}-range`}>Logo width</label>
        <output htmlFor={`${id}-range ${id}-number`} className="studio-width__value" aria-live="polite">
          {value != null ? `${value} px` : auto != null ? `Automatic (${auto} px)` : 'Automatic'}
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
          disabled={off}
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
          disabled={off}
          aria-label={`Logo width in the ${place}, in pixels`}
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
      {!supported ? (
        <p className="studio-width__hint">Logo width turns on after the website update is installed. Your logo keeps its current size.</p>
      ) : (
        <p className="studio-width__hint">
          {range.min}–{range.max} px fits the {place}. The logo keeps its shape, never gets taller than the {place}, and shrinks to fit phones.
          {value != null ? <> <button type="button" className="studio-width__reset" disabled={off} onClick={() => { setTyped(null); onChange(null) }}>Use automatic size</button></> : null}
        </p>
      )}
    </div>
  )
}

function VariantPicker({
  slot,
  area,
  legend,
  hint,
  value,
  shownVariant,
  automatic,
  followsLogo1,
  offers,
  urls,
  background,
  hasLogo,
  disabled,
  onChange,
  onFollow,
  hideMissing = false,
  children,
}: {
  slot: LogoSlot
  area: LogoArea
  legend: string
  hint: string
  value: DealerLogoVariant | null
  shownVariant: DealerLogoVariant | null
  automatic: boolean
  followsLogo1: boolean
  offers: Record<DealerLogoVariant, LogoVariantOffer>
  urls: Record<DealerLogoVariant, string | null>
  background: string
  hasLogo: boolean
  disabled: boolean
  onChange: (value: DealerLogoVariant) => void
  onFollow?: () => void
  /** Leave out variations whose file does not exist yet (unless one is the saved choice). */
  hideMissing?: boolean
  children?: ReactNode
}) {
  const name = `studio-${slot}-${area}-variant`
  const shownVariants = hideMissing && hasLogo ? VARIANTS.filter((variant) => urls[variant] || value === variant) : VARIANTS
  const missing = VARIANTS.filter((variant) => !shownVariants.includes(variant))
  return (
    <fieldset className="studio-variants" disabled={disabled}>
      <legend>{legend}</legend>
      <p className="studio-variants__hint">{hint}</p>
      <div className="studio-variants__options" data-count={shownVariants.length}>
        {shownVariants.map((variant) => {
          const offer = offers[variant]
          const reason = offerReason(variant, offer, hasLogo)
          const url = urls[variant]
          const selected = value === variant
          const reasonId = `${name}-${variant}-reason`
          return (
            <label key={variant} className={`studio-variant${selected ? ' is-selected' : ''}${offer.enabled ? '' : ' is-disabled'}`}>
              <input
                type="radio"
                name={name}
                value={variant}
                checked={selected}
                disabled={!offer.enabled}
                aria-describedby={reason ? reasonId : undefined}
                onChange={() => onChange(variant)}
              />
              <span className="studio-variant__swatch" style={{ background }} aria-hidden="true">
                {url && offer.enabled ? <img src={url} alt="" /> : <span>Not available</span>}
              </span>
              <span className="studio-variant__label">{VARIANT_LABEL[variant]}</span>
              {reason ? <span id={reasonId} className="studio-variant__reason">{reason}</span> : null}
              {!value && shownVariant === variant ? <span className="studio-variant__auto">Showing now</span> : null}
            </label>
          )
        })}
      </div>
      {missing.length ? (
        <p className="studio-variants__note">{missing.map((variant) => VARIANT_LABEL[variant]).join(' and ')} {missing.length > 1 ? 'appear' : 'appears'} here after you generate {missing.length > 1 ? 'them' : 'it'} under Logo files.</p>
      ) : null}
      {value == null && slot === 'primary' && hasLogo ? (
        <p className="studio-variants__note">
          {automatic && shownVariant
            ? `Not chosen yet, so the website picks automatically and shows ${VARIANT_LABEL[shownVariant]} here now. Choose one to lock it in.`
            : 'Not chosen yet. Choose one to lock it in.'}
        </p>
      ) : null}
      {value == null && slot === 'secondary' && followsLogo1 && hasLogo ? (
        <p className="studio-variants__note">Not chosen yet, so Logo 2 follows Logo 1{shownVariant ? ` and shows ${VARIANT_LABEL[shownVariant]} here now` : ''}.</p>
      ) : null}
      {(() => {
        const showing = value ?? shownVariant
        if (!showing || showing === 'original') return null
        const light = background === '#ffffff' || isLightBrandColor(background)
        if ((showing === 'white' && light) || (showing === 'black' && !light)) {
          return <p className="studio-variants__note studio-variants__note--warn" role="note">{VARIANT_LABEL[showing]} may be hard to see on this {light ? 'light' : 'dark'} background. This is only a tip: your choice stays as picked and you can still save it.</p>
        }
        return null
      })()}
      {(() => {
        const showing = value ?? shownVariant
        const note = showing ? offers[showing].note : undefined
        return note ? <p className="studio-variants__note" role="note">{note}</p> : null
      })()}
      {value != null && !offers[value].enabled ? (
        <p className="studio-variants__note">This saved choice&apos;s file is not available right now. It stays saved until you pick another.</p>
      ) : null}
      {slot === 'secondary' && value != null && onFollow ? (
        <button type="button" className="studio-variants__follow" onClick={onFollow}>Match Logo 1 instead</button>
      ) : null}
      {children}
    </fieldset>
  )
}

function SaveState({ dirty }: { dirty: boolean }) {
  return dirty
    ? <span className="studio-logo__status studio-logo__status--unsaved" role="status">Unsaved changes</span>
    : <span className="studio-logo__status studio-logo__status--saved" role="status"><span aria-hidden="true">✓ </span>Up to date</span>
}

export function StudioLogoManager(props: Props) {
  const { dealer, draftDealer, choices, savedChoices, widths, savedWidths, widthsSupported, spot, savedSpot, display, savedDisplay, uploading, actions, onChoice, onWidth } = props
  const offers = useVariantOffers(dealer)
  const dual = display === 'dual'
  const pair = dual && Boolean(dealer.logo_url) && Boolean(dealer.logo_secondary_url)
  const [natural, setNatural] = useState<Record<LogoSlot, LogoNaturalSize | null>>({ primary: null, secondary: null })
  const size = {
    primary: natural.primary ? `${natural.primary.width} × ${natural.primary.height}` : '',
    secondary: natural.secondary ? `${natural.secondary.width} × ${natural.secondary.height}` : '',
  }
  const measure = (slot: LogoSlot) => (event: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: width, naturalHeight: height } = event.currentTarget
    setNatural((current) => (current[slot]?.width === width && current[slot]?.height === height ? current : { ...current, [slot]: { width, height } }))
  }
  const hints: Record<LogoArea, string> = {
    header: spot === 'header'
      ? 'Homepage header and the top bar of every other page.'
      : 'Top bar on every other page.',
    hero: spot === 'hero'
      ? 'Homepage hero, above the main headline.'
      : 'Not shown now. Used when the spot is Hero.',
  }

  const pickers = (slot: LogoSlot, hasLogo: boolean, disabled: boolean) => (['header', 'hero'] as const).map((area) => {
    const key = choiceKey(slot, area)
    const shown = effectiveLogo({ ...draftDealer, logo_display: display }, choices, slot, area)
    return (
      <VariantPicker
        key={area}
        slot={slot}
        area={area}
        legend={area === 'header' ? 'In the header' : 'In the hero'}
        hint={hints[area]}
        value={choices[key]}
        shownVariant={shown.variant}
        automatic={shown.automatic}
        followsLogo1={shown.followsLogo1}
        offers={offers[slot]}
        urls={offers.urls[slot]}
        background={areaBackground(draftDealer, area)}
        hasLogo={hasLogo}
        disabled={disabled}
        onChange={(value) => onChoice(key, value)}
        onFollow={slot === 'secondary' ? () => onChoice(key, null) : undefined}
      >
        <WidthControl
          id={`studio-${slot}-${area}-width`}
          area={area}
          pair={pair}
          natural={natural[slot]}
          value={widths[key]}
          supported={widthsSupported}
          disabled={disabled || !hasLogo}
          onChange={(value) => onWidth(key, value)}
        />
      </VariantPicker>
    )
  })

  // Once the choice columns exist, the Header and the Hero each pick their own logo below the logo files, and
  // the old "homepage spot" and "show Logo 2" controls go away. Until then the Studio works exactly as before.
  const pickLocations = widthsSupported
  const files: Record<LogoSlot, boolean> = { primary: Boolean(dealer.logo_url), secondary: Boolean(dealer.logo_secondary_url) }
  const choiceAvailable = (value: LogoLocationChoice) => value === 'none' || (value === 'both' ? files.primary && files.secondary : files[value])
  const choiceReason = (value: LogoLocationChoice) => {
    if (choiceAvailable(value)) return null
    if (value === 'both') return 'Needs Logo 1 and Logo 2.'
    return value === 'primary' ? 'Upload Logo 1 first.' : 'Add Logo 2 first.'
  }
  const locationDirty = (area: LogoArea) => props.locations[area] !== props.savedLocations[area]
    || choiceSlots(props.locations[area]).some((slot) => choices[choiceKey(slot, area)] !== savedChoices[choiceKey(slot, area)] || widths[choiceKey(slot, area)] !== savedWidths[choiceKey(slot, area)])
  const locationHints: Record<LogoArea, string> = {
    header: 'The navigation bar at the top of every page.',
    hero: 'The homepage introduction, above the main headline. Only the homepage has a hero.',
  }

  const locationSection = (area: LogoArea) => {
    const choice = props.locations[area]
    const title = area === 'header' ? 'Header logo settings' : 'Hero logo settings'
    const pairHere = choice === 'both' && files.primary && files.secondary
    // Only logos that exist are offered (a saved choice whose file went missing stays visible so it can be changed).
    const options = LOGO_LOCATION_CHOICES.filter((value) => value !== 'none' && (choiceAvailable(value) || choice === value))
    const otherArea: LogoArea = area === 'header' ? 'hero' : 'header'
    const overlap = area === 'header' && choiceSlots(props.locations.hero).some((slot) => choiceSlots(choice).includes(slot))
    return (
      <section
        key={area}
        className="studio-logo studio-location"
        id={`studio-location-${area}`}
        data-area={area}
        aria-labelledby={`studio-location-${area}-title`}
        onFocusCapture={() => props.onFocusArea?.(area)}
        onPointerDownCapture={() => props.onFocusArea?.(area)}
      >
        <div className="studio-logo__title">
          <h3 id={`studio-location-${area}-title`}>{title}</h3>
          <SaveState dirty={locationDirty(area)} />
        </div>
        <p className="studio-logo__hint">{locationHints[area]}</p>
        {options.length > 1 ? (
          <fieldset className="studio-location__choice">
            <legend>Which logo</legend>
            <div className="studio-segment-group" data-count={options.length} role="radiogroup" aria-label={`Logo in the ${area}`}>
              {options.map((value) => {
                const reason = choiceReason(value)
                return (
                  <label key={value} className={`studio-segment-option${choice === value ? ' is-selected' : ''}${reason ? ' is-disabled' : ''}`}>
                    <input type="radio" name={`studio-location-${area}`} value={value} checked={choice === value} disabled={Boolean(reason)} onChange={() => props.onLocation(area, value)} />
                    <span><strong>{LOCATION_CHOICE_LABEL[value]}</strong>{reason ? <small>{reason}</small> : null}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        ) : (
          <p className="studio-location__single">Shows <strong>{LOCATION_CHOICE_LABEL[choice]}</strong>.{files.secondary ? '' : ' Add a second logo under Logo files to choose between logos.'}</p>
        )}
        {!choiceAvailable(choice) ? (
          <p className="studio-variants__note" role="note">This saved choice&apos;s logo file is missing, so nothing shows here. It stays saved until you pick another.</p>
        ) : null}
        {overlap ? (
          <p className="studio-variants__note" role="note">On the homepage, a logo the hero already shows is not repeated in the header. Every other page shows it in the header.</p>
        ) : null}
        {area === 'hero' && props.locations.header === 'none' ? (
          <p className="studio-variants__note" role="note">Other pages have no hero, so they show no logo. Choose Both to also keep it in the header.</p>
        ) : null}
        <div className="studio-logo__pickers">
          {choiceSlots(choice).filter((slot) => files[slot]).map((slot) => {
            const key = choiceKey(slot, area)
            const shown = effectiveLogo({ ...draftDealer, logo_display: 'dual' }, choices, slot, area)
            return (
              <VariantPicker
                key={slot}
                slot={slot}
                area={area}
                legend={`${slot === 'primary' ? 'Logo 1' : 'Logo 2'} color`}
                hint={`Original, White or Black. Changing the ${area} never changes the ${otherArea}.`}
                value={choices[key]}
                shownVariant={shown.variant}
                automatic={shown.automatic}
                followsLogo1={shown.followsLogo1}
                offers={offers[slot]}
                urls={offers.urls[slot]}
                background={areaBackground(draftDealer, area)}
                hasLogo={files[slot]}
                disabled={false}
                hideMissing
                onChange={(value) => onChoice(key, value)}
                onFollow={slot === 'secondary' ? () => onChoice(key, null) : undefined}
              >
                <WidthControl
                  id={`studio-${slot}-${area}-width`}
                  area={area}
                  pair={pairHere}
                  natural={natural[slot]}
                  value={widths[key]}
                  supported={widthsSupported}
                  disabled={!files[slot]}
                  onChange={(value) => onWidth(key, value)}
                />
              </VariantPicker>
            )
          })}
        </div>
      </section>
    )
  }

  const primaryDirty = pickLocations
    ? props.primaryLinkDirty
    : slotChoicesChanged('primary', savedChoices, choices) || slotWidthsChanged('primary', savedWidths, widths) || props.primaryLinkDirty
  const secondaryDirty = pickLocations
    ? props.secondaryLinkDirty
    : (dual && (slotChoicesChanged('secondary', savedChoices, choices) || slotWidthsChanged('secondary', savedWidths, widths))) || display !== savedDisplay || props.secondaryLinkDirty

  return (
    <div className={`studio-logos${pickLocations ? ' is-placement-first' : ''}`}>
      {pickLocations ? <>
        <LogoPlacementPicker value={props.placement} saved={props.savedPlacement} hasLogo={files.primary || files.secondary} onChange={props.onPlacement} />
        {props.placement === 'none' ? (
          <div className="studio-placement__hidden" role="note" id="studio-logo-hidden">
            <strong>Your logos will be hidden, not deleted.</strong>
            <p>The website shows no logo in the Header or the Hero. Your logo files stay saved below, with their colors and sizes, so you can show them again any time by choosing Header, Hero or Both.</p>
          </div>
        ) : (
          <div className="studio-placement__settings" data-placement={props.placement}>
            {placementAreas(props.placement).map((area) => locationSection(area))}
          </div>
        )}
        <div className="studio-logos__files-head">
          <h3>Logo files</h3>
          <p className="studio-logo__hint">Upload, replace or generate White and Black versions. Files save right away.</p>
        </div>
      </> : (
        <section className="studio-logos__intro" aria-labelledby="studio-logos-how">
          <h3 id="studio-logos-how">How logo choices work</h3>
          <p><strong>Header</strong>: the bar across the top of every page. <strong>Hero</strong>: the big area above the homepage headline. Each logo gets its own color and width in each one, and moving the logo never changes them.</p>
        </section>
      )}

      <article className="studio-logo studio-logo--slot" id="logo-original" aria-labelledby="studio-logo-1-title">
        <div className="studio-logo__title">
          <h3 id="studio-logo-1-title">Logo 1 <span className="studio-logo__role">Main logo</span></h3>
          <SaveState dirty={primaryDirty} />
        </div>
        {dealer.logo_url ? (
          <div className="studio-logo__row">
            <div className="studio-logo__thumb"><img src={dealer.logo_url} alt="" onLoad={measure('primary')} /></div>
            <div className="studio-logo__actions">
              <label className="button button--outline">Replace Logo<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={actions.uploadPrimary} /></label>
              <span id="logo-white"><button type="button" className="button button--outline" disabled={uploading} onClick={() => actions.generatePrimary('white')}>Generate White</button></span>
              <span id="logo-black"><button type="button" className="button button--outline" disabled={uploading} onClick={() => actions.generatePrimary('black')}>Generate Black</button></span>
            </div>
          </div>
        ) : (
          <div className="studio-logo__empty">
            <p className="studio-logo__hint">No logo yet. Upload a logo first to unlock White, Black, and the color choices.</p>
            <label className="button button--outline">Upload Original<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={actions.uploadPrimary} /></label>
            <span id="logo-white"><button type="button" className="button button--outline" disabled title="Upload a logo first">Generate White</button></span>
            <span id="logo-black"><button type="button" className="button button--outline" disabled title="Upload a logo first">Generate Black</button></span>
          </div>
        )}
        <ul className="studio-logo__files" aria-label="Logo 1 files">
          <li><span className="studio-logo__kind">Original</span>{dealer.logo_url ? <LogoFileStatus state="saved" name={fileName(dealer.logo_url)} detail={size.primary} /> : <LogoFileStatus state="unavailable" />}</li>
          <li><span className="studio-logo__kind">White</span><LogoFileStatus {...variantFile(dealer.logo_light_url, dealer.logo_generated_light_url, dealer.logo_generated_light_usable)} /></li>
          <li><span className="studio-logo__kind">Black</span><LogoFileStatus {...variantFile(dealer.logo_black_url, dealer.logo_generated_black_url, dealer.logo_generated_black_usable)} /></li>
        </ul>
        {pickLocations ? null : <section className="studio-logos__spot" id="homepage-logo-selection" tabIndex={-1} aria-labelledby="studio-logos-spot">
          <div className="studio-logo__title">
            <h4 id="studio-logos-spot">Homepage logo spot</h4>
            <SaveState dirty={spot !== savedSpot} />
          </div>
          <p className="studio-logo__hint">Where the homepage shows your logo. Logo 2 sits next to it. Other pages always show it in the header.</p>
          <div className="studio-segment-group" role="radiogroup" aria-label="Homepage logo spot">
            {(['header', 'hero'] as const).map((value) => (
              <label key={value} className={`studio-segment-option${spot === value ? ' is-selected' : ''}`}>
                <input type="radio" name="studio-homepage-spot" value={value} checked={spot === value} onChange={() => props.onSpot(value)} />
                <span><strong>{value === 'header' ? 'Header' : 'Hero'}</strong><small>{value === 'header' ? 'Top bar of the homepage' : 'Above the main headline'}</small></span>
              </label>
            ))}
          </div>
        </section>}
        {pickLocations ? null : <div className="studio-logo__pickers" id="pages-logo-selection" tabIndex={-1}>{pickers('primary', Boolean(dealer.logo_url), false)}</div>}
        <label className="studio-logo__link"><span className="studio-logo__link-label">Link when clicked <span>optional</span></span><input value={props.primaryLink} onChange={(event) => props.onPrimaryLink(event.target.value)} placeholder="https://example.com" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
        {dealer.logo_url ? (
          <details className="studio-logo__more">
            <summary>More file options</summary>
            <div className="studio-logo__more-actions">
              {dealer.logo_source_url ? <button type="button" className="button button--outline" onClick={actions.restoreOriginal}>Restore Original</button> : null}
              {dealer.logo_light_url ? <button type="button" className="button button--outline" onClick={actions.removeCustomWhite}>Remove Custom White</button> : null}
              <button type="button" className="button button--outline" onClick={actions.removePrimary}>Remove logo</button>
            </div>
          </details>
        ) : null}
        {props.removalNotice ? <p role="status" className="studio-logo__hint">{props.removalNotice}</p> : null}
      </article>

      <article className="studio-logo studio-logo--slot" id="logo-secondary" aria-labelledby="studio-logo-2-title">
        <div className="studio-logo__title">
          <h3 id="studio-logo-2-title">Logo 2 <span className="studio-logo__role">Optional partner logo</span></h3>
          <SaveState dirty={secondaryDirty} />
        </div>
        {pickLocations ? null : <>
        <div className="studio-segment-group" role="radiogroup" aria-label="Show Logo 2">
          {(['dual', 'single'] as const).map((value) => (
            <label key={value} className={`studio-segment-option${display === value ? ' is-selected' : ''}`}>
              <input type="radio" name="studio-logo-display" value={value} checked={display === value} onChange={() => props.onDisplay(value)} />
              <span><strong>{value === 'dual' ? 'Show next to Logo 1' : 'Not shown'}</strong><small>{value === 'dual' ? 'Same spots as Logo 1' : 'Only Logo 1 appears'}</small></span>
            </label>
          ))}
        </div>
        <p className="studio-logo__hint">Marketing banners do not use these choices. They keep using Logo 1.</p>
        </>}
        {dealer.logo_secondary_url ? (
          <div className="studio-logo__row">
            <div className="studio-logo__thumb"><img src={dealer.logo_secondary_url} alt="" onLoad={measure('secondary')} /></div>
            <div className="studio-logo__actions">
              <label className="button button--outline">Replace Logo<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={actions.uploadSecondary} /></label>
              <button type="button" className="button button--outline" disabled={uploading} onClick={() => actions.generateSecondary('white')}>Generate White</button>
              <button type="button" className="button button--outline" disabled={uploading} onClick={() => actions.generateSecondary('black')}>Generate Black</button>
            </div>
          </div>
        ) : (
          <div className="studio-logo__empty">
            <p className="studio-logo__hint">No second logo yet.{dual && !pickLocations ? ' Until you add one, only Logo 1 appears.' : ''}</p>
            <label className="button button--outline">Add Second Logo<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={actions.uploadSecondary} /></label>
          </div>
        )}
        <ul className="studio-logo__files" aria-label="Logo 2 files">
          <li><span className="studio-logo__kind">Original</span>{dealer.logo_secondary_url ? <LogoFileStatus state="saved" name={fileName(dealer.logo_secondary_url)} detail={size.secondary} /> : <LogoFileStatus state="unavailable" />}</li>
          <li><span className="studio-logo__kind">White</span><LogoFileStatus {...variantFile(dealer.logo_secondary_light_url, dealer.logo_secondary_generated_light_url, dealer.logo_secondary_generated_light_usable)} /></li>
          <li><span className="studio-logo__kind">Black</span><LogoFileStatus {...variantFile(dealer.logo_secondary_black_url, dealer.logo_secondary_generated_black_url, dealer.logo_secondary_generated_black_usable)} /></li>
        </ul>
        {pickLocations ? null : dual ? (
          <div className="studio-logo__pickers">{pickers('secondary', Boolean(dealer.logo_secondary_url), !dealer.logo_secondary_url)}</div>
        ) : (
          <p className="studio-logo__hint">Choose &ldquo;Show next to Logo 1&rdquo; to pick Logo 2&apos;s colors and sizes.</p>
        )}
        <label className="studio-logo__link"><span className="studio-logo__link-label">Link when clicked <span>optional</span></span><input value={props.secondaryLink} onChange={(event) => props.onSecondaryLink(event.target.value)} placeholder="https://example.com" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
        {dealer.logo_secondary_url ? (
          <details className="studio-logo__more">
            <summary>More file options</summary>
            <div className="studio-logo__more-actions">
              <button type="button" className="button button--outline" onClick={actions.removeSecondary}>Remove second logo</button>
            </div>
          </details>
        ) : null}
      </article>

      {pickLocations ? <>
        <p className="studio-logo__hint studio-logos__banner-note">Marketing banners do not use these choices. They keep using Logo 1.</p>
      </> : null}
    </div>
  )
}

/** One line per website location naming the logo and variation it shows. Sits under the preview so it is always in view. */
export function LogoLocationStrip({ dealer, choices, widths, spot }: { dealer: AdminDealer; choices: LogoChoices; widths?: LogoWidths; spot: HomepageSpot }) {
  const rows = logoLocationSummary(dealer, choices, spot)
  return (
    <section className="studio-where" aria-label="Where your logos appear">
      <h3 className="studio-where__title">Where your logos appear</h3>
      <dl>
        {rows.map((row) => (
          <div key={row.id} className="studio-where__row">
            <dt>{row.id === 'homepage' ? (spot === 'header' ? 'Homepage header' : 'Homepage hero') : row.id === 'pages' ? 'Other pages' : row.label}</dt>
            <dd>
              {row.logos.length === 0 ? <span className="studio-where__empty">{row.id === 'home-header' || row.id === 'home-hero' || (row.id === 'pages' && dealer.logo_url) ? 'No logo' : 'No logo yet'}</span> : row.logos.map((logo) => (
                <span key={logo.slot} className="studio-where__chip">
                  {logo.label} · {logo.missing ? 'file missing' : logo.variant ? VARIANT_LABEL[logo.variant] : 'Current file'}
                  {logo.automatic && !logo.followsLogo1 ? ' (automatic)' : ''}
                  {logo.followsLogo1 ? ' (matches Logo 1)' : ''}
                  {(() => {
                    const width = widths?.[choiceKey(logo.slot, row.area)]
                    return width != null ? ` · ${width} px` : ''
                  })()}
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
