import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Settings = { enabled: boolean; srs_id: number; utm_content: string; utm_term: string; updated_at: string }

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
      <p>Dealer delivery is {settings?.enabled ? 'enabled' : 'disabled'}. The Builder server switch must also be on. Saving turns delivery off.</p>
      <form key={settings?.updated_at} onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        void request('save', { srs_id: Number(data.get('srs_id')), utm_content: data.get('utm_content'), utm_term: data.get('utm_term') })
      }}>
        <fieldset disabled={busy}>
          <legend>Approved LP source and campaign values</legend>
          <label>Source ID (srs_id) <input required name="srs_id" type="number" min="1" max="2147483647" defaultValue={settings?.srs_id} /></label>
          {(['utm_content', 'utm_term'] as const).map(name =>
            <label key={name}>{name} <input required name={name} maxLength={1000} defaultValue={settings?.[name]} /></label>)}
          <button>Save disabled</button>
        </fieldset>
      </form>
      {settings && <button disabled={busy} onClick={() => {
        if (settings.enabled) void request('disable')
        else if (window.confirm('Enable live LP delivery for new Euro-Tech leads using the last saved settings?'))
          void request('enable', { confirm: 'ENABLE EUROTECH LP', revision: settings.updated_at })
      }}>{settings.enabled ? 'Disable delivery' : 'Enable saved settings'}</button>}
    </>}
  </section>
}
