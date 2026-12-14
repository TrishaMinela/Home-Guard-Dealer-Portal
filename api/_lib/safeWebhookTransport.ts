// Generic, SSRF-safe JSON webhook POST. Identical copy in both repos:
//   Door-Builder-HGI-Assets/server/safeWebhookTransport.ts
//   Home-Guard-Dealer-Portal/api/_lib/safeWebhookTransport.ts
// No host allowlist: any public HTTPS host is accepted, but
// - the URL must be https, port 443 (or none), no userinfo, no fragment, <= 2048 chars;
// - the host must be a DNS name (no IP literals), not localhost or an internal suffix;
// - at send time every resolved address is checked again and the connection is
//   made only to an address that passed (DNS rebinding cannot swap it in later);
// - redirects are never followed (node:https does not follow them);
// - the result says whether the request bytes could have reached the server, so
//   callers never auto-retry something that may already have been accepted.
import { BlockList, isIP } from 'node:net'
import { lookup as dnsLookup } from 'node:dns'
import { request as httpsRequest } from 'node:https'

export const WEBHOOK_URL_MAX_LENGTH = 2048
export const MAX_RETRY_AFTER_MS = 10_000

const BLOCKED_SUFFIXES = ['localhost', 'local', 'localdomain', 'internal', 'intranet', 'lan', 'home', 'corp', 'private', 'arpa', 'onion', 'test', 'invalid', 'example', 'alt']

export type ValidatedWebhookUrl = { href: string; host: string; path: string }

/** Syntax and host-name rules. Throws INVALID_WEBHOOK. Does no network I/O. */
function hasUnsafeUrlCharacter(value: string): boolean {
  if (/\s/.test(value)) return true
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f || code === 0x5c) return true
  }
  return false
}

