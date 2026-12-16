/**
 * Door Builder draft #68 (commit cc4c10d) stores the quote checkbox on the lead
 * as door_configuration.contactConsent:
 *   { accepted: boolean, wording: string, recordedAt: string }
 * The wording it records is CONTACT_CONSENT_WORDING. This is about the quote.
 * It is not marketing permission, and it is never sent as a Lead Perfection opt-in.
 */
export const CONTACT_CONSENT_WORDING = 'I agree to be contacted about this door configuration.'

export type QuoteContactStatus = 'Checked' | 'Unchecked' | 'Not captured'

export type QuoteContactDisplay = {
  status: QuoteContactStatus
  wording: string | null
  recordedAt: string | null
}

const NOT_CAPTURED: QuoteContactDisplay = { status: 'Not captured', wording: null, recordedAt: null }

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/**
 * A saved answer is contactConsent on the door configuration, with or without the
 * schemaVersion wrapper. Door Builder omits the key when there is no answer.
 * A missing key, a null configuration, or a malformed value is Not captured.
 */
export function readQuoteContactConsent(doorConfiguration: unknown): QuoteContactDisplay {
  const record = recordOf(recordOf(doorConfiguration)?.contactConsent)
  if (!record) return NOT_CAPTURED
  const { accepted, wording, recordedAt } = record
  if (typeof accepted !== 'boolean') return NOT_CAPTURED
  if (typeof wording !== 'string' || !wording.trim()) return NOT_CAPTURED
  if (typeof recordedAt !== 'string' || !recordedAt.trim() || Number.isNaN(Date.parse(recordedAt))) return NOT_CAPTURED
  return {
    status: accepted ? 'Checked' : 'Unchecked',
    wording: wording.trim(),
    recordedAt: recordedAt.trim(),
  }
}
