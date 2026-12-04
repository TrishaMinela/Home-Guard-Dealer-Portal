import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { INVITE_REQUEST_COPY as COPY, INVITE_REQUEST_EVENT_LABELS } from './inviteRequestCopy'
import { INVITE_REQUEST_QUERY_PARAM } from './inviteRequestConfig'
import { sendInviteRequestAction, type InviteRequestAction, type InviteRequestActionResult } from './inviteRequestActions'
import {
  INVITE_REQUEST_FIELDS, inviteRequestDetails,
  type InviteLinkRequest, type InviteRequestEvent,
} from './inviteRequestNotifications'
import { announceInviteRequestsChanged, markInviteRequestRead } from './useInviteLinkRequests'

export type InviteRequestDetail = { request: InviteLinkRequest; events: InviteRequestEvent[] } | null
export type { InviteRequestAction, InviteRequestActionResult }

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const dateTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

async function loadDetail(requestId: string): Promise<InviteRequestDetail> {
  const [request, events] = await Promise.all([
    supabase.from('invite_link_requests').select(INVITE_REQUEST_FIELDS).eq('id', requestId).maybeSingle(),
    supabase.from('invite_link_request_events').select('id, request_id, action, actor_email, detail, created_at').eq('request_id', requestId).order('created_at', { ascending: true }),
  ])
  if (request.error) throw request.error
  if (!request.data) return null
  return { request: request.data as unknown as InviteLinkRequest, events: (events.data ?? []) as InviteRequestEvent[] }
}

type Props = {
  /** Called after a successful resend so the page can reload its list. */
  onResolved?: () => void
  load?: (requestId: string) => Promise<InviteRequestDetail>
  send?: (requestId: string, action: InviteRequestAction) => Promise<InviteRequestActionResult>
}

/**
 * Shown on User Management, Dealer Details > Access, Company Profile > Team Management and Billing Access
 * when the page is opened from a bell "View User" (?inviteRequest=<id>). Row-level security decides
 * whether the request is visible at all; the server re-checks before resending or dismissing. Opening an
 * open request asks the server to check the person is still pending; if not, it is closed as
 * "No longer pending" (logged, nothing sent).
 */
export function InviteLinkRequestPanel({ onResolved, load = loadDetail, send = sendInviteRequestAction }: Props) {
  const [params, setParams] = useSearchParams()
  const requestId = params.get(INVITE_REQUEST_QUERY_PARAM) ?? ''
  const [detail, setDetail] = useState<InviteRequestDetail>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading')
  const [busy, setBusy] = useState<InviteRequestAction | null>(null)
  const inFlight = useRef(false)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const panelRef = useRef<HTMLElement>(null)

  const reload = useCallback(async (id: string) => {
    try {
      const next = await load(id)
      setDetail(next)
      setState(next ? 'ready' : 'missing')
    } catch {
      setState('error')
    }
  }, [load])

  useEffect(() => {
    if (!uuidPattern.test(requestId)) return
    let current = true
    load(requestId).then((next) => {
      if (!current) return
      setDetail(next); setState(next ? 'ready' : 'missing'); setNotice(''); setActionError('')
      // Bring the request into view: on Dealer Details it sits below the dealer header.
      panelRef.current?.scrollIntoView?.({ block: 'start' })
      if (next) void markInviteRequestRead(requestId).then(() => announceInviteRequestsChanged())
      if (next?.request.status === 'open') {
        void send(requestId, 'check').then(async (result) => {
          if (!current || !result.ok || result.status !== 'no_longer_pending') return
          setNotice(result.notice || COPY.noLongerPendingNotice)
          const refreshed = await load(requestId).catch(() => null)
          if (current && refreshed) setDetail(refreshed)
          announceInviteRequestsChanged()
        })
      }
    }).catch(() => { if (current) setState('error') })
    return () => { current = false }
  }, [requestId, load, send])

  if (!requestId) return null

  function close() {
    const next = new URLSearchParams(params)
    next.delete(INVITE_REQUEST_QUERY_PARAM)
    setParams(next, { replace: true })
  }

  async function act(action: 'resend' | 'dismiss') {
    if (!detail || inFlight.current) return
    inFlight.current = true
    setBusy(action); setNotice(''); setActionError('')
    const result = await send(detail.request.id, action)
    inFlight.current = false
    setBusy(null)
    if (result.ok) {
      setNotice(result.notice || (action === 'resend' ? COPY.resentNotice : COPY.dismissedNotice))
      if (action === 'resend' && result.status === 'resolved') onResolved?.()
    } else {
      setActionError(result.error)
    }
    await reload(detail.request.id)
    announceInviteRequestsChanged()
  }

  const request = detail?.request
  const titleId = 'invite-request-panel-title'
  return <section ref={panelRef} className="content-card invite-request-panel" aria-labelledby={titleId} data-testid="invite-request-panel">
    <header className="invite-request-panel__header">
      <h2 id={titleId}>{COPY.panelTitle}</h2>
      <button className="button button--outline button--compact" type="button" onClick={close}>Close</button>
    </header>
    {!uuidPattern.test(requestId) || state === 'missing' ? <p role="alert">{COPY.notFound}</p>
      : state === 'error' ? <p className="message message--error" role="alert">We could not load this request. Please refresh and try again.</p>
      : state === 'loading' || !request ? <p>Loading request…</p>
      : <>
        {notice && <p className="message message--success" role="status">{notice}</p>}
        {actionError && <p className="message message--error" role="alert">{actionError}</p>}
        <dl className="invite-request-panel__fields">
          {inviteRequestDetails(request, (iso) => dateTime.format(new Date(iso))).map((field) => <div key={field.label}><dt>{field.label}</dt><dd>
            {field.label === COPY.fieldStatus ? <span className={`invite-request-status invite-request-status--${request.status}`}>{field.value}</span> : field.value}
          </dd></div>)}
          <div><dt>{COPY.fieldTimes}</dt><dd>{request.request_count}</dd></div>
        </dl>
        {request.status === 'open' && request.last_error && !actionError && <p className="message message--error" role="alert">{COPY.resendFailed(request.last_error)}</p>}
        {request.status === 'open' && <div className="invite-request-panel__actions">
          <button className="button button--primary" type="button" disabled={busy !== null} onClick={() => void act('resend')}>{busy === 'resend' ? COPY.resending : COPY.resend}</button>
          <button className="button button--outline" type="button" disabled={busy !== null} onClick={() => void act('dismiss')}>{busy === 'dismiss' ? COPY.dismissing : COPY.dismiss}</button>
        </div>}
        {detail.events.length > 0 && <div className="invite-request-panel__history">
          <h3>{COPY.historyTitle}</h3>
          <ol>{detail.events.map((event) => <li key={event.id}>
            <span>{INVITE_REQUEST_EVENT_LABELS[event.action] ?? event.action}</span>
            <time dateTime={event.created_at}>{dateTime.format(new Date(event.created_at))}</time>
            {event.actor_email && <small>by {event.actor_email}</small>}
            {(event.action === 'resend_failed' || event.action === 'no_longer_pending') && event.detail && <small>{event.detail}</small>}
          </li>)}</ol>
        </div>}
      </>}
  </section>
}
