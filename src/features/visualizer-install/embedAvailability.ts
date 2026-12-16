/**
 * How the Portal reads a live Door Builder response. Status alone is not enough:
 * the app can return 200 HTML for a path it does not serve. frame-ancestors 'none'
 * means the embed route is present and framing is denied, not that the route is missing.
 */

export type EmbedAvailabilityState = 'not_deployed' | 'not_verified' | 'domain_approval_required' | 'available'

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
  framingOrigins: string[]
}

export const AVAILABILITY_COPY: Record<EmbedAvailabilityState, { title: string; message: string }> = {
  not_deployed: {
    title: 'Embed not released',
    message: 'The embed is not on the live Door Builder yet. The standalone link still works. Use the installation code after Home Guard releases the embed.',
  },
  not_verified: {
    title: 'Availability not verified',
    message: 'The live Door Builder could not be checked. Do not treat this installation code as ready. The standalone link still works.',
  },
  domain_approval_required: {
    title: 'Domain approval required',
    message: 'The embed is on the live Door Builder. This dealer is not approved to be framed yet. Home Guard adds the exact HTTPS origins in the Door Builder setting HGI_EMBED_ORIGINS and redeploys that project. A blocked frame is not a missing embed.',
  },
  available: {
    title: 'Embed can be installed',
    message: 'The embed is on the live Door Builder. Framing is allowed only for the origins listed here. Paste the code on one of those sites. Any other website still needs approval.',
  },
}

const SCRIPT_MARKERS = ['hgi:measure', 'hgi:height', 'data-hgi-door'] as const

export function isEmbedAvailabilityState(value: unknown): value is EmbedAvailabilityState {
  return value === 'not_deployed' || value === 'not_verified' || value === 'domain_approval_required' || value === 'available'
}

export function unreachableProbe(): HttpProbe {
  return { reached: false, status: 0, contentType: '', cacheControl: '', contentSecurityPolicy: '', body: '' }
}

function headerHas(value: string, token: string) {
  return value.toLowerCase().includes(token)
}

function scriptDeployed(probe: HttpProbe) {
  if (!probe.reached || probe.status !== 200) return false
  if (!headerHas(probe.contentType, 'javascript')) return false
  const start = probe.body.slice(0, 300).toLowerCase()
  if (start.includes('<!doctype') || start.includes('<html') || start.includes('not_found')) return false
  return SCRIPT_MARKERS.every((marker) => probe.body.includes(marker))
}

/**
 * Embed document from /embed/:slug only. Standalone pages are not probed.
 * A page with no frame-ancestors header is not an unapproved embed: the embed
 * route is recognized only when it also sends the embed cache (private, no-store).
 * frame-ancestors 'none' on that route means deployed but not approved.
 */
function embedRouteDeployed(probe: HttpProbe) {
  if (!probe.reached || probe.status !== 200) return false
  if (!headerHas(probe.contentType, 'text/html')) return false
  const start = probe.body.slice(0, 500).toLowerCase()
  if (!(start.includes('<!doctype html') || start.includes('<html'))) return false
  if (start.includes('not_found')) return false
  const cache = probe.cacheControl.toLowerCase()
  const embedCache = cache.includes('private') && cache.includes('no-store')
  const csp = probe.contentSecurityPolicy.toLowerCase()
  return embedCache && csp.includes('frame-ancestors')
}

function framingList(csp: string): string[] | 'none' | 'unreadable' {
  const match = csp.match(/frame-ancestors\s+([^;]+)/i)
  if (!match) return 'unreadable'
  const tokens = match[1].trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 1 && tokens[0] === "'none'") return 'none'
  if (tokens.length > 0 && tokens.every((token) => token.startsWith('https://'))) return tokens
  return 'unreadable'
}

export function classifyEmbedAvailability(script: HttpProbe, embed: HttpProbe): AvailabilityReport {
  const fail = (state: EmbedAvailabilityState, framingOrigins: string[] = []): AvailabilityReport => ({
    state,
    title: AVAILABILITY_COPY[state].title,
    message: AVAILABILITY_COPY[state].message,
    framingOrigins,
  })
  if (!script.reached || !embed.reached) return fail('not_verified')
  if (!scriptDeployed(script) || !embedRouteDeployed(embed)) return fail('not_deployed')
  const framing = framingList(embed.contentSecurityPolicy)
  if (framing === 'none') return fail('domain_approval_required')
  if (framing === 'unreadable') return fail('not_verified')
  return fail('available', framing)
}
