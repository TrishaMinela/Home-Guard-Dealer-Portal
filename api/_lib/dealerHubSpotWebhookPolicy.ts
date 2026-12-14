// Prairie Home Alliance (dealer slug psw) direct HubSpot webhook settings.
// Saving a URL never turns delivery on. Turning it on is a separate, confirmed
// step, and the Door Builder also needs DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED=true.
// Nothing here sends anything to HubSpot. Tests load this module directly.

export const HUBSPOT_DESTINATION_TYPE = 'hubspot_webhook' as const
export const PHA_HUBSPOT_PAYLOAD_FORMAT = 'hubspot_pha_v1' as const
export const PHA_HUBSPOT_DEALER_SLUGS: ReadonlySet<string> = new Set(['psw'])
export const ENABLE_CONFIRMATION = 'TURN ON HUBSPOT DELIVERY'

const HUBSPOT_HOSTS = ['hubapi.com', 'hubspot.com']

export type WebhookEnvelope = { ciphertext: string; iv: string; authTag: string; keyVersion: number }

export function validateHubSpotWebhookUrl(input: unknown): string {
  if (typeof input !== 'string') throw new Error('INVALID_WEBHOOK')
  const trimmed = input.trim()
  if (!trimmed || trimmed.length > 2048 || /[\s\\]/.test(trimmed) || trimmed.includes('#')) throw new Error('INVALID_WEBHOOK')
  let url: URL
  try { url = new URL(trimmed) } catch { throw new Error('INVALID_WEBHOOK') }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) throw new Error('INVALID_WEBHOOK')
  const host = url.hostname.toLowerCase()
  if (!HUBSPOT_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) throw new Error('INVALID_WEBHOOK')
  return url.href
}

/** Host and first path segment only. The rest of the path and any query are hidden. */
export function maskHubSpotWebhookUrl(webhookUrl: string) {
  const url = new URL(validateHubSpotWebhookUrl(webhookUrl))
  const first = url.pathname.split('/').filter(Boolean)[0]
  const masked = `https://${url.hostname}/${first ? `${first.slice(0, 40)}/` : ''}••••`
  return masked.length <= 200 ? masked : `https://${url.hostname.slice(0, 150)}/••••`
}

export type HubSpotDestinationRecord = {
  id: string
  dealerId: string
  maskedUrl: string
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

export type HubSpotDeliveryRecord = {
  id: string
  submissionId: string
  attemptNumber: number
  deliveryStatus: 'attempting' | 'succeeded' | 'failed'
  httpStatus: number | null
  errorCode: string | null
  attemptedAt: string
}

export type HubSpotAuditRecord = { id: string; action: 'saved' | 'replaced' | 'removed' | 'enabled' | 'disabled'; maskedUrl: string | null; createdAt: string }

export type HubSpotDestinationStore = {
  findDealer(dealerId: string): Promise<{ id: string; slug: string; companyName: string } | null>
  findDestination(dealerId: string): Promise<HubSpotDestinationRecord | null>
  /** Inserts or replaces the URL. Always leaves the destination turned off. */
  writeDestination(input: { dealerId: string; actorUserId: string; envelope: WebhookEnvelope; maskedUrl: string }): Promise<'saved' | 'replaced'>
  removeDestination(input: { dealerId: string; actorUserId: string }): Promise<boolean>
  setEnabled(input: { dealerId: string; actorUserId: string; enabled: boolean }): Promise<boolean>
  listDeliveries(dealerId: string): Promise<HubSpotDeliveryRecord[]>
  listAudit(dealerId: string): Promise<HubSpotAuditRecord[]>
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
  authorization: string | undefined
  authorize: (authorization: string | undefined) => Promise<Authorization>
  store: HubSpotDestinationStore
  encryptionKey: string | undefined
  encrypt: (plaintext: { destinationType: typeof HUBSPOT_DESTINATION_TYPE; webhookUrl: string }, key: string) => WebhookEnvelope
}

type Result = { status: number; body: Record<string, unknown> }
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function hubSpotKeyConfigured(value: string | undefined) {
  if (!value) return false
  try { return Buffer.from(value, 'base64').byteLength === 32 } catch { return false }
}

async function snapshot(store: HubSpotDestinationStore, dealerId: string, encryptionConfigured: boolean, notice?: string): Promise<Record<string, unknown>> {
  const [destination, deliveries, audit] = await Promise.all([store.findDestination(dealerId), store.listDeliveries(dealerId), store.listAudit(dealerId)])
  return {
    available: true,
    storageReady: true,
    encryptionConfigured,
    payloadFormat: PHA_HUBSPOT_PAYLOAD_FORMAT,
    destination,
    deliveries,
    audit,
    ...(notice ? { notice } : {}),
  }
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

    if (command.action === 'save') {
      if (!encryptionConfigured || !command.encryptionKey) return { status: 503, body: { error: 'Webhook encryption is not configured, so the URL was not saved.' } }
      let webhookUrl: string
      try { webhookUrl = validateHubSpotWebhookUrl(command.webhookUrl) }
      catch { return { status: 400, body: { error: 'Enter the HTTPS webhook URL from HubSpot (an address on hubapi.com or hubspot.com).' } } }
      const envelope = command.encrypt({ destinationType: HUBSPOT_DESTINATION_TYPE, webhookUrl }, command.encryptionKey)
      const outcome = await command.store.writeDestination({ dealerId: dealer.id, actorUserId: auth.userId, envelope, maskedUrl: maskHubSpotWebhookUrl(webhookUrl) })
      return { status: 200, body: await snapshot(command.store, dealer.id, encryptionConfigured, `HubSpot webhook ${outcome}. Delivery is off until it is turned on.`) }
    }
    if (command.action === 'remove') {
      if (command.confirm !== true) return { status: 400, body: { error: 'Confirm removing the HubSpot webhook.' } }
      const removed = await command.store.removeDestination({ dealerId: dealer.id, actorUserId: auth.userId })
      return { status: 200, body: await snapshot(command.store, dealer.id, encryptionConfigured, removed ? 'HubSpot webhook removed. Nothing will be sent to HubSpot.' : 'No HubSpot webhook was saved.') }
    }
    if (command.action === 'set-enabled') {
      if (typeof command.enabled !== 'boolean') return { status: 400, body: { error: 'Choose on or off.' } }
      if (command.enabled && command.confirm !== ENABLE_CONFIRMATION) return { status: 400, body: { error: `Type ${ENABLE_CONFIRMATION} to turn delivery on.` } }
      const changed = await command.store.setEnabled({ dealerId: dealer.id, actorUserId: auth.userId, enabled: command.enabled })
      if (!changed) return { status: 409, body: { error: 'Save a HubSpot webhook first.' } }
      return { status: 200, body: await snapshot(command.store, dealer.id, encryptionConfigured, command.enabled
        ? 'HubSpot delivery is on for this dealer. Leads are sent only while the Door Builder switch is also on.'
        : 'HubSpot delivery is off. Zapier and email are unchanged.') }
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
