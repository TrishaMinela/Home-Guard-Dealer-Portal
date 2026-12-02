// What the Dealers directory and the dealer hub may say about a dealer's public Door Builder link.
// Everything here comes from fields the Portal already loads. Nothing is probed or invented.
//
// How the public Door Builder treats a dealer (see server/dealerResolution.ts in the Door Builder app):
// the link /<slug> works only when a dealer with that slug exists AND is_active is true.
// A saved logo is branding, not a switch: the link works without one.

export type DealerVisualizerSource = {
  slug?: string | null
  is_active: boolean
  logo_url?: string | null
  logo_light_url?: string | null
  logo_black_url?: string | null
}

export type DealerVisualizerState = 'ready' | 'needs-logo' | 'disabled' | 'no-slug'

export type DealerVisualizerStatus = {
  state: DealerVisualizerState
  /** True when the public link currently opens for customers. */
  linkWorks: boolean
  /** Short line shown under the dealer name. */
  label: string
  /** A plain note when the setup is incomplete or the link is off. Null when nothing needs saying. */
  note: string | null
}

function filled(value: string | null | undefined) {
  return Boolean(value?.trim())
}

export function dealerHasSavedLogo(dealer: Pick<DealerVisualizerSource, 'logo_url' | 'logo_light_url' | 'logo_black_url'>) {
  return filled(dealer.logo_url) || filled(dealer.logo_light_url) || filled(dealer.logo_black_url)
}

export function dealerVisualizerStatus(dealer: DealerVisualizerSource): DealerVisualizerStatus {
  if (!filled(dealer.slug)) {
    return { state: 'no-slug', linkWorks: false, label: 'Door Builder link not set up', note: 'No URL slug yet.' }
  }
  if (!dealer.is_active) {
    return { state: 'disabled', linkWorks: false, label: 'Branded Door Builder', note: 'Link is off while this dealer is disabled.' }
  }
  if (!dealerHasSavedLogo(dealer)) {
    return { state: 'needs-logo', linkWorks: true, label: 'Door Builder link', note: 'No logo saved yet.' }
  }
  return { state: 'ready', linkWorks: true, label: 'Branded Door Builder', note: null }
}

const uuidShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Link from a dealer to the existing All Leads page, filtered to that dealer. */
export function dealerLeadsHref(dealerId: string) {
  return `/admin/leads?dealer=${encodeURIComponent(dealerId)}`
}

/** The All Leads dealer filter from ?dealer=. Anything that is not a dealer id means no filter. */
export function dealerFilterFromParam(value: string | null | undefined) {
  return value && uuidShape.test(value) ? value : 'all'
}
