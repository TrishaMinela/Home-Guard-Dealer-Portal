// Prairie Home Alliance (dealer slug psw) direct HubSpot webhook settings.
// Saving a URL never turns delivery on. Turning it on is a separate, confirmed
// step, and the Door Builder also needs DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED=true.
// 'validate' and 'save' send nothing to the webhook (validate is a dry run: URL
// rules plus a DNS lookup of the host). The only action that POSTs is 'resend',
// which a Super Admin must confirm, for one needs-review or failed delivery.
// Tests load this module directly.
import { createHash } from 'node:crypto'
import { classifyTransportResult, validateWebhookUrl, type AttemptOutcome, type HostCheck, type PostWebhook } from './safeWebhookTransport.js'

export const HUBSPOT_DESTINATION_TYPE = 'hubspot_webhook' as const
export const PHA_HUBSPOT_PAYLOAD_FORMAT = 'hubspot_pha_v1' as const
export const PHA_HUBSPOT_DEALER_SLUGS: ReadonlySet<string> = new Set(['psw'])
export const ENABLE_CONFIRMATION = 'TURN ON HUBSPOT DELIVERY'
export const RESEND_CONFIRMATION = 'RESEND THIS LEAD'
export const RESEND_TIMEOUT_MS = 8_000
const PHA_FIELDS = ['submitted_at', 'first_name', 'last_name', 'email', 'phone', 'postal_code', 'notes', 'source_brand', 'door_configuration', 'door_finish', 'door_hardware']

export const WEBHOOK_URL_RULES = 'Enter a public HTTPS webhook address: https only, no port other than 443, no user name or password, no # fragment, a host name (not an IP address or localhost), at most 2048 characters.'

export type WebhookEnvelope = { ciphertext: string; iv: string; authTag: string; keyVersion: number }

/** Generic rules, no host allowlist (the real endpoint is not known yet). Returns the normalised URL. */
export function validateHubSpotWebhookUrl(input: unknown): string {
  return validateWebhookUrl(input).href
}

export function webhookFingerprint(webhookUrl: string) {
  return createHash('sha256').update(validateHubSpotWebhookUrl(webhookUrl)).digest('hex')
}

/** Host only. The whole path and query are hidden because any part may carry the secret. */
export function maskHubSpotWebhookUrl(webhookUrl: string) {
  const { host } = validateWebhookUrl(webhookUrl)
  return `https://${host}/••••`
}

export type HubSpotDestinationRecord = {
  id: string
  dealerId: string
  maskedUrl: string
  pinnedHost: string
  enabled: boolean
  payloadFormat: string
  updatedAt: string
  enabledAt: string | null
  lastSuccessAt: string | null
  lastSuccessHttpStatus: number | null
  lastFailureAt: string | null
  lastFailureHttpStatus: number | null
  lastFailureErrorCode: string | null
}

export type HubSpotDeliveryStatus = 'attempting' | 'succeeded' | 'failed' | 'needs_review'

export type HubSpotDeliveryRecord = {
  id: string
  submissionId: string
  attemptNumber: number
  deliveryStatus: HubSpotDeliveryStatus
  httpStatus: number | null
  errorCode: string | null
  attemptedAt: string
  /** needs_review, or an attempt whose lease ran out without a result. */
  needsReview: boolean
  resentFromDeliveryId: string | null
  /** false when a resend would be refused (FIELD_TOO_LONG: the payload is over 500 characters). */
  canResend: boolean
}

export type HubSpotAuditRecord = { id: string; action: 'saved' | 'replaced' | 'removed' | 'enabled' | 'disabled' | 'resent'; maskedUrl: string | null; createdAt: string }

export type StoredSecret = { id: string; enabled: boolean; pinnedHost: string; maskedUrl: string; envelope: WebhookEnvelope }
export type ResendClaim = { deliveryId: string; attemptNumber: number; submissionId: string; payload: unknown }

