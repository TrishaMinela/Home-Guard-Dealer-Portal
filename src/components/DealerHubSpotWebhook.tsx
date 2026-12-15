import { useCallback, useEffect, useId, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { ConfirmationModal } from './ConfirmationModal'
import { DealerCardIcon } from './DealerOutlineIcon'
import { ModalFrame } from './modal/ModalFrame'

// Prairie Home Alliance (dealer slug psw) only: the direct HubSpot webhook that
// receives the 11-field HubSpot lead. Validating and saving never send anything
// and saving never turns delivery on. A needs-review lead can be resent once,
// after confirmation. The existing Zapier webhook card above is unchanged.

export const HUBSPOT_DEALER_SLUGS: ReadonlySet<string> = new Set(['psw'])
const ENDPOINT = '/api/dealer-hubspot-webhook'
const ENABLE_CONFIRMATION = 'TURN ON HUBSPOT DELIVERY'
const RESEND_CONFIRMATION = 'RESEND THIS LEAD'

type Destination = {
  maskedUrl: string
  pinnedHost: string
  enabled: boolean
  enabledAt: string | null
  updatedAt: string
  lastSuccessAt: string | null
  lastSuccessHttpStatus: number | null
  lastFailureAt: string | null
  lastFailureHttpStatus: number | null
  lastFailureErrorCode: string | null
}
type Delivery = { id: string; submissionId: string; attemptNumber: number; deliveryStatus: string; httpStatus: number | null; errorCode: string | null; attemptedAt: string; needsReview?: boolean; resentFromDeliveryId?: string | null; canResend?: boolean }
type Validation = { valid: boolean; pinnedHost?: string; maskedUrl?: string; message: string }
type ApiResponse = { pswTestAvailable?: boolean; deliveryStatus?: string; httpStatus?: number | null; available?: boolean; storageReady?: boolean; encryptionConfigured?: boolean; destination?: Destination | null; deliveries?: Delivery[]; needsReview?: Delivery[]; failed?: Delivery[]; validation?: Validation; notice?: string; error?: string }

function result(row: Delivery) {
  const label = row.deliveryStatus === 'needs_review' || row.needsReview ? 'Needs review' : row.deliveryStatus === 'failed' ? 'Failed' : row.deliveryStatus === 'succeeded' ? 'Accepted' : row.deliveryStatus === 'attempting' ? 'In progress' : row.deliveryStatus
  return `${label}${row.httpStatus ? ` · HTTP ${row.httpStatus}` : ''}${row.errorCode ? ` · ${row.errorCode}` : ''}${row.resentFromDeliveryId ? ' · manual resend' : ''}`
}

const ERROR_HELP: Record<string, string> = {
  TIMEOUT: 'No answer from HubSpot in time. It may have received the lead.',
  CONNECTION_RESET: 'The connection dropped after sending. HubSpot may have received the lead.',
  NETWORK_ERROR: 'The connection failed after sending. HubSpot may have received the lead.',
  LEASE_EXPIRED: 'The attempt stopped before its result was recorded. HubSpot may have received the lead.',
  HTTP_ERROR: 'HubSpot answered with an error.',
  RATE_LIMITED: 'HubSpot asked us to slow down (HTTP 429) on every attempt.',
  REDIRECT_REFUSED: 'The address redirected somewhere else. Redirects are never followed.',
  FIELD_TOO_LONG: 'A field was over 500 characters, so nothing was sent. The lead is still in Supabase and Zapier.',
  DNS_ERROR: 'The webhook host could not be found, so nothing was sent.',
  CONNECT_ERROR: 'Could not connect to the webhook host, so nothing was sent.',
  CONNECT_TIMEOUT: 'The connection to the webhook host timed out, so nothing was sent.',
  TLS_ERROR: 'The secure connection could not be set up, so nothing was sent.',
  BLOCKED_ADDRESS: 'The host resolved to a private or internal address, so nothing was sent.',
  HOST_MISMATCH: 'The saved address no longer matches its pinned host, so nothing was sent.',
  INVALID_URL: 'The saved address is not valid, so nothing was sent.',
}
function explain(row: Delivery) {
  if (row.needsReview && row.deliveryStatus === 'attempting') return ERROR_HELP.LEASE_EXPIRED
  return row.errorCode ? ERROR_HELP[row.errorCode] ?? '' : ''
}

function when(value: string | null, httpStatus?: number | null) {
  if (!value) return '—'
  const text = new Date(value).toLocaleString()
  return httpStatus ? `${text} · HTTP ${httpStatus}` : text
}

async function request(url: string, options?: RequestInit): Promise<ApiResponse> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your Portal session has expired. Sign in again.')
  const response = await fetch(url, { ...options, headers: { ...(options?.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}` } })
  if (!(response.headers.get('content-type') ?? '').includes('application/json')) throw new Error('HubSpot webhook settings could not be loaded. Please try again.')
  const payload = await response.json() as ApiResponse
  if (!response.ok) throw new Error(payload.error || 'HubSpot webhook settings could not be loaded. Please try again.')
  return payload
}

export function DealerHubSpotWebhook({ dealerId }: { dealerId: string }) {
  const id = useId()
  const [state, setState] = useState<ApiResponse | null>(null)
  const [draft, setDraft] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [resendRow, setResendRow] = useState<Delivery | null>(null)
  const [resendText, setResendText] = useState('')
  const [validation, setValidation] = useState<Validation | null>(null)
  const [error, setError] = useState('')
  const [testReady, setTestReady] = useState(false)
  const [testLocked, setTestLocked] = useState(false)
  const [testText, setTestText] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try { setState(await request(`${ENDPOINT}?dealerId=${encodeURIComponent(dealerId)}`)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'HubSpot webhook settings could not be loaded.') }
  }, [dealerId])
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timer)
  }, [load])

  async function act(body: Record<string, unknown>, fallback: string) {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const payload = await request(ENDPOINT, { method: 'POST', body: JSON.stringify({ dealerId, ...body }) })
      setState(payload)
      if (body.action === 'validate') { setValidation(payload.validation ?? null); return }
      setValidation(null)
      setNotice(payload.notice ?? fallback)
      setDraft(''); setConfirmText(''); setConfirmRemove(false); setResendRow(null); setResendText('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback)
    } finally {
      setBusy(false)
    }
  }

  async function runTest(send: boolean) {
    if (busy || testLocked || !state?.pswTestAvailable || state.destination?.enabled !== false) return
    if (send && (!testReady || testText !== 'SEND HGI-PSW-1215 ONCE')) return
    if (send) setTestLocked(true)
    setBusy(true); setError(''); setNotice(''); setTestReady(false)
    try {
      const command = send ? { action: 'psw-test-send', confirm: testText } : { action: 'psw-test-check' }
      const result = await request(ENDPOINT, { method: 'POST', body: JSON.stringify({ dealerId, ...command }) })
      if (send) {
        const http = result.httpStatus ? ' · HTTP ' + result.httpStatus : ''
        setNotice(result.deliveryStatus === 'succeeded' ? result.notice + http : '')
        if (result.deliveryStatus !== 'succeeded') setError('Check the test with Ianne. Do not retry.' + http)
        await load()
      } else {
        setTestReady(true)
        setNotice(result.notice ?? '')
      }
    } catch {
      setError(send ? 'Test outcome unconfirmed. Check the ledger with Ianne. Do not retry.' : 'Test unavailable. Check the approved window, destination and ledger.')
    } finally {
      setBusy(false)
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (draft.trim()) void act({ action: 'save', webhookUrl: draft.trim() }, 'HubSpot webhook saved.')
  }

  if (state && state.available === false) return null
  const destination = state?.destination ?? null
  const enabled = destination?.enabled === true
  const notReady = state?.storageReady === false
  const reviewCount = state?.needsReview?.length ?? 0
  const failedCount = state?.failed?.length ?? 0
  const closeResend = () => { if (!busy) { setResendRow(null); setResendText('') } }
  const resendConfirmed = resendText.trim() === RESEND_CONFIRMATION
  const resendButton = (row: Delivery) => row.canResend === false
    ? <span className="door-builder-webhook__hint">Cannot resend{row.errorCode === 'FIELD_TOO_LONG' ? ' (field too long)' : ''}</span>
    : <button className="button button--outline" type="button" disabled={busy || !enabled} title={enabled ? undefined : 'Turn HubSpot delivery on before resending.'} onClick={() => { setResendText(''); setResendRow(row) }}>Resend…</button>

  return (
    <div className="door-builder-webhook content-card" id="dealer-hubspot-webhook">
      <div className="dealer-section-header door-builder-webhook__heading">
        <DealerCardIcon name="webhook" />
        <div className="dealer-section-header__copy">
          <h3>HubSpot Webhook (Prairie Home Alliance)</h3>
          <p>Sends each Door Builder lead straight to Prairie Home Alliance’s HubSpot in its 11-field format. It runs alongside the Zapier webhook above and does not change it, the Home Guard master Zapier, emails or Supabase.</p>
        </div>
        <span className={`status-badge dd-status ${enabled ? 'status-badge--active' : 'status-badge--inactive'}`}>{enabled ? 'On' : destination ? 'Saved · Off' : 'Not Configured'}</span>
      </div>
      {notReady && <div className="portal-alert" role="status">The HubSpot tables are not set up yet. The database change is waiting for approval, so nothing can be saved and nothing is sent.</div>}
      {state && state.encryptionConfigured === false && !notReady && <div className="portal-alert" role="status">Secure webhook storage is not configured. A webhook cannot be saved until the server encryption key is available.</div>}
      {error && <div className="portal-alert" role="alert">{error}</div>}
      {notice && <div className="portal-alert portal-alert--success" role="status">{notice}</div>}
      {!state && !error ? <div className="data-state">Loading HubSpot webhook…</div> : (
        <section className="door-builder-webhook__panel">
          {state?.pswTestAvailable && destination && !enabled && !notReady && (
            <section className="door-builder-webhook__main">
              <h4>One-time PSW test · HGI-PSW-1215</h4>
              <p>One synthetic peoriasiding submission to HubSpot only. Keep normal delivery off. Confirm Ianne is ready before sending.</p>
              <button type="button" className="button button--outline" disabled={busy || testLocked} onClick={() => void runTest(false)}>Check saved test destination</button>
              {testReady && !testLocked && <>
                <label>Type SEND HGI-PSW-1215 ONCE
                  <input autoComplete="off" value={testText} onChange={event => setTestText(event.target.value)} />
                </label>
                <button type="button" className="button button--primary" disabled={busy || testText !== 'SEND HGI-PSW-1215 ONCE'} onClick={() => void runTest(true)}>Send one synthetic test</button>
              </>}
            </section>
          )}
          <form className="door-builder-webhook__main" onSubmit={save}>
            <label htmlFor={`${id}-url`}>HubSpot webhook address
              <input id={`${id}-url`} type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2048} value={draft} placeholder={destination?.maskedUrl ?? 'https://…'} onChange={(event) => setDraft(event.target.value)} disabled={notReady} />
            </label>
            <p className="door-builder-webhook__hint">Saved address: {destination?.maskedUrl ?? 'Not set'}{destination?.pinnedHost ? ` · pinned host ${destination.pinnedHost}` : ''}. Saving stores it encrypted, pins its host and keeps delivery off. Nothing is sent to HubSpot when you validate or save.</p>
            {validation && <div className={`portal-alert${validation.valid ? ' portal-alert--success' : ''}`} role="status">{validation.valid ? `Valid: ${validation.maskedUrl} (host ${validation.pinnedHost}). ` : ''}{validation.message}</div>}
            <div className="door-builder-webhook__actions">
              <button className="button button--outline" type="button" disabled={busy || notReady || !draft.trim()} onClick={() => void act({ action: 'validate', webhookUrl: draft.trim() }, 'Address checked.')}>Validate Only</button>
              <button className="button button--primary" type="submit" disabled={busy || notReady || !state?.encryptionConfigured || !draft.trim()}>{busy ? 'Working…' : 'Save HubSpot Webhook'}</button>
              {enabled
                ? <button className="button button--outline" type="button" disabled={busy} onClick={() => void act({ action: 'set-enabled', enabled: false }, 'HubSpot delivery turned off.')}>Turn Off Delivery</button>
                : <button className="button button--outline" type="button" disabled={busy || !destination || confirmText !== ENABLE_CONFIRMATION} onClick={() => void act({ action: 'set-enabled', enabled: true, confirm: confirmText }, 'HubSpot delivery turned on.')}>Turn On Delivery</button>}
              <button className="button button--outline door-builder-webhook__remove" type="button" disabled={busy || !destination} onClick={() => setConfirmRemove(true)}>Remove</button>
            </div>
            {destination && !enabled && (
              <label htmlFor={`${id}-confirm`}>To turn delivery on, type {ENABLE_CONFIRMATION}
                <input id={`${id}-confirm`} type="text" autoComplete="off" value={confirmText} onChange={(event) => setConfirmText(event.target.value)} />
              </label>
            )}
            <p className="door-builder-webhook__hint">Leads go to HubSpot only when this is On and the Door Builder’s HubSpot switch is also on.</p>
            <dl className="door-builder-webhook__stats">
              <div><dt>Last Accepted</dt><dd>{when(destination?.lastSuccessAt ?? null, destination?.lastSuccessHttpStatus)}</dd></div>
              <div><dt>Last Failed</dt><dd>{when(destination?.lastFailureAt ?? null, destination?.lastFailureHttpStatus)}{destination?.lastFailureErrorCode ? ` · ${destination.lastFailureErrorCode}` : ''}</dd></div>
              <div><dt>Turned On</dt><dd>{when(destination?.enabledAt ?? null)}</dd></div>
            </dl>
          </form>
          {state && !notReady && (
            <div className={`portal-alert${reviewCount + failedCount ? '' : ' portal-alert--success'}`} role="status" id="hubspot-attention">
              {reviewCount + failedCount
                ? `Needs attention: ${reviewCount} needs review, ${failedCount} failed. Review the delivery history before taking action.`
                : 'No HubSpot deliveries need attention.'}
            </div>
          )}
          {!!reviewCount && (
            <div className="door-builder-webhook__review">
              <h4>Needs review ({reviewCount})</h4>
              <p className="door-builder-webhook__hint">HubSpot may already have received these (a timeout, dropped connection or server error after sending). They are never resent automatically. Check HubSpot for the lead before resending.</p>
              <table className="door-builder-webhook__history">
                <thead><tr><th>When</th><th>Submission</th><th>Attempt</th><th>Result</th><th>What happened</th><th></th></tr></thead>
                <tbody>{state!.needsReview!.map((row) => (
                  <tr key={row.id}><td>{when(row.attemptedAt)}</td><td>{row.submissionId.slice(0, 8)}…</td><td>{row.attemptNumber}</td><td>{result(row)}</td><td>{explain(row)}</td>
                    <td>{resendButton(row)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {!!failedCount && (
            <div className="door-builder-webhook__review" id="hubspot-failed">
              <h4>Failed ({failedCount})</h4>
              <p className="door-builder-webhook__hint">HubSpot did not accept these (for example a rejected request, a redirect, or a connection that never went through). They were not retried further automatically. Only eligible deliveries can be resent after confirmation.</p>
              <table className="door-builder-webhook__history">
                <thead><tr><th>When</th><th>Submission</th><th>Attempt</th><th>Result</th><th>What happened</th><th></th></tr></thead>
                <tbody>{state!.failed!.map((row) => (
                  <tr key={row.id}><td>{when(row.attemptedAt)}</td><td>{row.submissionId.slice(0, 8)}…</td><td>{row.attemptNumber}</td><td>{result(row)}</td><td>{explain(row)}</td>
                    <td>{resendButton(row)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {!!state?.deliveries?.length && (
            <div>
              <h4>Recent deliveries</h4>
              <table className="door-builder-webhook__history">
                <thead><tr><th>When</th><th>Submission</th><th>Attempt</th><th>Result</th></tr></thead>
                <tbody>{state.deliveries.map((row) => (
                  <tr key={row.id}><td>{when(row.attemptedAt)}</td><td>{row.submissionId.slice(0, 8)}…</td><td>{row.attemptNumber}</td><td>{result(row)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <ConfirmationModal
        open={confirmRemove}
        title="Remove HubSpot webhook?"
        message="Nothing more will be sent to Prairie Home Alliance's HubSpot. The Zapier webhook, emails and saved leads are not changed."
        target={destination?.maskedUrl ?? undefined}
        confirmLabel="Remove Webhook"
        confirmingLabel="Removing…"
        destructive
        isConfirming={busy}
        onCancel={() => { if (!busy) setConfirmRemove(false) }}
        onConfirm={() => void act({ action: 'remove', confirm: true }, 'HubSpot webhook removed.')}
      />
      <ModalFrame
        open={resendRow !== null}
        title="Resend this lead to HubSpot?"
        size="sm"
        role="alertdialog"
        className="confirmation-dialog"
        dismissOnBackdrop={false}
        busy={busy}
        onRequestClose={closeResend}
        describedById={`${id}-resend-help`}
        footer={<>
          <button className="button button--outline" type="button" disabled={busy} onClick={closeResend}>Cancel</button>
          <button className="button button--danger" type="button" disabled={busy || !resendConfirmed} onClick={() => { if (resendRow && resendConfirmed) void act({ action: 'resend', deliveryId: resendRow.id, confirm: resendText.trim() }, 'Resend finished.') }}>{busy ? 'Resending…' : 'Resend Lead'}</button>
        </>}
      >
        <p id={`${id}-resend-help`}>HubSpot may already have this lead. Resending can start the workflow a second time. Only continue after checking HubSpot. It is sent once, with the same submission ID.</p>
        {resendRow && <p>Submission {resendRow.submissionId.slice(0, 8)}… · attempt {resendRow.attemptNumber} · {result(resendRow)}</p>}
        <label htmlFor={`${id}-resend-confirm`}>To resend, type {RESEND_CONFIRMATION}
          <input id={`${id}-resend-confirm`} type="text" autoComplete="off" value={resendText} onChange={(event) => setResendText(event.target.value)} disabled={busy} />
        </label>
      </ModalFrame>
    </div>
  )
}
