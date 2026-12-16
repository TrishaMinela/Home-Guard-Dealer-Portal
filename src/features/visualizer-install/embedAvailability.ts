/**
 * Whether the live Door Builder is serving the embed.
 *
 * The check looks only at /door-builder-v1.js and /embed/:dealerSlug.
 * Standalone pages are not requested. Door Builder PR #71 at 3e9a926 sends
 * no Content-Security-Policy and no X-Frame-Options on the embed, and it
 * does not read HGI_EMBED_ORIGINS. Release is therefore not decided by
 * frame-ancestors. A framing header, including frame-ancestors 'none', is
 * not treated as a missing route and is not a domain-approval state.
 * HTTP status alone is not enough: the standalone app returns 200 HTML
 * with Cache-Control no-cache, max-age=0, must-revalidate.
 *
 * The embed route is recognized by 200 HTML whose cache is private, no-store.
 * The script is recognized by 200 JavaScript that contains the resizing markers.
 */

export type EmbedAvailabilityState = 'not_released' | 'not_verified' | 'released'

export type HttpProbe = {
  /** False when the request timed out or the network failed. */
  reached: boolean
  status: number
  contentType: string
  cacheControl: string
  contentSecurityPolicy: string
  body: string
}

export type AvailabilityReport = {
  state: EmbedAvailabilityState
  title: string
  message: string
}

export const AVAILABILITY_COPY: Record<EmbedAvailabilityState, { title: string; message: string }> = {
  not_released: {
    title: 'Embed not released',
    message: 'The embed is not on the live Door Builder yet. The standalone link still works. Paste the installation code after Home Guard releases the embed.',
  },
  not_verified: {
    title: 'Availability not verified',
    message: 'The live Door Builder could not be checked. Do not treat this installation code as ready. The standalone link still works.',
  },
  released: {
    title: 'Embed can be installed',
    message: 'The embed is on the live Door Builder. Copy the code and paste it into the dealer’s website.',
  },
}

const SCRIPT_MARKERS = ['hgi:measure', 'hgi:height', 'data-hgi-door'] as const

export function isEmbedAvailabilityState(value: unknown): value is EmbedAvailabilityState {
  return value === 'not_released' || value === 'not_verified' || value === 'released'
}

export function unreachableProbe(): HttpProbe {
  return { reached: false, status: 0, contentType: '', cacheControl: '', contentSecurityPolicy: '', body: '' }
}

function headerHas(value: string, token: string) {
  return value.toLowerCase().includes(token)
}

function scriptReleased(probe: HttpProbe) {
  if (!probe.reached || probe.status !== 200) return false
  if (!headerHas(probe.contentType, 'javascript')) return false
  const start = probe.body.slice(0, 300).toLowerCase()
  if (start.includes('<!doctype') || start.includes('<html') || start.includes('not_found')) return false
  return SCRIPT_MARKERS.every((marker) => probe.body.includes(marker))
}

/** True only for the embed document, not a 200 from the standalone shell. */
function embedRouteReleased(probe: HttpProbe) {
  if (!probe.reached || probe.status !== 200) return false
  if (!headerHas(probe.contentType, 'text/html')) return false
  const start = probe.body.slice(0, 500).toLowerCase()
  if (!(start.includes('<!doctype html') || start.includes('<html'))) return false
  if (start.includes('not_found')) return false
  const cache = probe.cacheControl.toLowerCase()
  return cache.includes('private') && cache.includes('no-store')
}

export function classifyEmbedAvailability(script: HttpProbe, embed: HttpProbe): AvailabilityReport {
  const report = (state: EmbedAvailabilityState): AvailabilityReport => ({
    state,
    title: AVAILABILITY_COPY[state].title,
    message: AVAILABILITY_COPY[state].message,
  })
  if (!script.reached || !embed.reached) return report('not_verified')
  if (!scriptReleased(script) || !embedRouteReleased(embed)) return report('not_released')
  return report('released')
}
