// What went wrong with an invitation link, as far as Supabase lets the browser know.
//
// When an emailed link cannot be used, Supabase sends the person back to /auth/invite with an error in the
// URL hash (or query), for example `#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`.
// Supabase uses the SAME `otp_expired` answer for a link that timed out, one that was already used and one that an email
// scanner opened first, so those three show one "expired" page; asking for a new invitation is the right next step for all.
// Only an explicit "already used" description is shown as the separate "used" page. Anything else is "invalid".

export type InviteLinkProblem = 'expired' | 'used' | 'invalid'

/** The one verified HGI contact: published on https://homeguardindustries.com and https://homeguardindustries.com/contact/ and already used in the Portal footer. */
export const HGI_CONTACT_EMAIL = 'getintouch@homeguardindustries.com'
export const HGI_CONTACT_SUBJECT = 'Home Guard Dealer Portal invitation'
export const HGI_CONTACT_HREF = `mailto:${HGI_CONTACT_EMAIL}?subject=${encodeURIComponent(HGI_CONTACT_SUBJECT)}`

/** Remembered in the address bar after the error hash is cleared, so a refresh keeps the same page. It carries no token. */
export const INVITE_STATUS_PARAM = 'invite_status'

const PROBLEMS: readonly InviteLinkProblem[] = ['expired', 'used', 'invalid']

export function classifyInviteLinkError(code: string, description: string): InviteLinkProblem {
  const errorCode = code.trim().toLowerCase()
  const text = description.trim().toLowerCase()
  if (errorCode === 'otp_expired' || /\bexpired\b/.test(text)) return 'expired'
  if (/already (been )?(used|confirmed|accepted|consumed)|link (was|has been) used/.test(text)) return 'used'
  return 'invalid'
}

function fromParams(params: URLSearchParams): InviteLinkProblem | null {
  const error = params.get('error') ?? ''
  const code = params.get('error_code') ?? ''
  if (!error && !code) return null
  return classifyInviteLinkError(code, params.get('error_description') ?? '')
}

/** Reads the URL the browser landed on. Returns null when the URL carries no problem (a normal invitation, or a plain visit). */
export function readInviteLinkProblem(search: string, hash: string): InviteLinkProblem | null {
  const query = new URLSearchParams(search.replace(/^\?/, ''))
  const fragment = new URLSearchParams(hash.replace(/^#/, ''))
  const fromError = fromParams(fragment) ?? fromParams(query)
  if (fromError) return fromError
  const hasLink = query.get('type') === 'invite' || fragment.get('type') === 'invite' || (fragment.has('access_token') && fragment.has('refresh_token'))
  if (hasLink) return null
  const remembered = query.get(INVITE_STATUS_PARAM)
  return PROBLEMS.find((problem) => problem === remembered) ?? null
}
