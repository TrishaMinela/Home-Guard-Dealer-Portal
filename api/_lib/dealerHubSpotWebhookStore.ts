import { TEST_ID } from './pswOneTimeTest.js'
import { HUBSPOT_DESTINATION_TYPE, HubSpotStorageUnavailable, PHA_HUBSPOT_PAYLOAD_FORMAT, type HubSpotAuditRecord, type HubSpotDeliveryRecord, type HubSpotDeliveryStatus, type HubSpotDestinationRecord, type HubSpotDestinationStore } from './dealerHubSpotWebhookPolicy.js'

type StorageError = { code?: string; message?: string } | null
type StorageResult<T> = { data: T; error: StorageError }
type Filter = PromiseLike<StorageResult<Record<string, unknown>[]>> & {
  eq(column: string, value: string): Filter
  order(column: string, options: { ascending: boolean }): Filter
  limit(count: number): Filter
  select(columns: string): Filter
  maybeSingle(): Promise<StorageResult<Record<string, unknown> | null>>
  single(): Promise<StorageResult<Record<string, unknown>>>
}
export type HubSpotAdminClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<StorageResult<Record<string, unknown>[] | null>>
  from(table: string): {
    select(columns: string): Filter
    insert(values: Record<string, unknown>): Filter
    update(values: Record<string, unknown>): Filter
    delete(): Filter
  }
}

const DESTINATIONS = 'dealer_lead_webhook_destinations'
const AUDIT = 'dealer_lead_webhook_destination_audit'
const DELIVERIES = 'dealer_lead_webhook_destination_deliveries'
const PUBLIC_COLUMNS = 'id,dealer_id,masked_url,webhook_host,enabled,payload_format,updated_at,enabled_at,last_success_at,last_success_http_status,last_failure_at,last_failure_http_status,last_failure_error_code'

function unwrap<T>(result: StorageResult<T>): T {
  if (result.error) {
    if (result.error.code === 'PGRST205' || /schema cache/i.test(result.error.message ?? '')) throw new HubSpotStorageUnavailable()
    throw new Error('HubSpot webhook storage request failed.')
  }
  return result.data
}
const text = (value: unknown) => typeof value === 'string' ? value : null
const status = (value: unknown) => typeof value === 'number' && value >= 100 && value <= 599 ? value : null

function destination(row: Record<string, unknown>): HubSpotDestinationRecord {
  return {
    id: String(row.id), dealerId: String(row.dealer_id), maskedUrl: String(row.masked_url), pinnedHost: String(row.webhook_host ?? ''), enabled: row.enabled === true,
    payloadFormat: String(row.payload_format), updatedAt: String(row.updated_at), enabledAt: text(row.enabled_at),
    lastSuccessAt: text(row.last_success_at), lastSuccessHttpStatus: status(row.last_success_http_status),
    lastFailureAt: text(row.last_failure_at), lastFailureHttpStatus: status(row.last_failure_http_status), lastFailureErrorCode: text(row.last_failure_error_code),
  }
}

const DELIVERY_COLUMNS = 'id,submission_id,attempt_number,delivery_status,http_status,error_code,attempted_at,lease_expires_at,resent_from_delivery_id'
const STATUSES: readonly HubSpotDeliveryStatus[] = ['attempting', 'succeeded', 'failed', 'needs_review']

export function deliveryRecord(row: Record<string, unknown>, now = Date.now()): HubSpotDeliveryRecord {
  const deliveryStatus = STATUSES.includes(row.delivery_status as HubSpotDeliveryStatus) ? row.delivery_status as HubSpotDeliveryStatus : 'failed'
  const lease = typeof row.lease_expires_at === 'string' ? Date.parse(row.lease_expires_at) : NaN
  return {
    id: String(row.id), submissionId: String(row.submission_id), attemptNumber: Number(row.attempt_number),
    deliveryStatus, httpStatus: status(row.http_status), errorCode: text(row.error_code), attemptedAt: String(row.attempted_at),
    needsReview: deliveryStatus === 'needs_review' || (deliveryStatus === 'attempting' && Number.isFinite(lease) && lease < now),
    resentFromDeliveryId: text(row.resent_from_delivery_id),
    canResend: row.submission_id !== TEST_ID && text(row.error_code) !== 'FIELD_TOO_LONG',
  }
}