export type HubSpotDestinationStore = {
  findDealer(dealerId: string): Promise<{ id: string; slug: string; companyName: string } | null>
  findDestination(dealerId: string): Promise<HubSpotDestinationRecord | null>
  /** Inserts or replaces the URL. Always leaves the destination turned off. */
  writeDestination(input: { dealerId: string; actorUserId: string; envelope: WebhookEnvelope; maskedUrl: string; pinnedHost: string }): Promise<'saved' | 'replaced'>
  removeDestination(input: { dealerId: string; actorUserId: string }): Promise<boolean>
  setEnabled(input: { dealerId: string; actorUserId: string; enabled: boolean }): Promise<boolean>
  listDeliveries(dealerId: string): Promise<HubSpotDeliveryRecord[]>
  listNeedsReview(dealerId: string): Promise<HubSpotDeliveryRecord[]>
  /** Latest attempt per submission, when that attempt failed. */
  listFailed(dealerId: string): Promise<HubSpotDeliveryRecord[]>
  listAudit(dealerId: string): Promise<HubSpotAuditRecord[]>
  /** Server only: the encrypted URL for a resend. Never returned to the browser. */
  findSecret(dealerId: string): Promise<StoredSecret | null>
  /** claim_dealer_lead_webhook_resend. null when the delivery may not be resent. */
  claimResend(input: { dealerId: string; deliveryId: string; fingerprint: string; actorUserId: string }): Promise<ResendClaim | null>
  finishResend(input: { dealerId: string; destinationId: string; deliveryId: string; outcome: AttemptOutcome; actorUserId: string; maskedUrl: string }): Promise<void>
}

export class HubSpotStorageUnavailable extends Error {
  constructor() { super('HubSpot webhook storage is not available.') }
}

type Authorization = { authorized: true; userId: string } | { authorized: false; status: number; message: string }

export type HubSpotWebhookCommand = {
  method: string
  dealerId: string
  action?: unknown
  webhookUrl?: unknown
  enabled?: unknown
  confirm?: unknown
  deliveryId?: unknown
  authorization: string | undefined
  authorize: (authorization: string | undefined) => Promise<Authorization>
  store: HubSpotDestinationStore
  encryptionKey: string | undefined
  encrypt: (plaintext: { destinationType: typeof HUBSPOT_DESTINATION_TYPE; webhookUrl: string }, key: string) => WebhookEnvelope
  decrypt: (envelope: WebhookEnvelope, key: string) => Record<string, unknown>
  /** DNS check of the host (no request to the webhook). */
  checkHost: (host: string) => Promise<HostCheck>
  /** SSRF-safe sender. Used only by the confirmed 'resend' action. */
  post: PostWebhook
}

type Result = { status: number; body: Record<string, unknown> }
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function hubSpotKeyConfigured(value: string | undefined) {
  if (!value) return false
  try { return Buffer.from(value, 'base64').byteLength === 32 } catch { return false }
}

async function snapshot(store: HubSpotDestinationStore, dealerId: string, encryptionConfigured: boolean, extra?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const [destination, deliveries, needsReview, failed, audit] = await Promise.all([store.findDestination(dealerId), store.listDeliveries(dealerId), store.listNeedsReview(dealerId), store.listFailed(dealerId), store.listAudit(dealerId)])
  return {
    available: true,
    storageReady: true,
    encryptionConfigured,
    payloadFormat: PHA_HUBSPOT_PAYLOAD_FORMAT,
    destination,
    deliveries,
    needsReview,
    failed,
    audit,
    ...(extra ?? {}),
  }
}

type CheckedUrl = { ok: true; href: string; host: string; maskedUrl: string } | { ok: false; status: number; error: string }

async function checkUrl(command: HubSpotWebhookCommand): Promise<CheckedUrl> {
  let href: string
  let host: string
  try { ({ href, host } = validateWebhookUrl(command.webhookUrl)) } catch { return { ok: false, status: 400, error: WEBHOOK_URL_RULES } }
  const resolved = await command.checkHost(host).catch((): HostCheck => ({ ok: false, reason: 'DNS_ERROR' }))
  if (!resolved.ok) {
    return { ok: false, status: 400, error: resolved.reason === 'BLOCKED_ADDRESS'
      ? 'That host points to a private, loopback, link-local or internal address, so it cannot be used.'
      : 'That host could not be found in DNS. Check the address and try again.' }
  }
  return { ok: true, href, host, maskedUrl: maskHubSpotWebhookUrl(href) }
}

