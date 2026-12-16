import { useEffect, useId, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import {
  EMBED_ENFORCEMENT_NOTICE,
  EMBED_ORIGIN_STATUS_LABEL,
  EMBED_STORAGE_NOTICE,
  embedOriginsEnvFragment,
  planAddEmbedOrigin,
} from './embedInstall'

export type ManagedEmbedOrigin = {
  id: string
  origin: string
  status: 'pending_release'
  statusLabel: string
  createdAt: string
}

type ApiBody = {
  storageReady?: boolean
  origins?: ManagedEmbedOrigin[]
  notice?: string
  error?: string
  checkedOrigin?: string
  saved?: boolean
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch {
      // Fall through when the page is not a secure context.
    }
  }
  const field = document.createElement('textarea')
  field.value = value
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.appendChild(field)
  field.select()
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
  }
}

async function requestOrigins(dealerId: string, body?: { action: 'add' | 'remove'; origin?: string; originId?: string }) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your Portal session has expired. Sign in again.')
  const response = await fetch(`/api/dealer-embed-origins?dealerId=${encodeURIComponent(dealerId)}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify({ ...body, dealerId }) : undefined,
  })
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) throw new Error('Embed domains could not be loaded.')
  const payload = await response.json() as ApiBody
  return { ok: response.ok, status: response.status, payload }
}

type Props = {
  dealerId: string
  dealerSlug: string
  /** When set, the list stays in this browser. Nothing is requested from the Portal API. */
  previewOrigins?: ManagedEmbedOrigin[]
}

export function EmbedOriginManager({ dealerId, dealerSlug, previewOrigins }: Props) {
  const local = previewOrigins !== undefined
  const inputId = useId()
  const [origins, setOrigins] = useState<ManagedEmbedOrigin[]>(previewOrigins ?? [])
  const [storageReady, setStorageReady] = useState(local)
  const [loading, setLoading] = useState(!local)
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (local) return
    let current = true
    void requestOrigins(dealerId).then((result) => {
      if (!current) return
      setStorageReady(result.payload.storageReady === true)
      setOrigins(result.payload.origins ?? [])
      setLoading(false)
      if (!result.ok && result.payload.error) setError(result.payload.error)
    }).catch((loadError: unknown) => {
      if (!current) return
      setLoading(false)
      setError(loadError instanceof Error ? loadError.message : 'Embed domains could not be loaded.')
    })
    return () => { current = false }
  }, [dealerId, local])

  async function addOrigin(event: FormEvent) {
    event.preventDefault()
    setMessage('')
    setError('')
    const planned = planAddEmbedOrigin(origins.map((row) => row.origin), draft)
    if (!planned.ok) {
      setError(planned.message)
      return
    }
    if (local) {
      setOrigins((current) => [...current, {
        id: `local-${current.length + 1}-${planned.origin}`,
        origin: planned.origin,
        status: 'pending_release',
        statusLabel: EMBED_ORIGIN_STATUS_LABEL,
        createdAt: new Date(0).toISOString(),
      }])
      setDraft('')
      setMessage(`${planned.origin} is recorded in this Portal preview as ${EMBED_ORIGIN_STATUS_LABEL}. It is not enforced on the Door Builder.`)
      return
    }
    setBusy(true)
    try {
      const result = await requestOrigins(dealerId, { action: 'add', origin: planned.origin })
      setStorageReady(result.payload.storageReady === true)
      if (result.payload.origins) setOrigins(result.payload.origins)
      if (result.payload.storageReady === false) {
        setError(EMBED_STORAGE_NOTICE)
        return
      }
      if (!result.ok) {
        setError(result.payload.error || 'That origin could not be recorded.')
        return
      }
      setDraft('')
      setMessage(`${planned.origin} is recorded in the Portal as ${EMBED_ORIGIN_STATUS_LABEL}. It is not enforced on the Door Builder.`)
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'That origin could not be recorded.')
    } finally {
      setBusy(false)
    }
  }

  async function removeOrigin(row: ManagedEmbedOrigin) {
    setMessage('')
    setError('')
    if (local) {
      setOrigins((current) => current.filter((item) => item.id !== row.id))
      setMessage(`${row.origin} was removed from this Portal preview. Door Builder enforcement is unchanged.`)
      return
    }
    setBusy(true)
    try {
      const result = await requestOrigins(dealerId, { action: 'remove', originId: row.id })
      setStorageReady(result.payload.storageReady === true)
      if (result.payload.origins) setOrigins(result.payload.origins)
      if (!result.ok) setError(result.payload.error || 'That origin could not be removed.')
      else setMessage(`${row.origin} was removed from the Portal record. Door Builder enforcement is unchanged until HGI_EMBED_ORIGINS is edited and redeployed.`)
    } catch (removeError: unknown) {
      setError(removeError instanceof Error ? removeError.message : 'That origin could not be removed.')
    } finally {
      setBusy(false)
    }
  }

  async function copyFragment() {
    setError('')
    const ok = await copyText(embedOriginsEnvFragment(dealerSlug, origins.map((row) => row.origin)))
    setMessage(ok
      ? 'Copied this dealer’s HGI_EMBED_ORIGINS entry. Merge that key into the existing Door Builder value. Replacing the whole variable with this fragment would drop other dealers.'
      : 'Copying was unavailable. Select the JSON and copy it manually.')
  }

  const fragment = embedOriginsEnvFragment(dealerSlug, origins.map((row) => row.origin))

  return (
    <section className="viz-install__domains" aria-labelledby="viz-domains-title" data-storage-ready={storageReady ? 'yes' : 'no'}>
      <h3 id="viz-domains-title">Approved website domains</h3>
      <p>{EMBED_ENFORCEMENT_NOTICE}</p>
      {!local && !storageReady && !loading && <p role="status">{EMBED_STORAGE_NOTICE}</p>}
      {message && <p className="viz-install__ok" role="status">{message}</p>}
      {error && <p className="viz-install__error" role="alert">{error}</p>}
      <form className="viz-install__domain-form" onSubmit={(event) => void addOrigin(event)}>
        <div className="filter-field">
          <label htmlFor={inputId}>Website origin</label>
          <input id={inputId} name="origin" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="https://www.example.com" autoComplete="off" spellCheck={false} inputMode="url" />
        </div>
        <button className="button button--primary" type="submit" disabled={busy || loading}>Add domain</button>
      </form>
      {loading ? <p>Loading recorded domains…</p> : origins.length === 0 ? (
        <p className="viz-install__empty">No domains are recorded for this dealer. Framing stays denied until exact HTTPS origins are added to HGI_EMBED_ORIGINS.</p>
      ) : (
        <ul className="viz-install__origin-list">
          {origins.map((row) => (
            <li key={row.id}>
              <code>{row.origin}</code>
              <span className="viz-install__status">{row.statusLabel || EMBED_ORIGIN_STATUS_LABEL}</span>
              <button className="button button--outline button--compact" type="button" disabled={busy} onClick={() => void removeOrigin(row)}>Remove {row.origin}</button>
            </li>
          ))}
        </ul>
      )}
      <div className="viz-install__fragment">
        <p>Copy for HGI_EMBED_ORIGINS. This is only this dealer’s key.</p>
        <pre><code>{fragment}</code></pre>
        <button className="button button--outline" type="button" disabled={origins.length === 0} onClick={() => void copyFragment()}>Copy domain entry</button>
      </div>
    </section>
  )
}
