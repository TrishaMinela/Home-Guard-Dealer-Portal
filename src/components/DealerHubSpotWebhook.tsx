import { useCallback, useEffect, useId, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { ConfirmationModal } from './ConfirmationModal'
import { DealerCardIcon } from './DealerOutlineIcon'

// Prairie Home Alliance (dealer slug psw) only: the direct HubSpot webhook that
// receives the 11-field HubSpot lead. Saving never sends anything and never
// turns delivery on. The existing Zapier webhook card above is unchanged.

export const HUBSPOT_DEALER_SLUGS: ReadonlySet<string> = new Set(['psw'])
const ENDPOINT = '/api/dealer-hubspot-webhook'
const ENABLE_CONFIRMATION = 'TURN ON HUBSPOT DELIVERY'

type Destination = {
  maskedUrl: string
  enabled: boolean
  enabledAt: string | null
  updatedAt: string
  lastSuccessAt: string | null
  lastSuccessHttpStatus: number | null
  lastFailureAt: string | null
  lastFailureHttpStatus: number | null
  lastFailureErrorCode: string | null
}
type Delivery = { id: string; submissionId: string; attemptNumber: number; deliveryStatus: string; httpStatus: number | null; errorCode: string | null; attemptedAt: string }
type ApiResponse = { available?: boolean; storageReady?: boolean; encryptionConfigured?: boolean; destination?: Destination | null; deliveries?: Delivery[]; notice?: string; error?: string }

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
  const [error, setError] = useState('')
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
      setNotice(payload.notice ?? fallback)
      setDraft(''); setConfirmText(''); setConfirmRemove(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback)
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
          <form className="door-builder-webhook__main" onSubmit={save}>
            <label htmlFor={`${id}-url`}>HubSpot webhook address
              <input id={`${id}-url`} type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2048} value={draft} placeholder={destination?.maskedUrl ?? 'https://api-na1.hubapi.com/…'} onChange={(event) => setDraft(event.target.value)} disabled={notReady} />
            </label>
            <p className="door-builder-webhook__hint">Saved address: {destination?.maskedUrl ?? 'Not set'}. Saving stores it encrypted and keeps delivery off. Nothing is sent to HubSpot when you save.</p>
            <div className="door-builder-webhook__actions">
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
          {!!state?.deliveries?.length && (
            <table className="door-builder-webhook__history">
              <thead><tr><th>When</th><th>Submission</th><th>Attempt</th><th>Result</th></tr></thead>
              <tbody>{state.deliveries.map((row) => (
                <tr key={row.id}><td>{when(row.attemptedAt)}</td><td>{row.submissionId.slice(0, 8)}…</td><td>{row.attemptNumber}</td><td>{row.deliveryStatus}{row.httpStatus ? ` · HTTP ${row.httpStatus}` : ''}{row.errorCode ? ` · ${row.errorCode}` : ''}</td></tr>
              ))}</tbody>
            </table>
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
    </div>
  )
}
