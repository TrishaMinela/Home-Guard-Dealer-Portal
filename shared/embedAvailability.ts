/**
 * Shared embed-availability rules. Both the browser and the serverless
 * functions import this file with a `.js` specifier. A `.ts` specifier is
 * left unchanged when Vercel compiles an `api/` file, and Node then cannot
 * find that module. This file is not under `api/`, because the dev server
 * proxies every `/api` request to the deployed Portal.
 *
 * The check looks only at /door-builder-v1.js and /embed/:dealerSlug.
 * Standalone pages are not requested. A released embed is 200 HTML with
 * Cache-Control private, no-store, plus a JavaScript helper that contains the
 * resizing markers. frame-ancestors is not required. HTTP status alone is not
 * enough, because the standalone app returns 200 HTML with a different cache.
 */

export const DOOR_BUILDER_PRODUCTION_ORIGIN = 'https://www.hgidoorbuilder.com'
export const EMBED_SCRIPT_PATH = '/door-builder-v1.js'

/** Matches the Door Builder embed slug check: one lowercase path segment, no slashes. */
const EMBED_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function isEmbedDealerSlug(slug: string) {
  return slug.length > 0 && slug.length <= 63 && slug !== 'embed' && EMBED_SLUG_PATTERN.test(slug)
}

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
