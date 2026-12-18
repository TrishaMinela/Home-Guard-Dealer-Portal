import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { PageTutorialButton } from '../components/PageTutorial'
import { DoorBuilderAppearancePreview } from '../components/DoorBuilderAppearancePreview'
import type { DealerLogoPlacement } from '../components/DealerLogoPlacementSettings'
import { LogoBackgroundDialog } from '../components/LogoBackgroundDialog'
import { LogoFileStatus } from '../components/LogoFileStatus'
import { LogoVariantPreviewDialog } from '../components/LogoVariantPreviewDialog'
import { StudioLogoManager, type LogoSettingsView } from '../components/StudioLogoManager'
import { logoAssignmentPlan, type MediaLibraryScope } from '../features/media-library/catalog'
import { MediaLibraryPicker } from '../features/media-library/MediaLibraryPicker'
import type { MediaAsset } from '../features/media-library/catalog'
import { VISUALIZER_BASE_URL, getDealerVisualizerUrl } from '../config/visualizer'
import { MAIN_HGI_DEFAULT_COLORS, mainHgiChanges, mainHgiPreviewDealer } from '../features/main-hgi-branding/mainHgiBranding'
import { defaultLogoChoice, locationsForPlacement, logoChoiceAvailable, logoDimensions, placementOf, publishedLogoDraft, sameLocations, simplePlacement, LOGO_PLACEMENT_LABEL, type LogoPlacementChoice } from '../features/branding-studio/logoPlacement'
import { choiceColumns, logoChoicesChanged, logoLayoutChanges, logoWidthSaveFields, logoWidthsChanged, savedLogoChoices, savedLogoWidths, variantArgs, widthColumns, type LogoArea, type LogoChoiceKey, type LogoChoices, type LogoLayoutChanges, type LogoWidths } from '../features/branding-studio/logoChoices'
import { legacyColumnsForLocations, type LogoLocationChoice, type LogoLocationChoices } from '../utils/logoLocations'
import { useLogoNaturalSize } from '../features/branding-studio/useLogoNaturalSize'
import { STUDIO_SECTIONS, isLegacyBrandingTarget, runBrandingSave, studioSectionFromValue, type StudioSectionId } from '../features/branding-studio/sections'
import { supabase } from '../lib/supabase'
import { DealerOutlineIcon } from '../components/DealerOutlineIcon'
import '../styles/brandingStudio.css'
import type { AdminDealer } from '../types/admin'
import { ACCENT_KEY, DOOR_BUILDER_PRIMARY_FALLBACK, accentMatchesButton, dealerAccent, normalizeHexColor, DOOR_BUILDER_SECONDARY_FALLBACK, appearanceEquals, appearanceRpcArgs, appearanceUpdate, mergeAppearanceSave, parseHexInput, resolveAppearanceValue, type DoorBuilderAppearance } from '../utils/doorBuilderAppearance'
import { normalizeLogoWebsiteUrl } from '../utils/logoWebsiteUrl'
import { inspectLogoUpload } from '../features/branding-studio/logoFileRules'
import { sanitizedSvgFile } from '../features/branding-studio/logoSvg'
import { generateDefaultDealerLightLogo, previewDefaultDealerLightLogo } from '../utils/dealerLightLogo'
import { dealerForLogoPreview, preserveInnerColors, placementSaveFields, placementSettingsChanged, savedPlacementVariants, savedPlacementWidths, type LogoPreviewContext, type PlacementVariants, type PlacementWidths } from '../features/branding-studio/logoPlacements'
import { logoVariantSavePlan, normalizeLogoDisplay, type DealerLogoDisplay, type DealerLogoVariant } from '../utils/dealerLogoVariants'
import { dealerTypographyValues, typographyPayload, type DealerTypographyValues } from '../utils/dealerTypography'
import { unsavedProfileClickFromEvent, unsavedProfileNavigationKind } from '../utils/unsavedProfileNavigation'

function linkChanged(draft: string | null, saved: string | null | undefined) {
  if (draft == null) return false
  const parsed = normalizeLogoWebsiteUrl(draft)
  if (parsed.error) return true
  return (parsed.url ?? '') !== (saved ?? '')
}

function joinLabels(labels: string[]) {
  const unique = [...new Set(labels)]
  if (unique.length <= 1) return unique[0] ?? ''
  return `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`
}
import { readLogoForRemoval } from '../utils/readLogoForRemoval'

function patchAppearance(current: DoorBuilderAppearance | null | undefined, key: 'headerBackground' | 'footerBackground', hex: string | null) {
  const next: DoorBuilderAppearance = { ...(current ?? {}) }
  next[key] = hex || ''
  return next
}

function patchTextColor(current: DoorBuilderAppearance | null | undefined, hex: string | null) {
  const next: DoorBuilderAppearance = { ...(current ?? {}) }
  next.bodyText = hex || ''
  next.headingText = hex || ''
  return Object.keys(next).length ? next : null
}

// Accent Color lives in door_builder_appearance.accentColor. '' (removed on save) means Match Button Color.
function patchAccent(current: DoorBuilderAppearance | null | undefined, hex: string | null) {
  const next: DoorBuilderAppearance = { ...(current ?? {}) }
  next[ACCENT_KEY] = hex || ''
  return next
}

const ACCENT_NOT_READY = 'A custom Accent Color needs a one-time database update from Home Guard first. Turn Match Button Color back on to save your other changes.'

function AccentColorRow({ appearance, brand, onChange, picker = false }: { appearance: DoorBuilderAppearance | null; brand: { primary: string; secondary: string }; onChange: (hex: string | null) => void; picker?: boolean }) {
  const accent = dealerAccent(appearance, brand)
  return (
    <div className="studio-accent">
      <ColorRow id="studio-accent-color" label="Accent color" value={accent.chosen} onCommit={(hex) => onChange(hex)} onReset={() => onChange(null)} picker={picker} />
      <label className="studio-accent__toggle">
        <input type="checkbox" id="studio-accent-match" checked={accent.matchesButton} onChange={(event) => onChange(event.target.checked ? null : accent.chosen)} />
        <span>Match Button Color</span>
      </label>
      <p className="studio-accent__hint">
        {accent.matchesButton ? 'Follows your Button color, even when it changes.' : 'Custom accent. It stays the same when the Button color changes.'}
        {' '}Used for selected cards, the active step, and underlines in the Door Builder.
      </p>
      <div className="studio-accent__sample" aria-hidden="true" style={{ '--studio-accent': accent.visible, '--studio-accent-ink': accent.foreground, '--studio-accent-ring': accent.adjusted ? accent.foreground : accent.visible } as CSSProperties}>
        <span className="studio-accent__card"><i>✓</i>Selected</span>
        <span className="studio-accent__step">Active step</span>
      </div>
      {accent.adjusted ? <p className="studio-accent__hint" role="status">This color is very light, so selections use a darker shade ({accent.visible}) to stay visible.</p> : null}
    </div>
  )
}

function ColorRow({ id, label, value, onCommit, onReset, picker = false }: { id: string; label: string; value: string; onCommit: (hex: string) => void; onReset: () => void; picker?: boolean }) {
  const [text, setText] = useState(value)
  const [rowError, setRowError] = useState('')
  const [source, setSource] = useState(value)
  if (source !== value) {
    setSource(value)
    setText(value)
    setRowError('')
  }
  const swatch = /^#[0-9a-f]{6}$/i.test(text) ? text : value
  return (
    <div className="studio-color-row">
      <label htmlFor={id}>{label}</label>
      {picker
        ? <input type="color" className="studio-color-row__swatch studio-color-row__picker" aria-label={`Choose ${label.toLowerCase()}`} value={/^#[0-9a-f]{6}$/i.test(swatch) ? swatch.toLowerCase() : '#000000'} onChange={(event) => { setText(event.target.value); setRowError(''); onCommit(event.target.value) }} />
        : <span className="studio-color-row__swatch" style={{ background: swatch }} />}
      <input id={id} value={text} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(event) => {
        const next = event.target.value
        setText(next)
        const parsed = parseHexInput(next)
        if (!parsed.ok) { setRowError(parsed.error); return }
        setRowError('')
        onCommit(parsed.hex)
      }} />
      <button type="button" onClick={onReset}>Reset</button>
      {rowError ? <p className="studio-color-row__error" role="alert">{rowError}</p> : null}
    </div>
  )
}

const logoExtensions: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}

/** admin: a dealer, edited by Home Guard. dealer: the Dealer Admin's own dealer. main: the root HGI Door Builder (Super Admin). */
type Mode = 'admin' | 'dealer' | 'main'

type Props = {
  mode: Mode
  dealer: AdminDealer
  canEditAppearance: boolean
  backTo?: string
  onDealerUpdated: (dealer: AdminDealer) => void
}

