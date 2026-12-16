import { classifyEmbedAvailability, unreachableProbe, type AvailabilityReport, type HttpProbe } from '../../src/features/visualizer-install/embedAvailability.ts'
import { DOOR_BUILDER_PRODUCTION_ORIGIN, EMBED_SCRIPT_PATH, isEmbedDealerSlug } from '../../src/features/visualizer-install/embedInstall.ts'

export type AvailabilityFetch = (url: string, init: { method: 'GET'; redirect: 'manual'; signal: AbortSignal }) => Promise<{
  status: number
  headers: { get(name: string): string | null }
  arrayBuffer(): Promise<ArrayBuffer>
}>

const CACHE_MS = 60_000
const TIMEOUT_MS = 4_000
const MAX_BODY = 65_536

const cache = new Map<string, { at: number; report: AvailabilityReport }>()

export function clearEmbedAvailabilityCache() {
  cache.clear()
}

async function readProbe(response: { status: number; headers: { get(name: string): string | null }; arrayBuffer(): Promise<ArrayBuffer> }): Promise<HttpProbe> {
  const bytes = new Uint8Array(await response.arrayBuffer())
  const body = new TextDecoder().decode(bytes.subarray(0, MAX_BODY))
  return {
    reached: true,
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    cacheControl: response.headers.get('cache-control') ?? '',
    contentSecurityPolicy: response.headers.get('content-security-policy') ?? '',
    body,
  }
}

export async function probeEmbedAvailability(slug: string, fetchImpl: AvailabilityFetch = globalThis.fetch, now = Date.now()): Promise<AvailabilityReport> {
  if (!isEmbedDealerSlug(slug)) {
    return classifyEmbedAvailability(unreachableProbe(), unreachableProbe())
  }
  const cached = cache.get(slug)
  if (cached && now - cached.at < CACHE_MS) return cached.report
  const origin = DOOR_BUILDER_PRODUCTION_ORIGIN
  // Only the resizing script and the embed route. Standalone /, /:slug are not requested.
  const scriptUrl = `${origin}${EMBED_SCRIPT_PATH}`
  const embedUrl = `${origin}/embed/${slug}`
  const load = async (url: string): Promise<HttpProbe> => {
    try {
      const response = await fetchImpl(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
      return await readProbe(response)
    } catch {
      return unreachableProbe()
    }
  }
  const [script, embed] = await Promise.all([load(scriptUrl), load(embedUrl)])
  const report = classifyEmbedAvailability(script, embed)
  cache.set(slug, { at: now, report })
  return report
}