export function validateWebhookUrl(input: unknown): ValidatedWebhookUrl {
  if (typeof input !== 'string') throw new Error('INVALID_WEBHOOK')
  const trimmed = input.trim()
  if (!trimmed || trimmed.length > WEBHOOK_URL_MAX_LENGTH || hasUnsafeUrlCharacter(trimmed) || trimmed.includes('#')) throw new Error('INVALID_WEBHOOK')
  if (!/^https:\/\//i.test(trimmed)) throw new Error('INVALID_WEBHOOK')
  let url: URL
  try { url = new URL(trimmed) } catch { throw new Error('INVALID_WEBHOOK') }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('INVALID_WEBHOOK')
  if (url.port !== '' && url.port !== '443') throw new Error('INVALID_WEBHOOK')
  const host = url.hostname.toLowerCase()
  if (!host || host.startsWith('[') || isIP(host) !== 0 || host.endsWith('.') || host.length > 253) throw new Error('INVALID_WEBHOOK')
  const labels = host.split('.')
  if (labels.length < 2) throw new Error('INVALID_WEBHOOK')
  if (!labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw new Error('INVALID_WEBHOOK')
  if (/^[0-9]+$/.test(labels[labels.length - 1])) throw new Error('INVALID_WEBHOOK')
  if (BLOCKED_SUFFIXES.some((suffix) => host === suffix || host.endsWith('.' + suffix))) throw new Error('INVALID_WEBHOOK')
  const path = url.pathname + url.search
  return { href: 'https://' + host + path, host, path }
}

// Separate lists: Node checks IPv4 addresses against IPv4-mapped IPv6 rules too,
// so one shared list with ::ffff:0:0/96 would block every IPv4 address.
const blockedV4 = new BlockList()
const blockedV6 = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blockedV4.addSubnet(network, prefix, 'ipv4')
for (const [network, prefix] of [
  ['::', 96], // unspecified, loopback and IPv4-compatible
  ['::ffff:0:0', 96], // IPv4-mapped
  ['64:ff9b::', 96], ['64:ff9b:1::', 48], // NAT64
  ['100::', 64], // discard
  ['2001::', 23], // IETF protocol assignments incl. Teredo
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['fc00::', 7], // unique local (incl. fd00:ec2::254 metadata)
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local
  ['ff00::', 8], // multicast
] as const) blockedV6.addSubnet(network, prefix, 'ipv6')

/** True for loopback, private, link-local, metadata, CGNAT, documentation, multicast and other non-public ranges. */
export function isBlockedAddress(address: string) {
  const family = isIP(address)
  if (family === 0) return true
  return family === 4 ? blockedV4.check(address, 'ipv4') : blockedV6.check(address, 'ipv6')
}

export type ResolvedAddress = { address: string; family: number }
export type ResolveHost = (host: string, callback: (error: NodeJS.ErrnoException | null, addresses: ResolvedAddress[]) => void) => void

export const systemResolveHost: ResolveHost = (host, callback) => {
  dnsLookup(host, { all: true, verbatim: true }, (error, addresses) => callback(error, (addresses ?? []) as ResolvedAddress[]))
}

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | ResolvedAddress[], family?: number) => void

/** A net/tls lookup that refuses to hand back any address when even one resolved address is blocked. */
export function createSafeLookup(resolveHost: ResolveHost = systemResolveHost) {
  return (hostname: string, options: { all?: boolean } | number | undefined, callback: LookupCallback) => {
    resolveHost(hostname, (error, addresses) => {
      if (error) return callback(error, '')
      if (!addresses.length) return callback(Object.assign(new Error('No address'), { code: 'ENOTFOUND' }), '')
      if (addresses.some((entry) => isBlockedAddress(entry.address))) return callback(Object.assign(new Error('Blocked address'), { code: 'HGI_BLOCKED_ADDRESS' }), '')
      if (typeof options === 'object' && options?.all) return callback(null, addresses)
      return callback(null, addresses[0].address, addresses[0].family)
    })
  }
}

export type HostCheck = { ok: true; addressCount: number } | { ok: false; reason: 'DNS_ERROR' | 'BLOCKED_ADDRESS' }

/** Resolves the host and checks every address. A DNS query only; nothing is sent to the host. */
export function checkWebhookHost(host: string, resolveHost: ResolveHost = systemResolveHost): Promise<HostCheck> {
  return new Promise((resolve) => {
    resolveHost(host, (error, addresses) => {
      if (error || !addresses.length) return resolve({ ok: false, reason: 'DNS_ERROR' })
      if (addresses.some((entry) => isBlockedAddress(entry.address))) return resolve({ ok: false, reason: 'BLOCKED_ADDRESS' })
      resolve({ ok: true, addressCount: addresses.length })
    })
  })
}

/**
 * not_sent: the request bytes were never written (DNS failure, refused/failed
 *   connection, TLS failure, blocked address, host mismatch).
 * ambiguous: the request may have reached the server (timeout or reset after the
 *   TLS connection was up). Never auto-retried.
 */
export type TransportResult =
  | { kind: 'response'; status: number; retryAfter: string | null }
  | { kind: 'not_sent'; code: 'DNS_ERROR' | 'CONNECT_ERROR' | 'CONNECT_TIMEOUT' | 'TLS_ERROR' | 'BLOCKED_ADDRESS' | 'HOST_MISMATCH' | 'INVALID_URL' }
  | { kind: 'ambiguous'; code: 'TIMEOUT' | 'CONNECTION_RESET' | 'NETWORK_ERROR' }

/** Test seam only: lets tests point the real code path at a local TLS server. */
export type TransportTestOptions = { lookup?: ReturnType<typeof createSafeLookup>; port?: number; ca?: string }

export type PostWebhookInput = {
  url: string
  pinnedHost: string
  body: string
  headers: Record<string, string>
  timeoutMs: number
  testOptions?: TransportTestOptions
}
export type PostWebhook = (input: PostWebhookInput) => Promise<TransportResult>

const DNS_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EAI_NONAME', 'ENODATA', 'ESERVFAIL', 'ENONAME', 'ETIMEOUT', 'ECONNREFUSED_DNS'])

function isTlsError(code: string, message: string) {
  return code.startsWith('ERR_TLS') || code.startsWith('ERR_SSL') || code.startsWith('CERT_') || code.includes('CERT') || code.includes('SELF_SIGNED') || code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || /certificate|SSL|TLS/i.test(message)
}

export const postWebhookJson: PostWebhook = (input) => {
  let target: ValidatedWebhookUrl
  try { target = validateWebhookUrl(input.url) } catch { return Promise.resolve({ kind: 'not_sent', code: 'INVALID_URL' }) }
  if (target.host !== input.pinnedHost) return Promise.resolve({ kind: 'not_sent', code: 'HOST_MISMATCH' })
  const test = input.testOptions ?? {}
  return new Promise<TransportResult>((resolve) => {
    let written = false
    let settled = false
    const finish = (result: TransportResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    const req = httpsRequest({
      protocol: 'https:',
      hostname: target.host,
      servername: target.host,
      port: test.port ?? 443,
      path: target.path,
      method: 'POST',
      agent: false,
      lookup: (test.lookup ?? createSafeLookup()) as never,
      ...(test.ca ? { ca: test.ca } : {}),
      headers: { ...input.headers, Host: target.host, 'Content-Length': String(Buffer.byteLength(input.body)) },
    })
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('Timed out'), { code: 'HGI_TIMEOUT' })), input.timeoutMs)
    req.on('socket', (socket) => { socket.once('secureConnect', () => { written = true }) })
    req.on('response', (response) => {
      response.on('error', () => undefined)
      response.resume()
      const retryAfter = response.headers['retry-after']
      finish({ kind: 'response', status: response.statusCode ?? 0, retryAfter: typeof retryAfter === 'string' ? retryAfter : null })
    })
    req.on('error', (error: NodeJS.ErrnoException) => {
      const code = String(error.code ?? '')
      if (code === 'HGI_BLOCKED_ADDRESS') return finish({ kind: 'not_sent', code: 'BLOCKED_ADDRESS' })
      if (!written) {
        if (code === 'HGI_TIMEOUT') return finish({ kind: 'not_sent', code: 'CONNECT_TIMEOUT' })
        if (DNS_CODES.has(code)) return finish({ kind: 'not_sent', code: 'DNS_ERROR' })
        if (isTlsError(code, error.message ?? '')) return finish({ kind: 'not_sent', code: 'TLS_ERROR' })
        return finish({ kind: 'not_sent', code: 'CONNECT_ERROR' })
      }
      if (code === 'HGI_TIMEOUT') return finish({ kind: 'ambiguous', code: 'TIMEOUT' })
      if (code === 'ECONNRESET' || code === 'EPIPE' || /socket hang up/i.test(error.message ?? '')) return finish({ kind: 'ambiguous', code: 'CONNECTION_RESET' })
      return finish({ kind: 'ambiguous', code: 'NETWORK_ERROR' })
    })
    req.end(input.body)
  })
}

