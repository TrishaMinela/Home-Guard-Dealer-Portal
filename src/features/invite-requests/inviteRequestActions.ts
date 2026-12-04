import { supabase } from '../../lib/supabase'
import { INVITE_LINK_REQUESTS_ENDPOINT } from './inviteRequestConfig'

export type InviteRequestAction = 'check' | 'resend' | 'dismiss'
export type InviteRequestActionStatus = 'open' | 'resolved' | 'dismissed' | 'no_longer_pending'
export type InviteRequestActionResult =
  | { ok: true; status: InviteRequestActionStatus; notice: string }
  | { ok: false; error: string; code?: string }

/**
 * Admin actions on one request, sent with the admin's own session. The server re-checks who may act,
 * holds a lock while a resend runs, and resolves the request only after the existing resend succeeds.
 */
export async function sendInviteRequestAction(requestId: string, action: InviteRequestAction): Promise<InviteRequestActionResult> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, error: 'Your session has expired. Please sign in again.' }
  try {
    const response = await fetch(INVITE_LINK_REQUESTS_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, requestId }),
    })
    const body = await response.json().catch(() => ({})) as { status?: InviteRequestActionStatus; notice?: string; error?: string; code?: string }
    return response.ok
      ? { ok: true, status: body.status ?? 'open', notice: body.notice ?? '' }
      : { ok: false, error: body.error ?? 'The request could not be completed. Try again.', code: body.code }
  } catch {
    return { ok: false, error: 'The request could not be completed. Check your connection and try again.' }
  }
}