export function AdminBrandingStudioRoute({
  dealers,
  onDealerUpdated,
}: {
  dealers: AdminDealer[]
  onDealerUpdated: (dealer: AdminDealer, message: string) => void
}) {
  const { dealerId } = useParams()
  const dealer = dealers.find((item) => item.id === dealerId)
  if (!dealer) {
    return <div className="page-content"><div className="content-card"><h1>Dealer not found</h1><Link to="/admin/dealers">Back to Dealers</Link></div></div>
  }
  return (
    <BrandingStudioPage
      mode="admin"
      dealer={dealer}
      canEditAppearance
      onDealerUpdated={(next) => onDealerUpdated(next, 'Branding saved.')}
    />
  )
}

export function BrandingStudioPage({ mode, dealer, canEditAppearance, backTo, onDealerUpdated }: Props) {
  // Main HGI: canEditAppearance is the Super Admin check; the database checks it again on every write.
  const canWrite = mode === 'admin' || canEditAppearance
  const isMain = mode === 'main'
  const [params, setParams] = useSearchParams()
  const requested = studioSectionFromValue(params.get('section')) ?? studioSectionFromValue(window.location.hash) ?? 'logos'
  const section: StudioSectionId = requested === 'typography' ? 'colors' : requested
  const [panel, setPanel] = useState<StudioSectionId>(section)
  const [focusArea, setFocusArea] = useState<LogoArea | null>(null)
  const [editing, setEditing] = useState(false)
  const [previewSource, setPreviewSource] = useState<'draft' | 'saved'>('draft')
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 767px)').matches)
  const [placementDraft, setPlacementDraft] = useState<DealerLogoPlacement | null>(null)
  const [displayDraft, setDisplayDraft] = useState<DealerLogoDisplay | null>(null)
  const [choicesDraft, setChoicesDraft] = useState<LogoChoices | null>(null)
  const [widthsDraft, setWidthsDraft] = useState<LogoWidths | null>(null)
  const [locationsDraft, setLocationsDraft] = useState<LogoLocationChoices | null>(null)
  const [typographyDraft, setTypographyDraft] = useState<DealerTypographyValues | null>(null)
  const [appearanceDraft, setAppearanceDraft] = useState<DoorBuilderAppearance | null | undefined>(undefined)
  const [brandDraft, setBrandDraft] = useState<{ primary: string; secondary: string } | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saveAlert, setSaveAlert] = useState('')
  const [saving, setSaving] = useState(false)
  const saveInFlight = useRef(false)
  const [removal, setRemoval] = useState<{ file: File; originalUrl: string; removedUrl: string; reason: string; png: Blob } | null>(null)
  const [removalNotice, setRemovalNotice] = useState('')
  const [librarySlot, setLibrarySlot] = useState<'primary' | 'secondary' | null>(null)
  const [uploading, setUploading] = useState(false)
  const [variantPreview, setVariantPreview] = useState<{
    slot: 'primary' | 'secondary'
    tone: 'white' | 'black'
    previewUrl: string
    existingUrl: string | null
    width: number
    height: number
  } | null>(null)
  const [previewContext, setPreviewContext] = useState<LogoPreviewContext>('homepage')
  const [logoSettingsView, setLogoSettingsView] = useState<LogoSettingsView>('homepage')
  const [placementVariantDraft, setPlacementVariantDraft] = useState<PlacementVariants | null>(null)
  const [placementWidthDraft, setPlacementWidthDraft] = useState<PlacementWidths | null>(null)
  const [primaryLinkDraft, setPrimaryLinkDraft] = useState<string | null>(null)
  const [secondaryLinkDraft, setSecondaryLinkDraft] = useState<string | null>(null)
  const primaryLink = primaryLinkDraft ?? dealer.logo_website_url ?? ''
  const secondaryLink = secondaryLinkDraft ?? dealer.logo_secondary_website_url ?? ''

  const widthsSupported = dealer.logo_widths_supported === true || (dealer.logo_widths_supported !== false && 'logo_header_width' in dealer)
  const logoFiles = { primary: Boolean(dealer.logo_url), secondary: Boolean(dealer.logo_secondary_url) }
  // Two placements only (Header or Hero). A saved Both / No Logo record is READ as Header (`saved.fallback`) and only
  // rewritten when the dealer saves. See features/branding-studio/logoPlacement.ts.
  const saved = useMemo(() => simplePlacement(dealer, { primary: Boolean(dealer.logo_url), secondary: Boolean(dealer.logo_secondary_url) }), [dealer])
  const savedLocations = saved.locations
  const locations = locationsDraft ?? savedLocations
  const savedPlacement: DealerLogoPlacement = dealer.logo_placement === 'header' ? 'header' : 'hero'
  const logoPlacement: LogoPlacementChoice = widthsSupported ? placementOf(locations) : (placementDraft ?? savedPlacement)
  const savedDisplay = normalizeLogoDisplay(dealer.logo_display)
  const logoChoice = widthsSupported
    ? (locations[logoPlacement] === 'none' ? defaultLogoChoice(logoFiles) : locations[logoPlacement]) as Exclude<LogoLocationChoice, 'none'>
    : (displayDraft ?? savedDisplay) === 'dual' ? 'both' : 'primary'
  const savedChoices = useMemo(() => savedLogoChoices(dealer), [dealer])
  const choices = choicesDraft ?? savedChoices
  const savedWidths = useMemo(() => savedLogoWidths(dealer), [dealer])
  const widths = widthsDraft ?? savedWidths
  const extensionsSupported = dealer.logo_placement_extensions_supported === true
  const savedPlacementVariantValues = useMemo(() => savedPlacementVariants(dealer), [dealer])
  const placementVariants = placementVariantDraft ?? savedPlacementVariantValues
  const savedPlacementWidthValues = useMemo(() => savedPlacementWidths(dealer), [dealer])
  const placementWidths = placementWidthDraft ?? savedPlacementWidthValues
  // Save publishes only the location that shows the logo. The other location keeps its saved colors and widths in the
  // database; the draft keeps any edits so switching back before saving restores them.
  const publishedChoices = choicesDraft && widthsSupported ? publishedLogoDraft(savedChoices, choicesDraft, locations) : choicesDraft
  const publishedWidths = widthsDraft && widthsSupported ? publishedLogoDraft(savedWidths, widthsDraft, locations) : widthsDraft
  const brand = brandDraft ?? { primary: dealer.primary_color ?? '', secondary: dealer.secondary_color ?? '' }
  const usesLogo2 = logoChoice !== 'primary'
  const otherDirty = (placementDraft != null && placementDraft !== savedPlacement)
    || (displayDraft != null && displayDraft !== savedDisplay)
    || logoChoicesChanged(savedChoices, publishedChoices, usesLogo2)
    || logoWidthsChanged(savedWidths, publishedWidths, usesLogo2)
    || placementSettingsChanged(savedPlacementVariantValues, placementVariantDraft, savedPlacementWidthValues, placementWidthDraft, usesLogo2)
    || (typographyDraft != null && JSON.stringify(typographyDraft) !== JSON.stringify(dealerTypographyValues(dealer)))
    || (canEditAppearance && appearanceDraft !== undefined && !appearanceEquals(appearanceDraft, dealer.door_builder_appearance ?? null))
    || (brandDraft != null && (brandDraft.primary !== (dealer.primary_color ?? '') || brandDraft.secondary !== (dealer.secondary_color ?? '')))
    || linkChanged(primaryLinkDraft, dealer.logo_website_url)
    || linkChanged(secondaryLinkDraft, dealer.logo_secondary_website_url)
  const locationsEdited = widthsSupported && locationsDraft != null && !sameLocations(locationsDraft, savedLocations)
  // Preserve legacy locations when saving unrelated colors, files, or sizes.
  const fallbackApplies = widthsSupported && saved.fallback != null && locationsDraft != null
  const pendingLocations = locationsEdited || fallbackApplies ? locations : null
  const dirty = otherDirty || pendingLocations != null
  // Header/Hero logo choices (once their columns exist) also write the closest old spot and Logo 2 display,
  // so a site that has not been updated yet still shows something sensible. Unchanged choices write nothing.
  const previewLocations = widthsSupported ? (pendingLocations ?? (saved.fallback ? locations : null)) : null
  const locationColumns = previewLocations ? legacyColumnsForLocations(previewLocations) : null
  const placement = locationColumns?.logo_placement ?? placementDraft ?? savedPlacement
  const display = locationColumns?.logo_display ?? displayDraft ?? savedDisplay
  const previewDealer = useMemo(() => ({
    ...dealer,
    primary_color: brand.primary || null,
    secondary_color: brand.secondary || null,
    logo_placement: placement,
    logo_display: display,
    ...(choicesDraft ? choiceColumns(choicesDraft) : {}),
    ...(widthsDraft ? widthColumns(widthsDraft) : {}),
    logo_home_width: placementWidths.home1,
    logo_secondary_home_width: placementWidths.home2,
    logo_inner_variant: placementVariants.inner1,
    logo_secondary_inner_variant: placementVariants.inner2,
    logo_inner_width: placementWidths.inner1,
    logo_secondary_inner_width: placementWidths.inner2,
    logo_footer_variant: placementVariants.footer1,
    logo_secondary_footer_variant: placementVariants.footer2,
    logo_footer_width: placementWidths.footer1,
    logo_secondary_footer_width: placementWidths.footer2,
    ...(previewLocations ? { logo_header_choice: previewLocations.header, logo_hero_choice: previewLocations.hero } : {}),
    ...(typographyDraft ? {
      heading_font_family: typographyDraft.headingFontFamily || null,
      heading_font_weight: typographyDraft.headingFontWeight ? Number(typographyDraft.headingFontWeight) : null,
      heading_font_size: typographyDraft.headingFontSize ? Number(typographyDraft.headingFontSize) : null,
      body_font_family: typographyDraft.bodyFontFamily || null,
      body_font_weight: typographyDraft.bodyFontWeight ? Number(typographyDraft.bodyFontWeight) : null,
      body_font_size: typographyDraft.bodyFontSize ? Number(typographyDraft.bodyFontSize) : null,
    } : {}),
  }), [brand.primary, brand.secondary, choicesDraft, dealer, display, placement, placementVariants, placementWidths, previewLocations, typographyDraft, widthsDraft])
  const appearance = appearanceDraft === undefined ? dealer.door_builder_appearance ?? null : appearanceDraft
  // The saved record (the live website) differs from what the two-option Studio shows when it is a Both / No Logo record.
  const canCompareSaved = dirty || saved.fallback != null
  const naturalPrimary = useLogoNaturalSize(dealer.logo_url)
  const naturalSecondary = useLogoNaturalSize(dealer.logo_secondary_url)
  const shownLocations = previewSource === 'saved' && canCompareSaved ? simplePlacement(dealer, logoFiles).locations : locations
  const shownPlacement = placementOf(shownLocations)
  const dimensionWidths = previewSource === 'saved' && canCompareSaved ? savedWidths : widths
  const dimensionPlacements = previewSource === 'saved' && canCompareSaved ? savedPlacementWidthValues : placementWidths
  const previewDims = logoDimensions(
    shownPlacement,
    shownLocations[shownPlacement],
    { ...dimensionWidths, header1: dimensionPlacements.home1 ?? dimensionWidths.header1, header2: dimensionPlacements.home2 ?? dimensionWidths.header2 },
    { primary: naturalPrimary, secondary: naturalSecondary },
    logoFiles,
    mobile ? 390 : undefined,
  )
  const showingSaved = previewSource === 'saved' && canCompareSaved
  const canvasDealer = showingSaved ? dealer : previewDealer
  const canvasAppearance = showingSaved ? dealer.door_builder_appearance ?? null : appearance
  const previewDraftDealer = isMain ? mainHgiPreviewDealer(canvasDealer, canvasAppearance) : canvasDealer
  const previewSavedDealer = isMain ? mainHgiPreviewDealer(dealer, dealer.door_builder_appearance ?? null) : dealer
  const shownPreviewDealer = dealerForLogoPreview(previewDraftDealer, showingSaved ? previewDraftDealer : previewSavedDealer, previewContext)

  useEffect(() => {
    if (!dirty) return
    const onClick = (event: globalThis.MouseEvent) => {
      const kind = unsavedProfileNavigationKind(unsavedProfileClickFromEvent(event, true), window.location.href)
      if (kind === 'allow') return
      if (window.confirm('You have unsaved branding changes. Leave without saving?')) return
      event.preventDefault()
      event.stopPropagation()
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [dirty])

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  useEffect(() => {
    const redirect = () => {
      if (!isLegacyBrandingTarget(window.location.hash)) return
      const found = studioSectionFromValue(window.location.hash)
      const next = found === 'typography' ? 'colors' : found
      if (!next) return
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
      setParams({ section: next }, { replace: true })
      setPanel(next)
      setEditing(true)
    }
    redirect()
    window.addEventListener('hashchange', redirect)
    return () => window.removeEventListener('hashchange', redirect)
  }, [setParams])

  function choose(next: StudioSectionId) {
    setPanel(next)
    if (window.matchMedia('(max-width: 1023px)').matches) setEditing(true)
    setParams({ section: next })
  }

  /** Main HGI only: every write is one call to update_main_hgi_branding (Super Admin only, in the database). */
  async function writeMain(fields: Record<string, unknown>) {
    const { error: saveError } = await supabase.rpc('update_main_hgi_branding', { p_changes: mainHgiChanges(fields) })
    if (saveError) throw saveError
  }

  async function saveBrand(current: AdminDealer, colors: { primary: string; secondary: string }) {
    const primary = colors.primary.trim() || null
    const secondary = colors.secondary.trim() || null
    if (mode === 'main') {
      await writeMain({ primary_color: primary, secondary_color: secondary })
      return { ...current, primary_color: primary, secondary_color: secondary }
    }
    if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update({ primary_color: primary, secondary_color: secondary }).eq('id', current.id)
      if (updateError) throw updateError
      return { ...current, primary_color: primary, secondary_color: secondary }
    }
    const { error: saveError } = await supabase.rpc('update_my_dealer_profile', {
      p_dealer_id: current.id,
      p_company_name: current.company_name,
      p_primary_contact_name: current.primary_contact_name ?? '',
      p_email: current.email ?? '',
      p_phone: current.phone ?? '',
      p_website: current.website ?? '',
      p_address: current.address ?? '',
      p_city: current.city ?? '',
      p_state: current.state ?? '',
      p_zip: current.zip ?? '',
      p_primary_color: primary ?? '',
      p_secondary_color: secondary ?? '',
      p_logo_url: current.logo_url ?? '',
      p_logo_light_url: current.logo_light_url ?? '',
    })
    if (saveError) throw saveError
    return { ...current, primary_color: primary, secondary_color: secondary }
  }

  function discard() {
    if (dirty && !window.confirm('Discard unsaved branding changes?')) return
    setPlacementDraft(null)
    setDisplayDraft(null)
    setChoicesDraft(null)
    setWidthsDraft(null)
    setLocationsDraft(null)
    setTypographyDraft(null)
    setAppearanceDraft(undefined)
    setBrandDraft(null)
    setPrimaryLinkDraft(null)
    setSecondaryLinkDraft(null)
    setPlacementVariantDraft(null)
    setPlacementWidthDraft(null)
    setMessage(widthsSupported ? `Draft discarded. Logo placement is back to ${LOGO_PLACEMENT_LABEL[saved.placement]}.` : 'Draft discarded.')
    setError('')
    setSaveAlert('')
  }

  async function saveAll() {
    if (!canWrite || !dirty || saving || saveInFlight.current) return
    saveInFlight.current = true
    setSaving(true)
    setMessage('')
    setError('')
    setSaveAlert('')
    try {
    let current = dealer
    const tasks: Array<{ id: string; label: string; run: () => Promise<void> }> = []
    const displayChanged = display !== normalizeLogoDisplay(dealer.logo_display)
    const placementChanged = placement !== savedPlacement
    const variantsChanged = publishedChoices != null && logoChoicesChanged(savedChoices, publishedChoices, display === 'dual')
    if (widthsSupported) {
      // Header/Hero logos, Logo 2 display, homepage spot, variations and widths are saved together in one write:
      // all of them or none of them. Only changed columns are sent.
      const extensionFields = extensionsSupported
        ? placementSaveFields(savedPlacementVariantValues, placementVariants, savedPlacementWidthValues, placementWidths, display === 'dual')
        : null
      const changes = {
        ...(logoLayoutChanges({
          locations: pendingLocations,
          display: displayChanged ? display : null,
          placement: placementChanged ? placement : null,
          variants: variantsChanged && publishedChoices ? logoVariantSavePlan(display, ...variantArgs(publishedChoices)).fields : null,
          widths: publishedWidths && logoWidthsChanged(savedWidths, publishedWidths, display === 'dual') ? logoWidthSaveFields(savedWidths, publishedWidths, display === 'dual') : null,
        }) ?? {}),
        ...(extensionFields ?? {}),
      }
      const layoutChanges = Object.keys(changes).length
        ? { ...changes, ...(extensionsSupported && dealer.logo_header_choice !== 'none' ? preserveInnerColors(dealer, changes, display === 'dual') : {}) }
        : null
      if (layoutChanges) tasks.push({ id: 'logo-layout', label: 'Logo settings', run: async () => { current = await saveLayout(current, layoutChanges) } })
    } else {
      // Before the logo layout database update: the existing functions, exactly as today.
      if (displayChanged) {
        tasks.push({ id: 'display', label: 'Logo 2 display', run: async () => { current = await saveDisplay(current, display) } })
      }
      if (placementChanged) {
        tasks.push({ id: 'placement', label: 'Homepage logo spot', run: async () => { current = await savePlacement(current, placement) } })
      }
      if (variantsChanged && choicesDraft) {
        tasks.push({ id: 'variants', label: 'Logo colors', run: async () => { current = await saveVariants(current, choicesDraft) } })
      }
    }
    for (const link of [
      { id: 'primary-link', label: 'Logo 1 link', slot: 'primary' as const, draft: primaryLinkDraft, saved: dealer.logo_website_url },
      { id: 'secondary-link', label: 'Logo 2 link', slot: 'secondary' as const, draft: secondaryLinkDraft, saved: dealer.logo_secondary_website_url },
    ]) {
      if (!linkChanged(link.draft, link.saved) || link.draft == null) continue
      const parsed = normalizeLogoWebsiteUrl(link.draft)
      tasks.push({
        id: link.id,
        label: link.label,
        run: async () => {
          if (parsed.error) throw new Error(parsed.error)
          current = await saveWebsite(link.slot, parsed.url)
        },
      })
    }
    if (canEditAppearance && appearanceDraft !== undefined && !appearanceEquals(appearanceDraft, dealer.door_builder_appearance ?? null)) {
      tasks.push({ id: 'appearance', label: 'Colors', run: async () => { current = await saveAppearance(current, appearanceDraft) } })
    }
    if (typographyDraft && JSON.stringify(typographyDraft) !== JSON.stringify(dealerTypographyValues(dealer))) {
      tasks.push({ id: 'typography', label: 'Typography', run: async () => { current = await saveTypography(current, typographyDraft) } })
    }
    if (brandDraft && (brandDraft.primary !== (dealer.primary_color ?? '') || brandDraft.secondary !== (dealer.secondary_color ?? ''))) {
      tasks.push({ id: 'brand', label: 'Brand colors', run: async () => { current = await saveBrand(current, brandDraft) } })
    }
    const placementPending = placementSettingsChanged(savedPlacementVariantValues, placementVariantDraft, savedPlacementWidthValues, placementWidthDraft, display === 'dual')
    if (!extensionsSupported && placementPending && tasks.length === 0) {
      setError('Homepage and inner-page logo settings preview here. Inner-page choices are stored after the database update is applied.')
      return
    }
    const result = await runBrandingSave(tasks)
    onDealerUpdated(current)
    if (result.failed.length === 0) {
      setPlacementDraft(null)
      setDisplayDraft(null)
      setChoicesDraft(null)
      setWidthsDraft(null)
      setLocationsDraft(null)
      setTypographyDraft(null)
      setAppearanceDraft(undefined)
      setBrandDraft(null)
      setPrimaryLinkDraft(null)
      setSecondaryLinkDraft(null)
      if (extensionsSupported) {
        setPlacementVariantDraft(null)
        setPlacementWidthDraft(null)
      }
      setMessage(!extensionsSupported && placementPending
        ? 'Saved changes that are already in the database. Inner-page logo settings stay in this preview until the database update is applied.'
        : pendingLocations ? `Changes saved. Logo placement: ${LOGO_PLACEMENT_LABEL[placementOf(pendingLocations)]}.` : 'Changes saved.')
      setSaveAlert('')
    } else {
      const saved = joinLabels(result.saved.map((id) => tasks.find((task) => task.id === id)?.label ?? id))
      const failed = result.failed.map((item) => `${item.label} failed: ${item.message}`).join(' ')
      const failedLabels = joinLabels(result.failed.map((item) => item.label))
      setError(`${saved ? `Saved ${saved}. ` : ''}${failed}`)
      setSaveAlert(saved ? `Saved ${saved}. ${failed}` : `Save failed: ${failedLabels}`)
    }
    } finally {
      saveInFlight.current = false
      setSaving(false)
    }
  }

  /**
   * Saves every changed logo layout column (Header/Hero logos, Logo 2 display, homepage spot, variations, widths)
   * in ONE write, so a failure saves none of them. Dealer Admins use update_my_dealer_logo_layout (one UPDATE inside
   * the database); Home Guard admins use one table update, which is also a single statement.
   */
  async function saveLayout(current: AdminDealer, changes: LogoLayoutChanges & Record<string, unknown>) {
    if (mode === 'main') {
      await writeMain(changes)
    } else if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update(changes).eq('id', current.id)
      if (updateError) throw updateError
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_logo_layout', { p_dealer_id: current.id, p_changes: changes })
      if (saveError) throw saveError
    }
    return { ...current, ...changes }
  }

  async function saveDisplay(current: AdminDealer, value: DealerLogoDisplay) {
    if (mode === 'main') {
      await writeMain({ logo_display: value })
      return { ...current, logo_display: value }
    }
    if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update({ logo_display: value }).eq('id', current.id)
      if (updateError) throw updateError
      return { ...current, logo_display: value }
    }
    const { error: saveError } = await supabase.rpc('update_my_dealer_logo_display', { p_dealer_id: current.id, p_logo_display: value })
    if (saveError) throw saveError
    return { ...current, logo_display: value }
  }

  async function savePlacement(current: AdminDealer, value: DealerLogoPlacement) {
    if (mode === 'main') {
      await writeMain({ logo_placement: value })
      return { ...current, logo_placement: value }
    }
    if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update({ logo_placement: value }).eq('id', current.id)
      if (updateError) throw updateError
      return { ...current, logo_placement: value }
    }
    const { error: saveError } = await supabase.rpc('update_my_dealer_logo_placement', { p_dealer_id: current.id, p_logo_placement: value })
    if (saveError) throw saveError
    return { ...current, logo_placement: value }
  }

  /** Writes only the four variant columns. Placement and display are separate tasks and separate columns. */
  async function saveVariants(current: AdminDealer, next: LogoChoices) {
    const columns = choiceColumns(next)
    const plan = logoVariantSavePlan(current.logo_display, columns.logo_header_variant, columns.logo_pages_variant, columns.logo_secondary_header_variant, columns.logo_secondary_pages_variant)
    if (mode === 'main') {
      await writeMain(plan.fields)
      return { ...current, ...plan.fields }
    }
    if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update(plan.fields).eq('id', current.id)
      if (updateError) throw updateError
      return { ...current, ...plan.fields }
    }
    if (plan.mode === 'primary') {
      const { error: saveError } = await supabase.rpc('update_my_dealer_logo_variants', {
        p_dealer_id: current.id,
        p_logo_header_variant: plan.fields.logo_header_variant,
        p_logo_pages_variant: plan.fields.logo_pages_variant,
      })
      if (saveError) throw saveError
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_all_logo_variants', {
        p_dealer_id: current.id,
        p_logo_header_variant: plan.fields.logo_header_variant,
        p_logo_pages_variant: plan.fields.logo_pages_variant,
        p_logo_secondary_header_variant: plan.fields.logo_secondary_header_variant,
        p_logo_secondary_pages_variant: plan.fields.logo_secondary_pages_variant,
      })
      if (saveError) throw saveError
    }
    return { ...current, ...plan.fields }
  }

  async function saveAppearance(current: AdminDealer, value: DoorBuilderAppearance | null) {
    const merged = mergeAppearanceSave(current.door_builder_appearance, value)
    const notReady = (error: { message?: string }) => !accentMatchesButton(merged) && /appearance/i.test(error.message ?? '') ? new Error(ACCENT_NOT_READY) : error
    if (mode === 'main') {
      try { await writeMain(appearanceUpdate(merged)) } catch (saveError) { throw notReady(saveError as { message?: string }) }
    } else if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update(appearanceUpdate(merged)).eq('id', current.id)
      if (updateError) throw notReady(updateError)
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_door_builder_appearance', appearanceRpcArgs(current.id, merged))
      if (saveError) throw notReady(saveError)
    }
    return { ...current, door_builder_appearance: merged }
  }

  async function saveTypography(current: AdminDealer, values: DealerTypographyValues) {
    const payload = typographyPayload(values)
    if (mode === 'main') throw new Error('The main Door Builder keeps its own typography.')
    if (mode === 'admin') {
      const { error: saveError } = await supabase.from('dealers').update(payload).eq('id', current.id)
      if (saveError) throw saveError
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_typography', {
        p_dealer_id: current.id,
        p_heading_font_family: payload.heading_font_family,
        p_heading_font_weight: payload.heading_font_weight,
        p_heading_font_size: payload.heading_font_size,
        p_body_font_family: payload.body_font_family,
        p_body_font_weight: payload.body_font_weight,
        p_body_font_size: payload.body_font_size,
        p_custom_heading_font_url: payload.custom_heading_font_url,
        p_custom_heading_font_name: payload.custom_heading_font_name,
        p_custom_heading_font_weight: payload.custom_heading_font_weight,
        p_custom_body_font_url: payload.custom_body_font_url,
        p_custom_body_font_name: payload.custom_body_font_name,
        p_custom_body_font_weight: payload.custom_body_font_weight,
      })
      if (saveError) throw saveError
    }
    return {
      ...current,
      heading_font_family: payload.heading_font_family,
      heading_font_weight: payload.heading_font_weight,
      heading_font_size: payload.heading_font_size,
      body_font_family: payload.body_font_family,
      body_font_weight: payload.body_font_weight,
      body_font_size: payload.body_font_size,
    }
  }

  async function saveWebsite(slot: 'primary' | 'secondary', url: string | null) {
    if (mode === 'main') throw new Error('The main Door Builder logo goes to its homepage.')
    if (mode === 'admin') {
      const column = slot === 'primary' ? 'logo_website_url' : 'logo_secondary_website_url'
      const { error: updateError } = await supabase.from('dealers').update({ [column]: url }).eq('id', dealer.id)
      if (updateError) throw updateError
      onDealerUpdated({ ...dealer, [column]: url })
      return { ...dealer, [column]: url }
    }
    const rpc = slot === 'primary' ? 'update_my_dealer_logo_website_url' : 'update_my_dealer_secondary_logo_website_url'
    const { error: saveError } = await supabase.rpc(rpc, {
      p_dealer_id: dealer.id,
      ...(slot === 'primary' ? { p_logo_website_url: url ?? '' } : { p_logo_secondary_website_url: url ?? '' }),
    })
    if (saveError) throw saveError
    const column = slot === 'primary' ? 'logo_website_url' : 'logo_secondary_website_url'
    onDealerUpdated({ ...dealer, [column]: url })
    return { ...dealer, [column]: url }
  }

  async function prepareLogoFile(file: File) {
    if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) return sanitizedSvgFile(file)
    return file
  }

  async function uploadLogo(event: ChangeEvent<HTMLInputElement>, kind: 'primary' | 'light' | 'black') {
    const picked = event.target.files?.[0]
    event.target.value = ''
    if (!picked) return
    let file = picked
    try { file = await prepareLogoFile(picked) } catch (error) { setError(error instanceof Error ? error.message : 'This SVG could not be sanitized.'); return }
    const inspectedFile = await inspectLogoUpload(file)
    if (!inspectedFile.ok) { setError(inspectedFile.message); return }
    if (inspectedFile.warning) setRemovalNotice(inspectedFile.warning)
    if (kind === 'primary') {
      const inspected = await readLogoForRemoval(file)
      if (inspected.confident && inspected.png) {
        setRemovalNotice('')
        setRemoval({ file, originalUrl: URL.createObjectURL(file), removedUrl: URL.createObjectURL(inspected.png), reason: inspected.reason, png: inspected.png })
        return
      }
      setRemovalNotice(inspected.confident
        ? 'The background could be removed, but this browser could not save a PNG. The original file was kept.'
        : inspected.reason)
    }
    await storeUploadedLogo(file, kind)
  }

  async function saveRemovedBackground(file: File, png: Blob, reason: string) {
    setUploading(true)
    const sourceExtension = logoExtensions[file.type] ?? 'png'
    const sourcePath = `${dealer.id}/logo-source.${sourceExtension}`
    const transparentPath = `${dealer.id}/logo.png`
    const [sourceUpload, transparentUpload] = await Promise.all([
      supabase.storage.from('dealer-logos').upload(sourcePath, file, { contentType: file.type, upsert: true }),
      supabase.storage.from('dealer-logos').upload(transparentPath, png, { contentType: 'image/png', upsert: true }),
    ])
    if (sourceUpload.error || transparentUpload.error) {
      setError('We could not save the transparent logo. The original was not replaced.')
      setUploading(false)
      return false
    }
    const sourceUrl = `${supabase.storage.from('dealer-logos').getPublicUrl(sourcePath).data.publicUrl}?v=${Date.now()}`
    const transparentUrl = `${supabase.storage.from('dealer-logos').getPublicUrl(transparentPath).data.publicUrl}?v=${Date.now()}`
    if (mode === 'main') {
      try { await writeMain({ logo_url: transparentUrl, logo_source_url: sourceUrl }) } catch { setError('The files uploaded, but the logo record could not be saved.'); setUploading(false); return false }
    } else if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update({ logo_url: transparentUrl, logo_source_url: sourceUrl }).eq('id', dealer.id)
      if (updateError) { setError('The files uploaded, but the logo record could not be saved.'); setUploading(false); return false }
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_logo_assets', {
        p_dealer_id: dealer.id,
        p_logo_url: transparentUrl,
        p_logo_source_url: sourceUrl,
        p_logo_light_url: dealer.logo_light_url ?? '',
        p_logo_black_url: dealer.logo_black_url ?? '',
      })
      if (saveError) { setError('The files uploaded, but the logo record could not be saved.'); setUploading(false); return false }
    }
    onDealerUpdated({
      ...dealer,
      logo_url: transparentUrl,
      logo_source_url: sourceUrl,
    })
    setMessage(`${reason.replace(/\.$/, '')} removed. Upload a white or black logo if you need one. Existing generated files were kept.`)
    setUploading(false)
    return true
  }

  function dismissRemoval() {
    if (!removal) return
    URL.revokeObjectURL(removal.originalUrl)
    URL.revokeObjectURL(removal.removedUrl)
    setRemoval(null)
  }

  async function acceptTransparentLogo() {
    if (!removal) return
    const saved = await saveRemovedBackground(removal.file, removal.png, removal.reason)
    if (saved) dismissRemoval()
  }

  async function keepOriginalLogo() {
    if (!removal) return
    const file = removal.file
    dismissRemoval()
    await storeUploadedLogo(file, 'primary')
  }

  async function restoreOriginalLogo() {
    if (!dealer.logo_source_url) return
    if (mode === 'main') {
      try { await writeMain({ logo_url: dealer.logo_source_url }) } catch { setError('We could not restore the original logo.'); return }
    } else if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update({ logo_url: dealer.logo_source_url }).eq('id', dealer.id)
      if (updateError) { setError('We could not restore the original logo.'); return }
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_logo_assets', {
        p_dealer_id: dealer.id,
        p_logo_url: dealer.logo_source_url,
        p_logo_source_url: dealer.logo_source_url,
        p_logo_light_url: dealer.logo_light_url ?? '',
        p_logo_black_url: dealer.logo_black_url ?? '',
      })
      if (saveError) { setError('We could not restore the original logo.'); return }
    }
    onDealerUpdated({ ...dealer, logo_url: dealer.logo_source_url })
    setMessage('Original logo restored.')
  }

  async function removeCustomLightLogo() {
    setError('')
    if (mode === 'main') {
      try { await writeMain({ logo_light_url: null }) } catch { setError('We could not remove the custom light logo. Please try again.'); return }
    } else if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update({ logo_light_url: null }).eq('id', dealer.id)
      if (updateError) { setError('We could not remove the custom light logo. Please try again.'); return }
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_logo_assets', {
        p_dealer_id: dealer.id,
        p_logo_url: dealer.logo_url ?? '',
        p_logo_source_url: dealer.logo_source_url ?? '',
        p_logo_light_url: '',
        p_logo_black_url: dealer.logo_black_url ?? '',
      })
      if (saveError) { setError('We could not remove the custom light logo. Please try again.'); return }
    }
    onDealerUpdated({ ...dealer, logo_light_url: null })
    setMessage('Custom light logo removed.')
  }

  async function deleteLogoFiles(kind: 'primary' | 'secondary') {
    try {
      const listed = await supabase.storage.from('dealer-logos').list(dealer.id)
      const paths = (listed.data ?? [])
        .map((file) => file.name)
        .filter((name) => kind === 'secondary' ? name.startsWith('logo-secondary') : name.startsWith('logo') && !name.startsWith('logo-secondary'))
        .map((name) => `${dealer.id}/${name}`)
      if (paths.length) await supabase.storage.from('dealer-logos').remove(paths)
    } catch {
      // The database fields are already cleared. Storage cleanup can fail until the proposed delete policy is applied.
    }
  }

  async function removePrimaryLogo() {
    setError('')
    if (mode === 'main') {
      try { await writeMain({ logo_url: null, logo_source_url: null, logo_light_url: null, logo_black_url: null }) } catch { setError('We could not remove the logo. Please try again.'); return }
    } else if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update({
        logo_url: null, logo_source_url: null, logo_light_url: null, logo_black_url: null,
      }).eq('id', dealer.id)
      if (updateError) { setError('We could not remove the logo. Please try again.'); return }
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_logo_assets', {
        p_dealer_id: dealer.id,
        p_logo_url: '',
        p_logo_source_url: '',
        p_logo_light_url: '',
        p_logo_black_url: '',
      })
      if (saveError) { setError('We could not remove the logo. Please try again.'); return }
    }
    await deleteLogoFiles('primary')
    onDealerUpdated({ ...dealer, logo_url: null, logo_source_url: null, logo_light_url: null, logo_black_url: null })
    setMessage('Logo removed.')
  }

  async function removeSecondaryLogo() {
    setError('')
    try {
      await saveSecondary({ logo_secondary_url: null, logo_secondary_source_url: null, logo_secondary_light_url: null, logo_secondary_black_url: null })
    } catch {
      setError('We could not remove the second logo. Please try again.')
      return
    }
    await deleteLogoFiles('secondary')
    setMessage('Second logo removed.')
  }

  async function storeUploadedLogo(file: File, kind: 'primary' | 'light' | 'black') {
    const extension = logoExtensions[file.type]
    if (!extension) return
    setUploading(true)
    setError('')
    const filename = kind === 'primary' ? 'logo' : kind === 'black' ? 'logo-black' : 'logo-light'
    const objectPath = `${dealer.id}/${filename}.${extension}`
    const { error: uploadError } = await supabase.storage.from('dealer-logos').upload(objectPath, file, { contentType: file.type, upsert: true })
    if (uploadError) {
      setError('We could not upload this logo. Please try again.')
      setUploading(false)
      return
    }
    const publicUrl = `${supabase.storage.from('dealer-logos').getPublicUrl(objectPath).data.publicUrl}?v=${Date.now()}`
    const column = kind === 'primary' ? 'logo_url' : kind === 'black' ? 'logo_black_url' : 'logo_light_url'
    if (mode === 'main') {
      try { await writeMain({ [column]: publicUrl }) } catch { setError('The logo uploaded, but it could not be saved.'); setUploading(false); return }
    } else if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update({ [column]: publicUrl }).eq('id', dealer.id)
      if (updateError) { setError('The logo uploaded, but it could not be saved.'); setUploading(false); return }
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_logo_assets', {
        p_dealer_id: dealer.id,
        p_logo_url: kind === 'primary' ? publicUrl : dealer.logo_url ?? '',
        p_logo_source_url: dealer.logo_source_url ?? '',
        p_logo_light_url: kind === 'light' ? publicUrl : dealer.logo_light_url ?? '',
        p_logo_black_url: kind === 'black' ? publicUrl : dealer.logo_black_url ?? '',
      })
      if (saveError) { setError('The logo uploaded, but it could not be saved.'); setUploading(false); return }
    }
    onDealerUpdated({ ...dealer, [column]: publicUrl })
    setMessage('Logo file saved immediately.')
    setUploading(false)
  }

  async function saveSecondary(assets: { logo_secondary_url: string | null; logo_secondary_source_url: string | null; logo_secondary_light_url: string | null; logo_secondary_black_url: string | null }) {
    if (mode === 'main') throw new Error('The main Door Builder uses one logo.')
    if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update(assets).eq('id', dealer.id)
      if (updateError) throw updateError
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_secondary_logo_assets', {
        p_dealer_id: dealer.id,
        p_logo_secondary_url: assets.logo_secondary_url ?? '',
        p_logo_secondary_source_url: assets.logo_secondary_source_url ?? '',
        p_logo_secondary_light_url: assets.logo_secondary_light_url ?? '',
        p_logo_secondary_black_url: assets.logo_secondary_black_url ?? '',
      })
      if (saveError) throw saveError
    }
    const next = { ...dealer, ...assets }
    onDealerUpdated(next)
    return next
  }

  async function uploadSecondary(event: ChangeEvent<HTMLInputElement>, kind: 'primary' | 'light' | 'black') {
    const picked = event.target.files?.[0]
    event.target.value = ''
    if (!picked) return
    let file = picked
    try { file = await prepareLogoFile(picked) } catch (error) { setError(error instanceof Error ? error.message : 'This SVG could not be sanitized.'); return }
    const inspectedFile = await inspectLogoUpload(file)
    if (!inspectedFile.ok) { setError(inspectedFile.message); return }
    if (inspectedFile.warning) setRemovalNotice(inspectedFile.warning)
    const extension = logoExtensions[file.type]
    if (!extension) { setError('Upload a PNG, JPEG, WebP, or SVG logo.'); return }
    setUploading(true)
    setError('')
    const filename = kind === 'primary' ? 'logo-secondary' : kind === 'black' ? 'logo-secondary-black' : 'logo-secondary-light'
    const objectPath = `${dealer.id}/${filename}.${extension}`
    const { error: uploadError } = await supabase.storage.from('dealer-logos').upload(objectPath, file, { contentType: file.type, upsert: true })
    if (uploadError) { setError('We could not upload the second logo. Please try again.'); setUploading(false); return }
    const publicUrl = `${supabase.storage.from('dealer-logos').getPublicUrl(objectPath).data.publicUrl}?v=${Date.now()}`
    try {
      await saveSecondary({
        logo_secondary_url: kind === 'primary' ? publicUrl : dealer.logo_secondary_url ?? null,
        logo_secondary_source_url: dealer.logo_secondary_source_url ?? null,
        logo_secondary_light_url: kind === 'light' ? publicUrl : dealer.logo_secondary_light_url ?? null,
        logo_secondary_black_url: kind === 'black' ? publicUrl : dealer.logo_secondary_black_url ?? null,
      })
      setMessage('Second logo saved immediately.')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'The file uploaded, but it could not be saved.')
    }
    setUploading(false)
  }

  async function uploadVariant(slot: 'primary' | 'secondary', variant: DealerLogoVariant, event: ChangeEvent<HTMLInputElement>) {
    const kind = variant === 'original' ? 'primary' : variant === 'white' ? 'light' : 'black'
    if (slot === 'primary') await uploadLogo(event, kind)
    else await uploadSecondary(event, kind)
  }

  function generatedFields(slot: 'primary' | 'secondary', tone: 'white' | 'black', url: string, usable: boolean) {
    if (slot === 'secondary') {
      return tone === 'black'
        ? { logo_secondary_generated_black_url: url, logo_secondary_generated_black_usable: usable }
        : { logo_secondary_generated_light_url: url, logo_secondary_generated_light_usable: usable }
    }
    return tone === 'black'
      ? { logo_generated_black_url: url, logo_generated_black_usable: usable }
      : { logo_generated_light_url: url, logo_generated_light_usable: usable }
  }

  async function generateVariant(slot: 'primary' | 'secondary', tone: 'white' | 'black') {
    setError('')
    setUploading(true)
    const preview = await previewDefaultDealerLightLogo(isMain ? 'main-hgi' : dealer.id, tone, slot)
    setUploading(false)
    if (preview.error || !preview.preview) {
      setError(preview.error ?? 'We could not generate that logo. Please try again.')
      return
    }
    const existingUrl = slot === 'secondary'
      ? (tone === 'white' ? dealer.logo_secondary_light_url || dealer.logo_secondary_generated_light_url : dealer.logo_secondary_black_url || dealer.logo_secondary_generated_black_url)
      : (tone === 'white' ? dealer.logo_light_url || dealer.logo_generated_light_url : dealer.logo_black_url || dealer.logo_generated_black_url)
    setVariantPreview({
      slot,
      tone,
      previewUrl: `data:${preview.preview.contentType};base64,${preview.preview.bytesBase64}`,
      existingUrl: existingUrl ?? null,
      width: preview.preview.width,
      height: preview.preview.height,
    })
  }

  async function confirmGeneratedVariant() {
    if (!variantPreview) return
    setUploading(true)
    const saved = await generateDefaultDealerLightLogo(isMain ? 'main-hgi' : dealer.id, variantPreview.tone, variantPreview.slot)
    setUploading(false)
    if (saved.error || !saved.generatedLogoUrl) {
      setError(saved.error ?? 'We could not save the generated logo. Please try again.')
      return
    }
    onDealerUpdated({ ...dealer, ...generatedFields(variantPreview.slot, variantPreview.tone, saved.generatedLogoUrl, saved.generatedLogoUsable === true) })
    setMessage(`${variantPreview.tone === 'white' ? 'White' : 'Black'} logo generated. The original file and the current variant selection were kept.`)
    setVariantPreview(null)
  }

  async function removeVariant(slot: 'primary' | 'secondary', variant: DealerLogoVariant) {
    if (slot === 'secondary') {
      try {
        await saveSecondary({
          logo_secondary_url: variant === 'original' ? null : dealer.logo_secondary_url ?? null,
          logo_secondary_source_url: variant === 'original' ? null : dealer.logo_secondary_source_url ?? null,
          logo_secondary_light_url: variant === 'white' ? null : dealer.logo_secondary_light_url ?? null,
          logo_secondary_black_url: variant === 'black' ? null : dealer.logo_secondary_black_url ?? null,
        })
        setMessage(`${variant === 'original' ? 'Original' : variant === 'white' ? 'White' : 'Black'} logo removed. Other logo files were kept.`)
      } catch {
        setError('We could not remove that logo. Please try again.')
      }
      return
    }
    if (variant === 'white') { await removeCustomLightLogo(); return }
    const column = variant === 'black' ? 'logo_black_url' : 'logo_url'
    const patch = variant === 'original'
      ? { logo_url: null, logo_source_url: null }
      : { logo_black_url: null }
    if (mode === 'main') {
      try { await writeMain(patch) } catch { setError('We could not remove that logo. Please try again.'); return }
    } else if (mode === 'admin') {
      const { error: updateError } = await supabase.from('dealers').update(patch).eq('id', dealer.id)
      if (updateError) { setError('We could not remove that logo. Please try again.'); return }
    } else {
      const { error: saveError } = await supabase.rpc('update_my_dealer_logo_assets', {
        p_dealer_id: dealer.id,
        p_logo_url: variant === 'original' ? '' : dealer.logo_url ?? '',
        p_logo_source_url: variant === 'original' ? '' : dealer.logo_source_url ?? '',
        p_logo_light_url: dealer.logo_light_url ?? '',
        p_logo_black_url: variant === 'black' ? '' : dealer.logo_black_url ?? '',
      })
      if (saveError) { setError('We could not remove that logo. Please try again.'); return }
    }
    onDealerUpdated({ ...dealer, ...patch })
    setMessage(`${column === 'logo_url' ? 'Original' : 'Black'} logo removed. Other logo files were kept.`)
  }

  function setPlacementVariant(key: keyof PlacementVariants, value: DealerLogoVariant | null) {
    setPlacementVariantDraft((current) => ({ ...(current ?? savedPlacementVariantValues), [key]: value }))
  }

  function setPlacementWidth(key: keyof PlacementWidths, value: number | null) {
    setPlacementWidthDraft((current) => ({ ...(current ?? savedPlacementWidthValues), [key]: value }))
  }

  /** Changing a color writes only that color's draft. Placement is untouched. */
  function setChoice(key: LogoChoiceKey, value: DealerLogoVariant | null) {
    setChoicesDraft((current) => ({ ...(current ?? savedChoices), [key]: value }))
  }

  /** Changing a width writes only that width's draft. Variation and placement are untouched. */
  function setWidth(key: LogoChoiceKey, value: number | null) {
    setWidthsDraft((current) => ({ ...(current ?? savedWidths), [key]: value }))
  }

  /**
   * Logo Placement: Header or Hero. The logo moves to the chosen spot and leaves the other, so only one is ever on.
   * Colors and widths are separate columns per spot, so moving the logo never rewrites them.
   */
  function setPlacement(next: LogoPlacementChoice) {
    setFocusArea(next)
    if (!widthsSupported) {
      if (next !== placement) setPlacementDraft(next)
      return
    }
    if (next === logoPlacement && saved.fallback == null) return
    const current = locations[logoPlacement]
    const logo = current !== 'none' && logoChoiceAvailable(current, logoFiles) ? current : defaultLogoChoice(logoFiles)
    setLocationsDraft(locationsForPlacement(next, logo))
  }

  /** Logo selection: Logo 1, Logo 2, or both side by side, in the chosen spot. */
  function setLogoChoice(choice: Exclude<LogoLocationChoice, 'none'>) {
    if (!widthsSupported) {
      setDisplayDraft(choice === 'both' ? 'dual' : 'single')
      return
    }
    if (choice === logoChoice && saved.fallback == null) return
    setLocationsDraft(locationsForPlacement(logoPlacement, choice))
  }

  const sectionMeta = {
    logos: ['Logos', 'Changes wait for Save Changes. Logo files save right away.'],
    colors: ['Colors', 'Header, footer, button, text, and accent. Reset returns a color to its default. Other saved colors stay as they are.'],
    typography: ['Typography', 'Headings and body type update the preview immediately.'],
  } as const
  const active = sectionMeta[panel]

  const editorBodyRef = useRef<HTMLElement>(null)
  // The toolbar + Logos/Colors pills stay pinned on the Dealer Details page; the sticky preview and editor head sit just below them.
  const barRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const bar = barRef.current
    const studio = bar?.parentElement
    if (!bar || !studio || typeof ResizeObserver === 'undefined') return
    const sync = () => studio.style.setProperty('--dd-bar-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])
  // Choosing a placement (or editing a location) shows that part of the preview (the hero can be below the fold in the preview).
  useEffect(() => {
    if (!focusArea) return
    const shell = document.querySelector<HTMLElement>('.branding-studio__preview .db-preview-shell')
    const part = shell?.querySelector<HTMLElement>(focusArea === 'hero' ? '.home-hero' : '.db-appearance-preview > header')
    if (!shell || !part) return
    const shellBox = shell.getBoundingClientRect()
    const partBox = part.getBoundingClientRect()
    if (partBox.top < shellBox.top || partBox.bottom > shellBox.bottom) part.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  }, [focusArea])
  useEffect(() => {
    const body = editorBodyRef.current
    if (!body) return
    body.scrollTop = 0
  }, [panel])

  const colorBrand = {
    primary: brand.primary || DOOR_BUILDER_PRIMARY_FALLBACK,
    secondary: brand.secondary || DOOR_BUILDER_SECONDARY_FALLBACK,
  }
  const headerColor = resolveAppearanceValue(appearance?.headerBackground, colorBrand) ?? colorBrand.secondary
  const footerColor = resolveAppearanceValue(appearance?.footerBackground, colorBrand) ?? colorBrand.secondary
  const textColor = resolveAppearanceValue(appearance?.bodyText, colorBrand) ?? resolveAppearanceValue(appearance?.headingText, colorBrand) ?? '#05040b'
  const buttonColor = /^#[0-9a-f]{3,6}$/i.test(brand.primary) ? brand.primary : DOOR_BUILDER_PRIMARY_FALLBACK
  function setAppearanceColor(key: 'headerBackground' | 'footerBackground', hex: string | null) {
    setAppearanceDraft((current) => patchAppearance(current === undefined ? dealer.door_builder_appearance ?? null : current, key, hex))
  }
  function setAccentColor(hex: string | null) {
    setAppearanceDraft((current) => patchAccent(current === undefined ? dealer.door_builder_appearance ?? null : current, hex))
  }
  function setTextColor(hex: string | null) {
    setAppearanceDraft((current) => patchTextColor(current === undefined ? dealer.door_builder_appearance ?? null : current, hex))
  }

  const libraryScope: MediaLibraryScope = isMain
    ? { kind: 'main-hgi' }
    : mode === 'dealer'
      ? { kind: 'dealer', dealerId: dealer.id, dealerName: dealer.company_name }
      : { kind: 'super' }

  async function assignExistingLogo(asset: MediaAsset) {
    if (!librarySlot) return
    const plan = logoAssignmentPlan({
      mode,
      dealerId: dealer.id,
      slot: librarySlot,
      url: asset.publicUrl ?? asset.url,
      current: dealer,
    })
    if (!plan.ok) { setError(plan.message); return }
    setUploading(true)
    setError('')
    try {
      if (plan.mode === 'main') {
        await writeMain(plan.changes)
        onDealerUpdated({ ...dealer, logo_url: plan.changes.logo_url })
      } else if (plan.mode === 'admin') {
        const { error: updateError } = await supabase.from('dealers').update({ [plan.column]: plan.url }).eq('id', dealer.id)
        if (updateError) throw updateError
        onDealerUpdated({ ...dealer, [plan.column]: plan.url })
      } else {
        const { error: saveError } = await supabase.rpc(plan.rpc, plan.args)
        if (saveError) throw saveError
        const column = librarySlot === 'primary' ? 'logo_url' : 'logo_secondary_url'
        onDealerUpdated({ ...dealer, [column]: asset.publicUrl ?? asset.url })
      }
      setLibrarySlot(null)
      setMessage('Logo updated from the Media Library. The file was not uploaded again.')
    } catch (saveError) {
      const text = saveError instanceof Error ? saveError.message : ''
      setError(/22023|23514|logo folder|logo_files_check/i.test(text)
        ? 'That image can be used here after the media library database update. It was not copied.'
        : 'The Media Library image could not be saved. It was not uploaded again.')
    }
    setUploading(false)
  }

  function showPreview(context: LogoPreviewContext) {
    setPreviewContext(context)
    if (context !== 'footer') setLogoSettingsView(context)
  }

  const editor = (
    <>
      {panel === 'logos' && (
        <>
          {uploading ? <LogoFileStatus state="generating" /> : null}
          <StudioLogoManager
            singleLogo={isMain}
            dealer={dealer}
            draftDealer={previewDealer}
            choices={choices}
            widths={widths}
            widthsSupported={widthsSupported}
            placement={logoPlacement}
            logoChoice={logoChoice}
            fallback={widthsSupported ? saved.fallback : null}
            onPlacement={setPlacement}
            onLogoChoice={setLogoChoice}
            primaryLink={primaryLink}
            secondaryLink={secondaryLink}
            uploading={uploading}
            removalNotice={removalNotice}
            actions={{
              uploadPrimary: (event) => void uploadLogo(event, 'primary'),
              uploadSecondary: (event) => void uploadSecondary(event, 'primary'),
              uploadVariant: (slot, variant, event) => void uploadVariant(slot, variant, event),
              generateVariant: (slot, variant) => void generateVariant(slot, variant),
              removeVariant: (slot, variant) => void removeVariant(slot, variant),
              removePrimary: () => void removePrimaryLogo(),
              removeSecondary: () => void removeSecondaryLogo(),
              restoreOriginal: () => void restoreOriginalLogo(),
              chooseFromLibrary: (slot) => setLibrarySlot(slot),
            }}
            extensionsSupported={extensionsSupported}
            placementVariants={placementVariants}
            placementWidths={placementWidths}
            onPlacementVariant={setPlacementVariant}
            onPlacementWidth={setPlacementWidth}
            onChoice={setChoice}
            onWidth={setWidth}
            onPrimaryLink={setPrimaryLinkDraft}
            onSecondaryLink={setSecondaryLinkDraft}
            placementView={logoSettingsView}
            onPlacementView={showPreview}
          />
        </>
      )}
      {panel === 'colors' && (
        canEditAppearance || mode === 'admin' || isMain ? (
          <div className="studio-color-list">
            {/* Main HGI: Reset goes back to today's built-in root look, and each color also has a picker. */}
            <ColorRow id="studio-header-color" label="Header color" value={headerColor} onCommit={(hex) => setAppearanceColor('headerBackground', hex)} onReset={() => setAppearanceColor('headerBackground', isMain ? MAIN_HGI_DEFAULT_COLORS.header : null)} picker={isMain} />
            <ColorRow id="studio-footer-color" label="Footer color" value={footerColor} onCommit={(hex) => setAppearanceColor('footerBackground', hex)} onReset={() => setAppearanceColor('footerBackground', isMain ? MAIN_HGI_DEFAULT_COLORS.footer : null)} picker={isMain} />
            <ColorRow id="studio-button-color" label="Button color" value={buttonColor} onCommit={(hex) => setBrandDraft({ primary: hex, secondary: dealer.secondary_color ?? '' })} onReset={() => setBrandDraft({ primary: isMain ? MAIN_HGI_DEFAULT_COLORS.button : '', secondary: dealer.secondary_color ?? '' })} picker={isMain} />
            <ColorRow id="studio-text-color" label="Text color" value={textColor} onCommit={setTextColor} onReset={() => setTextColor(null)} picker={isMain} />
            <AccentColorRow appearance={appearance} brand={{ primary: normalizeHexColor(buttonColor, DOOR_BUILDER_PRIMARY_FALLBACK), secondary: normalizeHexColor(colorBrand.secondary, DOOR_BUILDER_SECONDARY_FALLBACK) }} onChange={setAccentColor} picker={isMain} />
          </div>
        ) : <p>Appearance settings are available to dealer admins.</p>
      )}
      {removal && <LogoBackgroundDialog originalUrl={removal.originalUrl} removedUrl={removal.removedUrl} reason={removal.reason} busy={uploading} onAccept={() => void acceptTransparentLogo()} onKeep={() => void keepOriginalLogo()} onCancel={dismissRemoval} />}
      {variantPreview && <LogoVariantPreviewDialog tone={variantPreview.tone} existingUrl={variantPreview.existingUrl} previewUrl={variantPreview.previewUrl} width={variantPreview.width} height={variantPreview.height} busy={uploading} onReplace={() => void confirmGeneratedVariant()} onCancel={() => setVariantPreview(null)} />}
      <MediaLibraryPicker open={librarySlot != null} scope={libraryScope} purpose="logo" onClose={() => setLibrarySlot(null)} onSelect={(asset) => void assignExistingLogo(asset)} />
      <div className="branding-studio__sheet-actions">
        <button type="button" className="button button--outline" onClick={discard} disabled={!canWrite || !dirty || saving}>Discard Changes</button>
        <button type="button" className="button button--primary" onClick={() => void saveAll()} disabled={!canWrite || !dirty || saving}>{saving ? 'Saving...' : 'Save Changes'}</button>
      </div>
    </>
  )

  return (
    <div className={`branding-studio${editing ? ' is-editing' : ''}`}>
      <div className="branding-studio__bar" ref={barRef}>
      <header className="branding-studio__toolbar">
        {backTo ? <Link className="branding-studio__back" to={backTo}>{mode === 'dealer' ? 'Company Details' : 'Back to Dealer'}</Link> : null}
        <div className="branding-studio__identity">
          <div className="branding-studio__title-row">
            {isMain ? <h2>Branding Studio</h2> : <h1>{mode === 'dealer' ? 'Website Branding Studio' : 'Branding Studio'}</h1>}
            {mode === 'dealer' ? <PageTutorialButton /> : null}
          </div>
          <p>{isMain ? 'Logo, placement, and colors for the main Home Guard Door Builder. Dealer links keep their own branding.' : 'Manage logos, placement, and the homepage colors.'}</p>
        </div>
        <p className={`branding-studio__status${dirty ? '' : ' is-clean'}`} role="status">{dirty ? 'Unsaved changes' : '✓ All changes saved'}</p>
        {saveAlert ? <p className="branding-studio__save-alert" role="alert">{saveAlert}</p> : null}
        <div className="branding-studio__actions">
          <button type="button" className="button button--outline" onClick={discard} disabled={!canWrite || !dirty || saving}>Discard Changes</button>
          <button type="button" className="button button--primary" onClick={() => void saveAll()} disabled={!canWrite || !dirty || saving}>{saving ? 'Saving...' : 'Save Changes'}</button>
          <button type="button" className="branding-studio__edit" onClick={() => setEditing(true)}>Edit Settings</button>
          <a className="button button--outline branding-studio__live" href={isMain ? `${VISUALIZER_BASE_URL}/` : getDealerVisualizerUrl(dealer.slug)} target="_blank" rel="noreferrer">Open Live Website<DealerOutlineIcon name="external" /></a>
        </div>
      </header>
      <div className="branding-studio__pills" role="group" aria-label="Branding categories">
        {STUDIO_SECTIONS.filter((item) => item.id !== 'typography').map((item) => (
          <button key={item.id} type="button" aria-pressed={panel === item.id} onClick={() => choose(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      </div>
      <div className="branding-studio__workspace">
        <section className="branding-studio__preview" aria-label="Live preview">
          <div className="branding-studio__preview-card" data-logo-placement={panel === 'logos' && widthsSupported && !showingSaved ? logoPlacement : undefined}>
            <div className="branding-studio__preview-bar">
              <strong>Website Preview</strong>
              <div className="branding-studio__toggles" role="group" aria-label="Preview page">
                <button type="button" aria-pressed={previewContext === 'homepage'} onClick={() => showPreview('homepage')}>Homepage</button>
                <button type="button" aria-pressed={previewContext === 'inner'} onClick={() => showPreview('inner')}>Inner pages</button>
                <button type="button" aria-pressed={previewContext === 'footer'} onClick={() => showPreview('footer')}>Footer</button>
              </div>
              <div className="branding-studio__toggles" role="group" aria-label="Preview width">
                <button type="button" aria-pressed={!mobile} onClick={() => setMobile(false)}>Desktop</button>
                <button type="button" aria-pressed={mobile} onClick={() => setMobile(true)}>Mobile</button>
              </div>
              <div className="branding-studio__source" role="group" aria-label="Preview source">
                <button type="button" aria-pressed={!showingSaved} onClick={() => setPreviewSource('draft')}>Draft</button>
                <button type="button" className="is-saved" aria-pressed={showingSaved} disabled={!canCompareSaved} onClick={() => setPreviewSource('saved')}>Saved</button>
              </div>
            </div>
            <DoorBuilderAppearancePreview dealer={shownPreviewDealer} appearance={canvasAppearance} surface={previewContext === 'inner' ? 'builder' : previewContext === 'footer' ? 'footer' : 'homepage'} mobile={mobile} hideToolbar matchLiveDocument mainHgi={isMain} />
            {panel === 'logos' && widthsSupported && previewContext === 'homepage' && previewDims.length ? (
              <p className="branding-studio__dims" aria-live="polite" data-testid="logo-dimensions">
                {showingSaved ? 'Saved' : LOGO_PLACEMENT_LABEL[logoPlacement]} logo{previewDims.length > 1 ? 's' : ''}: {previewDims.map((row) => `${previewDims.length > 1 ? `${row.label} ` : ''}${row.width} × ${row.height} px`).join(' + ')}{mobile ? ' on a phone' : ' on desktop'}
              </p>
            ) : null}
            {panel === 'logos' && previewContext === 'inner' ? (
              <p className="branding-studio__dims" aria-live="polite">Inner-page header logo{shownPreviewDealer.logo_inner_width ? `: ${shownPreviewDealer.logo_inner_width} px` : ' uses the saved header size until you set one'}{mobile ? ' on a phone' : ' on desktop'}. Homepage edits do not change this size.</p>
            ) : null}
            {panel === 'logos' && previewContext === 'footer' ? (
              <p className="branding-studio__dims" aria-live="polite">Footer color, the Home Guard mark, and contact details{mobile ? ' on a phone' : ' on desktop'}.</p>
            ) : null}
          </div>
        </section>
        <aside className="branding-studio__editor" aria-label="Branding settings" ref={editorBodyRef}>
          <div className="branding-studio__sheet-bar">
            <strong>{active[0]}</strong>
            <button type="button" onClick={() => setEditing(false)}>Close</button>
            {saveAlert ? <p className="branding-studio__save-alert" role="alert">{saveAlert}</p> : null}
          </div>
          <div className="branding-studio__editor-head">
            <h2>{active[0]}</h2>
            <p>{active[1]}</p>
            {message && <p className="branding-studio__message" role="status">{message}</p>}
            {error && <p className="branding-studio__message is-error" role="alert">{error}</p>}
          </div>
          <div className="branding-studio__editor-body">
            {!canWrite && <p className="studio-lock-hint">{isMain ? 'Only Super Admins can change the main Door Builder branding.' : 'Only Dealer Admins can change this. You can still review this dealership.'}</p>}
            <fieldset className="studio-lock" disabled={!canWrite}>{editor}</fieldset>
          </div>
        </aside>
      </div>
    </div>
  )
}
