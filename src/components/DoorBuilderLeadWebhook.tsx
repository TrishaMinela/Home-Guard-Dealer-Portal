import { useCallback, useEffect, useId, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { ZAPIER_TEST_ACCEPTED_NOTE } from '../utils/doorBuilderZapierPayload'
import { ConfirmationModal } from './ConfirmationModal'
import { DealerCardIcon, DealerOutlineIcon } from './DealerOutlineIcon'
import { explainPreviewConfiguration, previewConfigurationNotice } from '../utils/previewConfiguration'

type WebhookState = {
  status: 'configured' | 'not_configured'
  maskedUrl: string | null
  updatedAt: string | null
  lastSuccessAt: string | null
  lastSuccessHttpStatus: number | null
  lastFailureAt: string | null
  lastFailureHttpStatus: number | null
  lastTestAt: string | null
  lastTestHttpStatus: number | null
}
type AuditEntry = { id: string; action: string; maskedUrl: string | null; httpStatus: number | null; testSubmissionId?: string | null; createdAt: string }
type FailureRow = { id: string; submissionId: string; attemptNumber: number; httpStatus: number | null; attemptedAt: string; canRetry: boolean; blockedReason: string | null }
export type WebhookTestResult = {
  accepted: boolean
  httpStatus: number | null
  testedAt?: string
  message: string
  zapierStatus?: string | null
  zapierId?: string | null
  payload?: Record<string, unknown>
}
type ApiResponse = {
  encryptionConfigured?: boolean
  webhook?: WebhookState
  audit?: AuditEntry[]
  failures?: FailureRow[]
  samplePayload?: Record<string, unknown>
  notice?: string
  error?: string
  test?: WebhookTestResult
}
type Preview = {
  encryptionConfigured: boolean
  webhook: WebhookState
  audit?: AuditEntry[]
  samplePayload?: Record<string, unknown>
  initialTestResult?: WebhookTestResult
  runMockTest?: () => Promise<ApiResponse> | ApiResponse
}

const emptyWebhook: WebhookState = {
  status: 'not_configured',
  maskedUrl: null,
  updatedAt: null,
  lastSuccessAt: null,
  lastSuccessHttpStatus: null,
  lastFailureAt: null,
  lastFailureHttpStatus: null,
  lastTestAt: null,
  lastTestHttpStatus: null,
}

const summaryFields = [
  ['full_name', 'Name'],
  ['email', 'Email'],
  ['phone', 'Phone'],
  ['postal_code', 'ZIP Code'],
  ['door_style', 'Door'],
  ['dealer_name', 'Dealer'],
  ['dealer_slug', 'Dealer slug'],
  ['lead_source', 'Lead source'],
] as const

function formatWhen(value: string | null, httpStatus: number | null) {
  if (!value) return '—'
  const when = new Date(value).toLocaleString()
  return httpStatus ? `${when} · HTTP ${httpStatus}` : when
}

function payloadText(payload: Record<string, unknown> | null, key: string) {
  const value = payload?.[key]
  return typeof value === 'string' && value.trim() ? value : '—'
}

async function authenticatedRequest(url: string, options?: RequestInit): Promise<ApiResponse> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your Portal session has expired. Sign in again.')
  const response = await fetch(url, {
    ...options,
    headers: { ...(options?.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}` },
  })
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) throw new Error('Door Builder webhook settings could not be loaded. Please try again.')
  const payload = await response.json() as ApiResponse
  if (!response.ok) throw new Error(payload.error || 'Door Builder webhook settings could not be loaded. Please try again.')
  return payload
}

export function DoorBuilderLeadWebhook({ dealerId, preview }: { dealerId: string; preview?: Preview }) {
  const fixture = import.meta.env.DEV ? preview : undefined
  const warningId = useId()
  const payloadId = useId()
  const [webhook, setWebhook] = useState<WebhookState>(fixture?.webhook ?? emptyWebhook)
  const [audit, setAudit] = useState<AuditEntry[]>(fixture?.audit ?? [])
  const [encryptionConfigured, setEncryptionConfigured] = useState(fixture?.encryptionConfigured ?? false)
  const [draft, setDraft] = useState('')
  const [isLoading, setIsLoading] = useState(!fixture)
  const [isSaving, setIsSaving] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [testResult, setTestResult] = useState<WebhookTestResult | null>(fixture?.initialTestResult ?? null)
  const [samplePayload, setSamplePayload] = useState<Record<string, unknown> | null>(fixture?.samplePayload ?? null)
  const [failures, setFailures] = useState<FailureRow[]>([])
  const [confirmTest, setConfirmTest] = useState(false)
  const [urlFocused, setUrlFocused] = useState(false)
  const [payloadOpen, setPayloadOpen] = useState(false)

  const apply = useCallback((payload: ApiResponse) => {
    if (payload.webhook) setWebhook(payload.webhook)
    if (payload.audit) setAudit(payload.audit)
    if (payload.failures) setFailures(payload.failures)
    if (payload.samplePayload) setSamplePayload(payload.samplePayload)
    if (payload.test) setTestResult(payload.test)
    if (typeof payload.encryptionConfigured === 'boolean') setEncryptionConfigured(payload.encryptionConfigured)
  }, [])

  const load = useCallback(async () => {
    if (fixture) return
    try {
      apply(await authenticatedRequest(`/api/dealer-door-builder-webhook?dealerId=${encodeURIComponent(dealerId)}`))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Door Builder webhook settings could not be loaded. Please try again.')
    } finally {
      setIsLoading(false)
    }
  }, [apply, dealerId, fixture])

  useEffect(() => {
    const request = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(request)
  }, [load])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (isSaving || fixture || !draft.trim()) return
    setIsSaving(true)
    setError('')
    setNotice('')
    setTestResult(null)
    try {
      const payload = await authenticatedRequest('/api/dealer-door-builder-webhook', {
        method: 'POST',
        body: JSON.stringify({ action: 'save', dealerId, webhookUrl: draft }),
      })
      apply(payload)
      setDraft('')
      setNotice(payload.notice ?? 'Door Builder webhook saved.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Door Builder webhook settings could not be saved. Please try again.')
    } finally {
      setIsSaving(false)
    }
  }

  async function testConnection() {
    if (isTesting || webhook.status !== 'configured' || (fixture && !fixture.runMockTest)) return
    setIsTesting(true)
    setError('')
    setNotice('')
    setTestResult(null)
    try {
      const payload = fixture?.runMockTest
        ? await fixture.runMockTest()
        : await authenticatedRequest('/api/dealer-door-builder-webhook', {
          method: 'POST',
          body: JSON.stringify({ action: 'test', dealerId, confirm: true }),
        })
      apply(payload)
      if (!payload.test) setError('The connection test could not be completed.')
      setConfirmTest(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The connection test could not be completed.')
    } finally {
      setIsTesting(false)
    }
  }

  async function remove() {
    if (isRemoving || fixture) return
    setIsRemoving(true)
    setError('')
    setNotice('')
    try {
      const payload = await authenticatedRequest('/api/dealer-door-builder-webhook', {
        method: 'POST',
        body: JSON.stringify({ action: 'remove', dealerId, confirm: true }),
      })
      apply(payload)
      setDraft('')
      setTestResult(null)
      setConfirmRemove(false)
      setNotice(payload.notice ?? 'Door Builder webhook removed.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The webhook could not be removed.')
    } finally {
      setIsRemoving(false)
    }
  }

  async function retry(submissionId: string) {
    if (isSaving || isTesting || isRemoving || fixture) return
    setIsTesting(true)
    setError('')
    setNotice('')
    try {
      const payload = await authenticatedRequest('/api/dealer-door-builder-webhook', {
        method: 'POST',
        body: JSON.stringify({ action: 'retry', dealerId, submissionId }),
      })
      apply(payload)
      setNotice(payload.notice ?? 'Retry finished.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The delivery could not be retried.')
    } finally {
      setIsTesting(false)
    }
  }

  const configured = webhook.status === 'configured'
  const busy = isSaving || isTesting || isRemoving
  const shownError = explainPreviewConfiguration(error)
  const previewGap = shownError === previewConfigurationNotice
  const showingMask = !urlFocused && !draft && configured && !!webhook.maskedUrl
  const urlValue = showingMask ? webhook.maskedUrl ?? '' : draft
  const shownPayload = testResult?.payload ?? samplePayload
  const sampleName = payloadText(shownPayload, 'full_name')
  const sampleEmail = payloadText(shownPayload, 'email')

  async function copyMasked() {
    if (!webhook.maskedUrl) return
    try {
      await navigator.clipboard.writeText(webhook.maskedUrl)
      setNotice('Copied the masked webhook address.')
    } catch {
      setNotice('The masked address is shown in the field.')
    }
  }

  async function copyPayload() {
    if (!shownPayload) return
    try {
      await navigator.clipboard.writeText(JSON.stringify(shownPayload, null, 2))
      setNotice('Copied the sample payload.')
    } catch {
      setNotice('The sample payload is shown below. Select it to copy.')
    }
  }

  return (
    <div className="door-builder-webhook content-card" id="door-builder-lead-webhook">
      <div className="dealer-section-header door-builder-webhook__heading">
        <DealerCardIcon name="webhook" />
        <div className="dealer-section-header__copy">
          <h3>Leads & Webhook</h3>
          <p>This is the web address that can receive a copy of this dealer’s Door Builder leads. It does not change Opta or the other CRM connections.</p>
        </div>
        <span className={`status-badge dd-status ${configured ? 'status-badge--active' : 'status-badge--inactive'}`}>{configured ? 'Configured' : 'Not Configured'}</span>
      </div>
      {!encryptionConfigured && !isLoading && !previewGap && !error && <div className="portal-alert" role="status">Secure webhook storage is not configured. A webhook cannot be saved until the server encryption key is available.</div>}
      {shownError && <div className="portal-alert" role={previewGap ? 'status' : 'alert'}>{shownError}</div>}
      {notice && <div className="portal-alert portal-alert--success" role="status">{notice}</div>}
      {isLoading ? <div className="data-state">Loading Door Builder webhook…</div> : (
        <>
          <div className="door-builder-webhook__columns">
            <section className="door-builder-webhook__panel">
              <div className="door-builder-webhook__panel-head">
                <div>
                  <h4>Where leads are sent</h4>
                  <p>Paste the address from Zapier or another tool. Home Guard’s own routing stays separate.</p>
                </div>
                <span className="dd-chip">Zapier</span>
              </div>
              <form className="door-builder-webhook__main" onSubmit={(event) => void save(event)}>
                <label htmlFor={`${warningId}-url`}>Lead address
                  <span className="door-builder-webhook__url">
                    <input id={`${warningId}-url`} type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={200} value={urlValue} placeholder="https://hooks.zapier.com/hooks/catch/…/…/" onFocus={(event) => { setUrlFocused(true); if (!draft && webhook.maskedUrl && event.currentTarget.value === webhook.maskedUrl) event.currentTarget.value = '' }} onBlur={() => setUrlFocused(false)} onChange={(event) => setDraft(event.target.value === webhook.maskedUrl ? '' : event.target.value)} />
                    <button className="door-builder-webhook__copy" type="button" aria-label="Copy masked webhook" disabled={!webhook.maskedUrl} onClick={() => void copyMasked()}>
                      <DealerOutlineIcon name="copy" />
                    </button>
                  </span>
                </label>
                <p className="door-builder-webhook__hint">The saved address is hidden except for the last few characters. Paste a new address to replace it. Nothing is sent until you choose Test Connection. Saved address: {configured ? webhook.maskedUrl : 'Not set'}.</p>
                <div className="door-builder-webhook__actions">
                  <button className="button button--primary" type="submit" disabled={busy || !encryptionConfigured || !draft.trim()}>{isSaving ? 'Saving securely…' : 'Save Webhook'}</button>
                  <button className="button button--outline" type="button" disabled={busy || !configured} aria-describedby={warningId} onClick={() => setConfirmTest(true)}>{isTesting ? 'Testing…' : 'Test Connection'}</button>
                  <a className="button button--outline" href="#door-builder-webhook-history">View Delivery History</a>
                  <button className="button button--outline door-builder-webhook__remove" type="button" disabled={busy || !configured} onClick={() => setConfirmRemove(true)}>Remove Webhook</button>
                </div>
                <dl className="door-builder-webhook__stats">
                  <div><dt>Last Received</dt><dd>{formatWhen(webhook.lastSuccessAt, webhook.lastSuccessHttpStatus)}</dd></div>
                  <div><dt>Last Connection Test</dt><dd>{formatWhen(webhook.lastTestAt, webhook.lastTestHttpStatus)}</dd></div>
                  <div><dt>Last Failed Delivery</dt><dd>{formatWhen(webhook.lastFailureAt, webhook.lastFailureHttpStatus)}</dd></div>
                </dl>
              </form>
            </section>
            <section className="door-builder-webhook__panel door-builder-webhook__sample" id="door-builder-webhook-payload">
              <div className="door-builder-webhook__panel-head">
                <div>
                  <h4>Sample Lead</h4>
                  <p>This made-up lead uses the same fields as a real Door Builder submission. The name, email, and phone are not a customer. The note says TEST LEAD — NOT A REAL CUSTOMER. Dealer name, slug, and lead source come from this dealership.</p>
                </div>
                <span className="dd-chip">Test Data</span>
              </div>
              <dl className="door-builder-webhook__summary">
                {summaryFields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{payloadText(shownPayload, key)}</dd></div>)}
              </dl>
              <div className="door-builder-webhook__sample-actions">
                <button className="button button--outline" type="button" aria-expanded={payloadOpen} aria-controls={payloadId} onClick={() => setPayloadOpen((current) => !current)}>
                  {payloadOpen ? 'Hide sample payload' : 'View sample payload'}
                </button>
                <button className="dd-text-link" type="button" disabled={!shownPayload} onClick={() => void copyPayload()}>
                  Copy sample payload
                  <DealerOutlineIcon name="copy" />
                </button>
              </div>
              {payloadOpen && shownPayload && (
                <pre className="door-builder-webhook__payload" id={payloadId}>{JSON.stringify(shownPayload, null, 2)}</pre>
              )}
              <p className="door-builder-webhook__hint">{testResult?.payload ? 'This is the exact sample that was sent.' : 'The time is filled in when you send the test. It is not saved as a Portal lead.'}</p>
            </section>
          </div>
          <p className="door-builder-webhook__warning" id={warningId}>Zapier may still create test records in later steps such as Google Sheets or Personify. Those records may need to be deleted by hand. Zapier accepting the test does not confirm that later steps succeeded.</p>
          {testResult && (
            <div className={`door-builder-webhook__result${testResult.accepted ? '' : ' door-builder-webhook__result--error'}`} role={testResult.accepted ? 'status' : 'alert'}>
              <p>{testResult.accepted ? ZAPIER_TEST_ACCEPTED_NOTE : testResult.message}</p>
              <dl className="door-builder-webhook__receipt">
                <div><dt>HTTP status</dt><dd>{testResult.httpStatus ? `HTTP ${testResult.httpStatus}` : 'No HTTP status'}</dd></div>
                <div><dt>Zapier status</dt><dd>{testResult.zapierStatus || 'Zapier did not send a status'}</dd></div>
                <div><dt>Zapier id</dt><dd>{testResult.zapierId || 'Zapier did not send an id'}</dd></div>
                {testResult.testedAt && <div><dt>Sent</dt><dd>{new Date(testResult.testedAt).toLocaleString()}</dd></div>}
              </dl>
            </div>
          )}
          <div id="door-builder-webhook-history">
            {failures.length > 0 && <div className="door-builder-webhook__audit"><h4>Failed deliveries</h4><ul>{failures.map((row) => <li key={row.id}><span><strong>Attempt {row.attemptNumber}</strong>{row.httpStatus ? ` · HTTP ${row.httpStatus}` : ''}{row.blockedReason ? ` · ${row.blockedReason}` : ''}</span>{row.canRetry ? <button className="button button--outline" type="button" disabled={busy} onClick={() => void retry(row.submissionId)}>Retry</button> : null}</li>)}</ul><p className="door-builder-webhook__hint">A successful delivery is never sent again. Customer submission does not automatically retry a failed dealer copy.</p></div>}
            {audit.length > 0 && <div className="door-builder-webhook__audit"><h4>Webhook history</h4><ul>{audit.slice(0, 6).map((entry) => <li key={entry.id}><span><strong>{entry.action}</strong>{entry.maskedUrl ? ` · ${entry.maskedUrl}` : ''}{entry.httpStatus ? ` · HTTP ${entry.httpStatus}` : ''}{entry.testSubmissionId ? ` · ${entry.testSubmissionId}` : ''}</span><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time></li>)}</ul></div>}
          </div>
        </>
      )}
      <ConfirmationModal
        open={confirmRemove}
        title="Remove Door Builder webhook?"
        message="Door Builder will stop sending this dealer a separate copy of new leads. Home Guard master delivery is not changed."
        target={webhook.maskedUrl ?? undefined}
        confirmLabel="Remove Webhook"
        confirmingLabel="Removing…"
        destructive
        isConfirming={isRemoving}
        onCancel={() => { if (!isRemoving) setConfirmRemove(false) }}
        onConfirm={() => void remove()}
      />
      <ConfirmationModal
        open={confirmTest}
        title="Send sample lead?"
        message="This sample goes only to this dealer's saved Zapier address. It is not saved as a Portal lead. Zapier may still create test records in Google Sheets or Personify, and those may need to be deleted by hand."
        target={`${sampleName} · ${sampleEmail}`}
        confirmLabel="Send Sample Lead"
        confirmingLabel="Sending…"
        isConfirming={isTesting}
        onCancel={() => { if (!isTesting) setConfirmTest(false) }}
        onConfirm={() => void testConnection()}
      />
    </div>
  )
}
