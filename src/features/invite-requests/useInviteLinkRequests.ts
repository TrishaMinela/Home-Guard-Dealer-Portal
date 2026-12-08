import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { PortalNotification } from '../../components/NotificationLauncher'
import { INVITE_LINK_REQUESTS_CHANGED_EVENT } from './inviteRequestConfig'
import { INVITE_REQUEST_COPY as COPY } from './inviteRequestCopy'
import { sendInviteRequestAction, type InviteRequestAction, type InviteRequestActionResult } from './inviteRequestActions'
import {
  INVITE_REQUEST_FIELDS, inviteRequestIdFromNotification, inviteRequestNotifications,
  type InviteLinkRequest, type InviteRequestSurface,
} from './inviteRequestNotifications'

const HISTORY_LIMIT = 200

function isMissingTable(error: { code?: string; message?: string }): boolean {
  return error.code === '42P01' || error.code === 'PGRST205' || /could not find the table|does not exist/i.test(error.message ?? '')
}

export function markInviteRequestRead(requestId: string) {
  return supabase.from('invite_link_request_reads')
    .upsert({ request_id: requestId }, { onConflict: 'user_id,request_id', ignoreDuplicates: true })
}

export function announceInviteRequestsChanged() {
  window.dispatchEvent(new Event(INVITE_LINK_REQUESTS_CHANGED_EVENT))
}

/**
 * Invitation link requests for the bell. Row-level security returns only what this admin may act on
 * (Super Admins: all; Billing Admins: billing-client requests; Dealer Admins: their own dealership).
 * Open requests get Resend Invitation and Dismiss right in the bell; the server re-checks every action.
 * Until the database update is applied the table is missing and the bell simply shows nothing extra.
 * `kind` null = this signed-in user cannot handle requests here, so nothing is loaded.
 */
export function useInviteLinkRequests(kind: InviteRequestSurface['kind'] | null, dealerId = '', send: (requestId: string, action: InviteRequestAction) => Promise<InviteRequestActionResult> = sendInviteRequestAction) {
  const [requests, setRequests] = useState<InviteLinkRequest[]>([])
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const enabled = kind !== null
  const surface = useMemo<InviteRequestSurface | null>(
    () => (kind === 'admin' ? { kind: 'admin' } : kind === 'dealer' ? { kind: 'dealer', dealerId } : null),
    [kind, dealerId],
  )

  const refresh = useCallback(async () => {
    if (!enabled) return
    const result = await supabase.from('invite_link_requests').select(INVITE_REQUEST_FIELDS)
      .order('last_requested_at', { ascending: false }).limit(HISTORY_LIMIT)
    if (result.error) {
      if (!isMissingTable(result.error)) {
        console.error('Failed to load invitation link requests.', result.error)
        setError('We could not load invitation requests. Please refresh and try again.')
      }
      setRequests([])
      return
    }
    const rows = (result.data ?? []) as unknown as InviteLinkRequest[]
    const reads = rows.length
      ? await supabase.from('invite_link_request_reads').select('request_id').in('request_id', rows.map((row) => row.id))
      : { data: [], error: null }
    if (reads.error) console.error('Failed to load invitation request receipts.', reads.error)
    setError('')
    setRequests(rows)
    setReadIds(new Set(((reads.data ?? []) as Array<{ request_id: string }>).map((row) => row.request_id)))
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    const timeoutId = window.setTimeout(() => void refresh(), 0)
    const handleRefresh = () => void refresh()
    window.addEventListener(INVITE_LINK_REQUESTS_CHANGED_EVENT, handleRefresh)
    window.addEventListener('focus', handleRefresh)
    return () => {
      window.clearTimeout(timeoutId)
      window.removeEventListener(INVITE_LINK_REQUESTS_CHANGED_EVENT, handleRefresh)
      window.removeEventListener('focus', handleRefresh)
    }
  }, [enabled, refresh])

  const runAction = useCallback(async (requestId: string, action: 'resend' | 'dismiss') => {
    const result = await send(requestId, action)
    if (result.ok) {
      // Show the new status straight away; the refresh below brings the server's copy.
      const status = result.status === 'open' ? 'open' : result.status
      setRequests((current) => current.map((row) => row.id === requestId ? { ...row, status, resolved_at: new Date().toISOString(), last_error: null } : row))
    }
    void refresh()
    announceInviteRequestsChanged()
    if (!result.ok) return { ok: false, message: result.error }
    const fallback = action === 'resend' ? COPY.resentNotice : COPY.dismissedNotice
    return { ok: true, message: result.notice || fallback, resent: action === 'resend' && result.status === 'resolved' }
  }, [send, refresh])

  const notifications: PortalNotification[] = useMemo(() => {
    if (!surface) return []
    return inviteRequestNotifications(requests, readIds, surface).map(({ inviteRequest, ...notification }) => ({
      ...notification,
      actions: inviteRequest.open ? [
        { key: 'resend', label: COPY.resend, busyLabel: COPY.resending, primary: true, run: () => runAction(inviteRequest.id, 'resend') },
        { key: 'dismiss', label: COPY.dismiss, busyLabel: COPY.dismissing, run: () => runAction(inviteRequest.id, 'dismiss') },
      ] : [],
    }))
  }, [requests, readIds, surface, runAction])

  const markAsRead = useCallback((notification: Pick<PortalNotification, 'id'>) => {
    const requestId = inviteRequestIdFromNotification(notification.id)
    if (!requestId || readIds.has(requestId)) return
    setReadIds((current) => new Set(current).add(requestId))
    void markInviteRequestRead(requestId).then(({ error: mutationError }) => {
      if (!mutationError) return
      console.error('Failed to mark invitation request as read.', mutationError)
      setReadIds((current) => { const next = new Set(current); next.delete(requestId); return next })
    })
  }, [readIds])

  return { notifications, markAsRead, error, refresh }
}