/**
 * The newest attempt of each submission, when that newest attempt failed (so the
 * lead was not accepted later and nobody resent it yet). Older failed attempts
 * that were followed by a retry are left out.
 */
export function latestFailed(rows: HubSpotDeliveryRecord[], all: HubSpotDeliveryRecord[]) {
  const newest = new Map<string, number>()
  for (const row of all) newest.set(row.submissionId, Math.max(newest.get(row.submissionId) ?? 0, row.attemptNumber))
  return rows.filter((row) => row.deliveryStatus === 'failed' && newest.get(row.submissionId) === row.attemptNumber)
}

export function createSupabaseHubSpotDestinationStore(admin: HubSpotAdminClient): HubSpotDestinationStore {
  const current = async (dealerId: string) => unwrap(await admin.from(DESTINATIONS).select('id,masked_url,enabled').eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).maybeSingle())
  const audit = async (values: { destinationId: string | null; dealerId: string; actorUserId: string; action: HubSpotAuditRecord['action']; maskedUrl: string | null }) => {
    unwrap(await admin.from(AUDIT).insert({
      destination_id: values.destinationId, dealer_id: values.dealerId, destination_type: HUBSPOT_DESTINATION_TYPE,
      actor_user_id: values.actorUserId, action: values.action, masked_url: values.maskedUrl,
    }))
  }
  return {
    async findDealer(dealerId) {
      const row = unwrap(await admin.from('dealers').select('id,company_name,slug').eq('id', dealerId).maybeSingle())
      return row?.id && row.slug ? { id: String(row.id), slug: String(row.slug), companyName: String(row.company_name ?? '') } : null
    },
    async findDestination(dealerId) {
      const row = unwrap(await admin.from(DESTINATIONS).select(PUBLIC_COLUMNS).eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).maybeSingle())
      return row ? destination(row) : null
    },
    async writeDestination({ dealerId, actorUserId, envelope, maskedUrl, pinnedHost }) {
      const existing = await current(dealerId)
      const values = {
        masked_url: maskedUrl, webhook_host: pinnedHost, webhook_ciphertext: envelope.ciphertext, webhook_iv: envelope.iv, webhook_auth_tag: envelope.authTag,
        credential_key_version: envelope.keyVersion, payload_format: PHA_HUBSPOT_PAYLOAD_FORMAT,
        enabled: false, enabled_at: null, enabled_by: null, updated_by: actorUserId, updated_at: new Date().toISOString(),
      }
      const id = existing?.id
        ? String(unwrap(await admin.from(DESTINATIONS).update(values).eq('id', String(existing.id)).eq('dealer_id', dealerId).select('id').single()).id)
        : String(unwrap(await admin.from(DESTINATIONS).insert({ ...values, dealer_id: dealerId, destination_type: HUBSPOT_DESTINATION_TYPE, created_by: actorUserId }).select('id').single()).id)
      await audit({ destinationId: id, dealerId, actorUserId, action: existing ? 'replaced' : 'saved', maskedUrl })
      return existing ? 'replaced' : 'saved'
    },
    async removeDestination({ dealerId, actorUserId }) {
      const existing = await current(dealerId)
      if (!existing?.id) return false
      await audit({ destinationId: String(existing.id), dealerId, actorUserId, action: 'removed', maskedUrl: text(existing.masked_url) })
      unwrap(await admin.from(DESTINATIONS).delete().eq('id', String(existing.id)).eq('dealer_id', dealerId))
      return true
    },
    async setEnabled({ dealerId, actorUserId, enabled }) {
      const existing = await current(dealerId)
      if (!existing?.id) return false
      const now = new Date().toISOString()
      unwrap(await admin.from(DESTINATIONS).update(enabled
        ? { enabled: true, enabled_at: now, enabled_by: actorUserId, updated_by: actorUserId, updated_at: now }
        : { enabled: false, updated_by: actorUserId, updated_at: now }).eq('id', String(existing.id)).eq('dealer_id', dealerId))
      await audit({ destinationId: String(existing.id), dealerId, actorUserId, action: enabled ? 'enabled' : 'disabled', maskedUrl: text(existing.masked_url) })
      return true
    },
    async listDeliveries(dealerId) {
      const rows = unwrap(await admin.from(DELIVERIES).select(DELIVERY_COLUMNS).eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).order('attempted_at', { ascending: false }).limit(25))
      return rows.map((row) => deliveryRecord(row))
    },
    async listNeedsReview(dealerId) {
      const [review, attempting] = await Promise.all([
        admin.from(DELIVERIES).select(DELIVERY_COLUMNS).eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).eq('delivery_status', 'needs_review').order('attempted_at', { ascending: false }).limit(50),
        admin.from(DELIVERIES).select(DELIVERY_COLUMNS).eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).eq('delivery_status', 'attempting').order('attempted_at', { ascending: false }).limit(50),
      ])
      return [...unwrap(review), ...unwrap(attempting)].map((row) => deliveryRecord(row)).filter((row) => row.needsReview)
        .sort((a, b) => b.attemptedAt.localeCompare(a.attemptedAt))
    },
    async listFailed(dealerId) {
      const failed = unwrap(await admin.from(DELIVERIES).select(DELIVERY_COLUMNS).eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).eq('delivery_status', 'failed').order('attempted_at', { ascending: false }).limit(50)).map((row) => deliveryRecord(row))
      if (!failed.length) return []
      // Every attempt of those submissions, to drop failed attempts that a later retry followed.
      const recent = unwrap(await admin.from(DELIVERIES).select('submission_id,attempt_number,delivery_status').eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).order('attempted_at', { ascending: false }).limit(500))
      const all = recent.map((row) => ({ submissionId: String(row.submission_id), attemptNumber: Number(row.attempt_number) } as HubSpotDeliveryRecord))
      return latestFailed(failed, all)
    },
    async findSecret(dealerId) {
      const row = unwrap(await admin.from(DESTINATIONS).select('id,enabled,webhook_host,masked_url,webhook_ciphertext,webhook_iv,webhook_auth_tag,credential_key_version').eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).maybeSingle())
      if (!row?.id) return null
      return {
        id: String(row.id), enabled: row.enabled === true, pinnedHost: String(row.webhook_host ?? ''), maskedUrl: String(row.masked_url ?? ''),
        envelope: { ciphertext: String(row.webhook_ciphertext ?? ''), iv: String(row.webhook_iv ?? ''), authTag: String(row.webhook_auth_tag ?? ''), keyVersion: Number(row.credential_key_version) },
      }
    },
    async claimResend({ dealerId, deliveryId, fingerprint, actorUserId }) {
      const owned = unwrap(await admin.from(DELIVERIES).select('id').eq('id', deliveryId).eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).maybeSingle())
      if (!owned) return null
      const rows = unwrap(await admin.rpc('claim_dealer_lead_webhook_resend', { p_delivery_id: deliveryId, p_destination_fingerprint: fingerprint, p_requested_by: actorUserId }))
      const row = rows?.[0]
      if (!row?.new_delivery_id) return null
      return { deliveryId: String(row.new_delivery_id), attemptNumber: Number(row.resend_attempt_number), submissionId: String(row.resend_submission_id), payload: row.resend_payload }
    },
    async finishResend({ dealerId, destinationId, deliveryId, outcome, actorUserId, maskedUrl }) {
      const now = new Date().toISOString()
      unwrap(await admin.from(DELIVERIES).update({ delivery_status: outcome.kind, http_status: outcome.httpStatus, error_code: outcome.errorCode, lease_expires_at: null, updated_at: now }).eq('id', deliveryId).eq('dealer_id', dealerId))
      unwrap(await admin.from(DESTINATIONS).update(outcome.kind === 'succeeded'
        ? { last_success_at: now, last_success_http_status: outcome.httpStatus }
        : { last_failure_at: now, last_failure_http_status: outcome.httpStatus, last_failure_error_code: outcome.errorCode }).eq('id', destinationId).eq('dealer_id', dealerId))
      await audit({ destinationId, dealerId, actorUserId, action: 'resent', maskedUrl })
    },
    async listAudit(dealerId) {
      const rows = unwrap(await admin.from(AUDIT).select('id,action,masked_url,created_at').eq('dealer_id', dealerId).eq('destination_type', HUBSPOT_DESTINATION_TYPE).order('created_at', { ascending: false }).limit(25))
      return rows.flatMap((row): HubSpotAuditRecord[] => {
        const action = row.action
        if (action !== 'saved' && action !== 'replaced' && action !== 'removed' && action !== 'enabled' && action !== 'disabled' && action !== 'resent') return []
        return [{ id: String(row.id), action, maskedUrl: text(row.masked_url), createdAt: String(row.created_at) }]
      })
    },
  }
}