function isPhaPayload(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value)
  return keys.length === PHA_FIELDS.length && PHA_FIELDS.every((key, index) => keys[index] === key && typeof (value as Record<string, unknown>)[key] === 'string')
}

export async function executeHubSpotWebhookRequest(command: HubSpotWebhookCommand): Promise<Result> {
  if (command.method !== 'GET' && command.method !== 'POST') return { status: 405, body: { error: 'Method not allowed.' } }
  const auth = await command.authorize(command.authorization)
  if (!auth.authorized) return { status: auth.status, body: { error: auth.message } }
  if (!UUID_PATTERN.test(command.dealerId)) return { status: 400, body: { error: 'Dealer is invalid.' } }
  const encryptionConfigured = hubSpotKeyConfigured(command.encryptionKey)
  try {
    const dealer = await command.store.findDealer(command.dealerId)
    if (!dealer) return { status: 404, body: { error: 'Dealer not found.' } }
    if (!PHA_HUBSPOT_DEALER_SLUGS.has(dealer.slug)) {
      return command.method === 'GET'
        ? { status: 200, body: { available: false } }
        : { status: 403, body: { error: 'Direct HubSpot delivery is only set up for Prairie Home Alliance.' } }
    }
    if (command.method === 'GET') return { status: 200, body: await snapshot(command.store, dealer.id, encryptionConfigured) }

    if (command.action === 'validate') {
      // Dry run: nothing is saved and nothing is sent to the webhook.
      const checked = await checkUrl(command)
      const validation = checked.ok
        ? { valid: true, pinnedHost: checked.host, maskedUrl: checked.maskedUrl, message: 'This address passes every check. Nothing was saved and nothing was sent.' }
        : { valid: false, message: checked.error }
      return { status: 200, body: await snapshot(command.store, dealer.id, encryptionConfigured, { validation }) }
    }
    if (command.action === 'save') {
      if (!encryptionConfigured || !command.encryptionKey) return { status: 503, body: { error: 'Webhook encryption is not configured, so the URL was not saved.' } }
      const checked = await checkUrl(command)
      if (!checked.ok) return { status: checked.status, body: { error: checked.error } }
      const envelope = command.encrypt({ destinationType: HUBSPOT_DESTINATION_TYPE, webhookUrl: checked.href }, command.encryptionKey)
      const outcome = await command.store.writeDestination({ dealerId: dealer.id, actorUserId: auth.userId, envelope, maskedUrl: checked.maskedUrl, pinnedHost: checked.host })
      return { status: 200, body: await snapshot(command.store, dealer.id, encryptionConfigured, { notice: `HubSpot webhook ${outcome} and pinned to ${checked.host}. Delivery is off until it is turned on.` }) }
    }
    if (command.action === 'remove') {
      if (command.confirm !== true) return { status: 400, body: { error: 'Confirm removing the HubSpot webhook.' } }
      const removed = await command.store.removeDestination({ dealerId: dealer.id, actorUserId: auth.userId })
      return { status: 200, body: await snapshot(command.store, dealer.id, encryptionConfigured, { notice: removed ? 'HubSpot webhook removed. Nothing will be sent to HubSpot.' : 'No HubSpot webhook was saved.' }) }
    }
    if (command.action === 'set-enabled') {
      if (typeof command.enabled !== 'boolean') return { status: 400, body: { error: 'Choose on or off.' } }
      if (command.enabled && command.confirm !== ENABLE_CONFIRMATION) return { status: 400, body: { error: `Type ${ENABLE_CONFIRMATION} to turn delivery on.` } }
      const changed = await command.store.setEnabled({ dealerId: dealer.id, actorUserId: auth.userId, enabled: command.enabled })
      if (!changed) return { status: 409, body: { error: 'Save a HubSpot webhook first.' } }
      return { status: 200, body: await snapshot(command.store, dealer.id, encryptionConfigured, { notice: command.enabled
        ? 'HubSpot delivery is on for this dealer. Leads are sent only while the Door Builder switch is also on.'
        : 'HubSpot delivery is off. Zapier and email are unchanged.' }) }
    }
    if (command.action === 'resend') {
      if (command.confirm !== RESEND_CONFIRMATION) return { status: 400, body: { error: 'Confirm the resend first.' } }
      if (typeof command.deliveryId !== 'string' || !UUID_PATTERN.test(command.deliveryId)) return { status: 400, body: { error: 'Delivery is invalid.' } }
      if (!encryptionConfigured || !command.encryptionKey) return { status: 503, body: { error: 'Webhook encryption is not configured.' } }
      const secret = await command.store.findSecret(dealer.id)
      if (!secret) return { status: 409, body: { error: 'Save a HubSpot webhook first.' } }
      if (!secret.enabled) return { status: 409, body: { error: 'Turn HubSpot delivery on before resending.' } }
      let href: string
      try {
        const plain = command.decrypt(secret.envelope, command.encryptionKey)
        if (plain.destinationType !== HUBSPOT_DESTINATION_TYPE) throw new Error('UNREADABLE')
        const checked = validateWebhookUrl(plain.webhookUrl)
        if (checked.host !== secret.pinnedHost) throw new Error('HOST_MISMATCH')
        href = checked.href
      } catch {
        return { status: 409, body: { error: 'The saved HubSpot webhook could not be read. Save it again.' } }
      }
      const claim = await command.store.claimResend({ dealerId: dealer.id, deliveryId: command.deliveryId, fingerprint: webhookFingerprint(href), actorUserId: auth.userId })
      if (!claim) return { status: 409, body: { error: 'This delivery cannot be resent: it was already accepted, a newer attempt exists, it is too long, it is still in progress, or the webhook address has changed since.' } }
      let outcome: AttemptOutcome
      if (!isPhaPayload(claim.payload)) outcome = { kind: 'failed', httpStatus: null, errorCode: 'HTTP_ERROR' }
      else {
        try {
          const result = classifyTransportResult(await command.post({
            url: href,
            pinnedHost: secret.pinnedHost,
            body: JSON.stringify(claim.payload),
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': claim.submissionId },
            timeoutMs: RESEND_TIMEOUT_MS,
          }))
          // A manual resend is one attempt. Anything retryable is recorded as failed.
          outcome = result.kind === 'retry' ? { kind: 'failed', httpStatus: result.httpStatus, errorCode: result.errorCode } : result
        } catch {
          outcome = { kind: 'needs_review', httpStatus: null, errorCode: 'NETWORK_ERROR' }
        }
      }
      await command.store.finishResend({ dealerId: dealer.id, destinationId: secret.id, deliveryId: claim.deliveryId, outcome, actorUserId: auth.userId, maskedUrl: secret.maskedUrl })
      const notice = outcome.kind === 'succeeded' ? `HubSpot accepted the resend (HTTP ${outcome.httpStatus}).`
        : outcome.kind === 'needs_review' ? 'The resend result is unclear (HubSpot may have received it). It is listed under Needs review; check HubSpot before resending again.'
        : `The resend failed (${outcome.errorCode}${outcome.httpStatus ? `, HTTP ${outcome.httpStatus}` : ''}).`
      return { status: 200, body: await snapshot(command.store, dealer.id, encryptionConfigured, { notice }) }
    }
    return { status: 400, body: { error: 'Unknown action.' } }
  } catch (error) {
    if (error instanceof HubSpotStorageUnavailable) {
      return command.method === 'GET'
        ? { status: 200, body: { available: true, storageReady: false, encryptionConfigured } }
        : { status: 409, body: { error: 'The HubSpot webhook tables are not set up yet. The database change has not been applied.' } }
    }
    return { status: 500, body: { error: 'HubSpot webhook settings could not be loaded. Please try again.' } }
  }
}
