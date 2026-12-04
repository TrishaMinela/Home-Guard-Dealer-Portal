import { INVITE_REQUEST_COPY as COPY, INVITE_REQUEST_ROLE_LABELS } from './inviteRequestCopy.ts'
import { INVITE_REQUEST_QUERY_PARAM } from './inviteRequestConfig.ts'

export type InviteRequestScope = 'dealer' | 'internal' | 'billing_client'
export type InviteRequestStatus = 'open' | 'resolved' | 'dismissed' | 'no_longer_pending'

/** A row of public.invite_link_requests as row-level security returns it to a signed-in admin. */
export type InviteLinkRequest = {
  id: string
  scope: InviteRequestScope
  dealer_id: string | null
  target_email: string
  target_role: string
  status: InviteRequestStatus
  request_count: number
  first_requested_at: string
  last_requested_at: string
  last_attempt_at: string | null
  last_error: string | null
  resolved_at: string | null
  resolved_by_email?: string | null
  dealer?: { company_name: string | null } | null
}

export type InviteRequestEvent = { id: string; request_id: string; action: string; actor_email?: string | null; detail: string | null; created_at: string }

export const INVITE_REQUEST_FIELDS = 'id, scope, dealer_id, target_email, target_role, status, request_count, first_requested_at, last_requested_at, last_attempt_at, last_error, resolved_at, resolved_by_email, dealer:dealers(company_name)'

/** admin = Home Guard admin console (Super Admins; Billing Admins for billing-client requests); dealer = Dealer Portal (that dealership's Dealer Admins). */
export type InviteRequestSurface = { kind: 'admin' } | { kind: 'dealer'; dealerId: string }

export function inviteRequestPath(request: Pick<InviteLinkRequest, 'id' | 'scope' | 'dealer_id'>, surface: InviteRequestSurface): string | null {
  const query = `?${INVITE_REQUEST_QUERY_PARAM}=${encodeURIComponent(request.id)}`
  if (surface.kind === 'dealer') {
    return request.scope === 'dealer' && request.dealer_id === surface.dealerId ? `/company/team${query}` : null
  }
  if (request.scope === 'dealer') return request.dealer_id ? `/admin/dealers/${request.dealer_id}/access${query}` : null
  if (request.scope === 'internal') return `/admin/users${query}`
  return `/admin/billing/access${query}`
}

/** The dealership name for dealer requests; nothing for internal and billing-client requests (not applicable). */
export function inviteRequestPlace(request: Pick<InviteLinkRequest, 'scope' | 'dealer'>): string | null {
  if (request.scope !== 'dealer') return null
  return request.dealer?.company_name?.trim() || 'Dealership'
}

export function inviteRequestRoleLabel(role: string): string {
  return INVITE_REQUEST_ROLE_LABELS[role] ?? role
}

export function inviteRequestStatusLabel(status: InviteRequestStatus): string {
  return status === 'open' ? COPY.statusOpen : status === 'resolved' ? COPY.statusResolved
    : status === 'no_longer_pending' ? COPY.statusNoLongerPending : COPY.statusDismissed
}

const requestedAtFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
export const formatInviteRequestTime = (iso: string) => requestedAtFormat.format(new Date(iso))

export type InviteRequestDetailField = { label: string; value: string }

/** The fields shown on a request in the bell and on the request panel. Never a token or password. */
export function inviteRequestDetails(request: InviteLinkRequest, formatTime: (iso: string) => string = formatInviteRequestTime): InviteRequestDetailField[] {
  const fields: InviteRequestDetailField[] = [
    { label: COPY.fieldEmail, value: request.target_email },
    { label: COPY.fieldRole, value: inviteRequestRoleLabel(request.target_role) },
  ]
  const place = inviteRequestPlace(request)
  if (place) fields.push({ label: COPY.fieldDealership, value: place })
  fields.push({ label: COPY.fieldRequested, value: formatTime(request.last_requested_at) })
  fields.push({ label: COPY.fieldStatus, value: inviteRequestStatusLabel(request.status) })
  if (request.status !== 'open' && request.resolved_by_email) {
    fields.push({ label: COPY.fieldHandledBy, value: request.resolved_at ? `${request.resolved_by_email}, ${formatTime(request.resolved_at)}` : request.resolved_by_email })
  }
  return fields
}

/** Same shape as PortalNotification in components/NotificationLauncher.tsx (kept here so server-side tests can import this file). */
export type InviteRequestNotification = {
  id: string
  type: 'invite_request'
  title: string
  message: string
  actionLabel: string
  path: string
  occurredAt?: string
  occurrenceCount?: number
  isRead?: boolean
  details: InviteRequestDetailField[]
  /** The request id and whether it is still open (only open requests get Resend Invitation / Dismiss). */
  inviteRequest: { id: string; open: boolean }
}

export const INVITE_REQUEST_NOTIFICATION_PREFIX = 'invite-request-'

/**
 * Bell entries. An open request is unread until this admin opens it; resolved and dismissed
 * requests stay listed as read history. A dealer surface never lists another dealership's request,
 * even if a response ever contained one (row-level security already scopes it).
 */
export function inviteRequestNotifications(requests: readonly InviteLinkRequest[], readIds: ReadonlySet<string>, surface: InviteRequestSurface, formatTime: (iso: string) => string = formatInviteRequestTime): InviteRequestNotification[] {
  const items: InviteRequestNotification[] = []
  for (const request of requests) {
    const path = inviteRequestPath(request, surface)
    if (!path) continue
    items.push({
      id: `${INVITE_REQUEST_NOTIFICATION_PREFIX}${request.id}`,
      type: 'invite_request',
      title: COPY.notificationTitle,
      message: COPY.notificationDescription,
      actionLabel: COPY.viewUser,
      path,
      occurredAt: request.last_requested_at,
      occurrenceCount: request.request_count,
      isRead: request.status !== 'open' || readIds.has(request.id),
      details: inviteRequestDetails(request, formatTime),
      inviteRequest: { id: request.id, open: request.status === 'open' },
    })
  }
  return items
}

export function inviteRequestIdFromNotification(notificationId: string): string | null {
  return notificationId.startsWith(INVITE_REQUEST_NOTIFICATION_PREFIX) ? notificationId.slice(INVITE_REQUEST_NOTIFICATION_PREFIX.length) : null
}
