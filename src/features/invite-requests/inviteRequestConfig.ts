/**
 * The "links expire 24 hours after they are sent" sentence stays hidden until the live Supabase
 * email link expiry (Auth > Email > "Email OTP Expiration", mailer_otp_exp) is confirmed at 86400 seconds.
 * To turn it on: set VITE_INVITE_LINK_24H_CONFIRMED=true in the Vercel project (Production) and redeploy.
 * Any other value, or no value, keeps it off. Callers pass import.meta.env.
 */
export function inviteLink24hConfirmed(env: Record<string, unknown>): boolean {
  return env.VITE_INVITE_LINK_24H_CONFIRMED === 'true'
}

export const INVITE_LINK_REQUESTS_ENDPOINT = '/api/invite-link-requests'
export const INVITE_LINK_REQUESTS_CHANGED_EVENT = 'hgi:invite-link-requests-changed'
export const INVITE_REQUEST_QUERY_PARAM = 'inviteRequest'