export type DeliveryErrorCode =
  | 'HTTP_ERROR' | 'RATE_LIMITED' | 'REDIRECT_REFUSED' | 'FIELD_TOO_LONG'
  | 'DNS_ERROR' | 'CONNECT_ERROR' | 'CONNECT_TIMEOUT' | 'TLS_ERROR' | 'BLOCKED_ADDRESS' | 'HOST_MISMATCH' | 'INVALID_URL'
  | 'TIMEOUT' | 'CONNECTION_RESET' | 'NETWORK_ERROR'

export type AttemptOutcome =
  | { kind: 'succeeded'; httpStatus: number; errorCode: null }
  | { kind: 'retry'; httpStatus: number | null; errorCode: DeliveryErrorCode; retryAfterMs: number | null }
  | { kind: 'failed'; httpStatus: number | null; errorCode: DeliveryErrorCode }
  | { kind: 'needs_review'; httpStatus: number | null; errorCode: DeliveryErrorCode }

export function retryAfterMs(header: string | null, now = Date.now()) {
  if (!header) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS)
  const at = Date.parse(header)
  return Number.isFinite(at) ? Math.min(Math.max(at - now, 0), MAX_RETRY_AFTER_MS) : null
}

/**
 * The retry table. Automatic retry only when the receiver certainly did not
 * act on the request: it never got the bytes (DNS failure, connection refused
 * or timed out before TLS was up), or it answered 429 (an explicit "rejected,
 * not processed, try later"). 5xx, 408, 425, timeouts and resets after the
 * request was written may already have triggered the workflow, so they become
 * needs_review and wait for a person. Redirects and other 4xx are failed.
 */
export function classifyTransportResult(result: TransportResult): AttemptOutcome {
  if (result.kind === 'response') {
    const status = result.status
    if (status >= 200 && status < 300) return { kind: 'succeeded', httpStatus: status, errorCode: null }
    if (status === 429) return { kind: 'retry', httpStatus: status, errorCode: 'RATE_LIMITED', retryAfterMs: retryAfterMs(result.retryAfter) }
    if (status >= 300 && status < 400) return { kind: 'failed', httpStatus: status, errorCode: 'REDIRECT_REFUSED' }
    if (status === 408 || status === 425 || status >= 500) return { kind: 'needs_review', httpStatus: status, errorCode: 'HTTP_ERROR' }
    return { kind: 'failed', httpStatus: status >= 100 && status <= 599 ? status : null, errorCode: 'HTTP_ERROR' }
  }
  if (result.kind === 'not_sent') {
    if (result.code === 'DNS_ERROR' || result.code === 'CONNECT_ERROR' || result.code === 'CONNECT_TIMEOUT') return { kind: 'retry', httpStatus: null, errorCode: result.code, retryAfterMs: null }
    return { kind: 'failed', httpStatus: null, errorCode: result.code }
  }
  return { kind: 'needs_review', httpStatus: null, errorCode: result.code }
}
