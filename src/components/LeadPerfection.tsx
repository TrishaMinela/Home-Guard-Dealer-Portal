import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const EUROTECH_SRS_ID = 710
type Settings = { enabled: boolean; updated_at: string }

export function LeadPerfection({ dealerId }: { dealerId: string }) {
  const [settings, setSettings] = useState<Settings | null>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  const request = useCallback(async (action: string, values: object = {}) => {
    setBusy(true)
    setError(false)
    try {
      const token = (await supabase.auth.getSession()).data.session?.access_token
      if (!token) throw Error()
      const response = await fetch('/api/dealer-door-builder-webhook?resource=lp', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ dealerId, action, ...values }),
      })
      if (!response.ok) throw Error()
      setSettings((await response.json()).settings)
    } catch { setError(true) }
    finally { setBusy(false) }
  }, [dealerId])
  useEffect(() => { void request('read') }, [request])
  return <section className="content-card dealer-management-card">
    <h2>Lead Perfection · Euro-Tech</h2>
    {error && <p role="alert">Could not verify settings. <button onClick={() => void request('read')}>Reload</button></p>}
    {settings !== undefined && !error && <>
      <DeliveryHistory dealerId={dealerId} />
      <p>Dealer delivery is {settings?.enabled ? 'enabled' : 'disabled'}. The Builder switch and an exact approved synthetic submission ID are also required. Saving turns delivery off.</p>
      <p className="dd-note">Euro-Tech’s Lead Perfection source number is {EUROTECH_SRS_ID}. Saving stores that number and leaves delivery off.</p>
      <p className="dd-note">Campaign tracking from the customer’s visit is sent only when that visit already has it. This page does not fill any in. Sending a quote is not permission for marketing calls, texts, or email.</p>
      <form key={settings?.updated_at ?? 'unsaved'} onSubmit={event => {
        event.preventDefault()
        void request('save', { srs_id: EUROTECH_SRS_ID })
      }}>
        <fieldset disabled={busy}>
          <legend>Euro-Tech Lead Perfection source</legend>
          <p>Source ID (srs_id): <strong>{EUROTECH_SRS_ID}</strong></p>
          <button>Save disabled</button>
        </fieldset>
      </form>
      {settings && <button disabled={busy} onClick={() => {
        if (settings.enabled) void request('disable')
        else if (window.confirm('Enable LP for the single synthetic submission approved on the Builder server?'))
          void request('enable', { confirm: 'ENABLE EUROTECH LP', revision: settings.updated_at })
      }}>{settings.enabled ? 'Disable delivery' : 'Enable saved settings'}</button>}
    </>}
  </section>
}

type Delivery = {
  submission_id: string | null
  status: string
  saved_at: string
  claimed_at: string | null
  updated_at: string | null
  lead_id: string | null
}

function DeliveryHistory({ dealerId }: { dealerId: string }) {
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState('all')
  const [refresh, setRefresh] = useState(0)
  const [data, setData] = useState<{ rows: Delivery[]; more: boolean } | null>()
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setData(undefined)
      const token = (await supabase.auth.getSession()).data.session?.access_token
      if (!token) throw Error()
      const result = await fetch('/api/dealer-door-builder-webhook?resource=lp', {
        method: 'POST', signal: controller.signal,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ dealerId, action: 'history', page, filter }),
      })
      if (!result.ok) throw Error()
      const payload = await result.json()
      if (!controller.signal.aborted) setData(payload)
    }
    void load().catch(() => { if (!controller.signal.aborted) setData(null) })
    return () => controller.abort()
  }, [dealerId, page, filter, refresh])
  const time = (value: string | null) => value ? new Date(value).toLocaleString() : '—'
  return <section>
    <h3>Delivery history</h3>
    <p>Missing includes leads saved while delivery was off. For pending or uncertain results, check the submission ID against LP’s LogNumber before taking action. Times are local.</p>
    <label>Status <select value={filter} onChange={event => { setPage(0); setFilter(event.target.value) }}>
      {['all', 'missing', 'pending', 'review', 'failed', 'invalid', 'succeeded'].map(value =>
        <option key={value} value={value}>{value === 'review' ? 'uncertain' : value}</option>)}
    </select></label>
    <button onClick={() => setRefresh(value => value + 1)}>Refresh history</button>
    {data === undefined ? <p role="status">Loading history…</p> : data === null ?
      <p role="alert">History is unavailable. Refresh to try again.</p> : <>
      <div style={{ overflowX: 'auto' }}>
        <table aria-label="Euro-Tech LP delivery history">
          <thead><tr>{['Submission ID', 'Status', 'Saved', 'Claimed', 'Updated', 'LP lead ID'].map(title => <th key={title}>{title}</th>)}</tr></thead>
          <tbody>{data.rows.map((row, index) => <tr key={row.submission_id ?? index}>
            <td>{row.submission_id ?? 'Unavailable'}</td><td>{row.status === 'review' ? 'uncertain' : row.status}</td>
            <td>{time(row.saved_at)}</td><td>{time(row.claimed_at)}</td><td>{time(row.updated_at)}</td><td>{row.lead_id ?? '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!data.rows.length && <p>No matching submissions.</p>}
      <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button> Page {page + 1} <button disabled={!data.more} onClick={() => setPage(page + 1)}>Next</button>
    </>}
  </section>
}
