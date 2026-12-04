// Every user-facing string for expired-invitation link requests lives here.
// Strings marked VERBATIM are Trisha's exact wording (t296u / t297u); change them only with her approval.
// The rest are short supporting labels and messages written to match.

export const INVITE_REQUEST_COPY = {
  /** VERBATIM */ expiredTitle: 'Your invitation has expired',
  /** VERBATIM */ expiredBody: 'Your invitation link is no longer valid.',
  /** VERBATIM. Shown only when VITE_INVITE_LINK_24H_CONFIRMED=true (see inviteRequestConfig.ts). */
  expired24h: 'Invitation links expire 24 hours after they are sent.',
  /** VERBATIM */ expiredPrompt: 'You can request a new invitation below. An authorized Home Guard or dealer administrator will review your request and send you a new link.',
  /** VERBATIM */ pendingNotice: 'Your invitation is still pending. You do not need to create another account.',
  emailLabel: 'Email address',
  emailInvalid: 'Enter a valid email address.',
  /** VERBATIM */ requestButton: 'Request New Invitation Link',
  requestSending: 'Sending request…',
  /** VERBATIM. The one generic confirmation; the API returns exactly this whatever the email. */
  confirmation: 'Your request has been received. If there is a pending invitation for this email, an authorized administrator can send you a new link.',
  networkError: 'We could not send your request. Check your connection and try again.',
  signInLabel: 'Return to Portal Sign In',

  /** VERBATIM */ notificationTitle: 'New Invitation Link Requested',
  /** VERBATIM */ notificationDescription: 'A pending user has requested a new Dealer Portal invitation.',
  /** VERBATIM */ viewUser: 'View User',
  /** VERBATIM */ resend: 'Resend Invitation',
  /** VERBATIM */ dismiss: 'Dismiss',
  resending: 'Sending…',
  dismissing: 'Dismissing…',
  panelTitle: 'Invitation link request',
  fieldEmail: 'User email',
  fieldRole: 'Requested role',
  fieldDealership: 'Dealer / company',
  fieldRequested: 'Requested',
  fieldTimes: 'Times requested',
  fieldStatus: 'Request status',
  fieldHandledBy: 'Handled by',
  statusOpen: 'Pending review',
  statusResolved: 'New invitation sent',
  statusDismissed: 'Dismissed',
  statusNoLongerPending: 'No longer pending',
  /** VERBATIM (t297u) */ resentNotice: 'A new invitation has been sent successfully.',
  dismissedNotice: 'The request was dismissed. No invitation was sent.',
  noLongerPendingNotice: 'This person is no longer pending (setup was completed or their access was removed), so no invitation was sent. The request has been closed.',
  resendFailed: (reason: string) => `The invitation was not sent: ${reason} The request is still open, so you can try again.`,
  inProgress: 'A new invitation for this request is already being sent. Wait a moment, then refresh.',
  alreadyHandled: 'This request was already handled.',
  notFound: 'This request is no longer available to you.',
  historyTitle: 'History',
} as const

export const INVITE_REQUEST_ROLE_LABELS: Record<string, string> = {
  dealer_admin: 'Dealer Admin',
  dealer_member: 'Dealer Member',
  super_admin: 'Super Admin',
  billing_admin: 'Billing Admin',
  hgi_representative: 'HGI Representative',
  billing_client: 'Billing Client',
}

export const INVITE_REQUEST_EVENT_LABELS: Record<string, string> = {
  requested: 'Requested a new link',
  repeat_request: 'Requested again',
  resend_failed: 'Resend failed',
  resent: 'New invitation sent',
  dismissed: 'Dismissed',
  no_longer_pending: 'Closed: no longer pending',
}
