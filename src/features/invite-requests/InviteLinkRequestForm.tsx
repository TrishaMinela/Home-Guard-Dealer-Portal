import { useState, type FormEvent } from 'react'
import { INVITE_REQUEST_COPY as COPY } from './inviteRequestCopy'
import { INVITE_LINK_REQUESTS_ENDPOINT } from './inviteRequestConfig'

const emailPattern = /^\S+@\S+\.\S+$/

/**
 * Public "Request New Invitation Link" form on the expired/invalid invitation page.
 * The expired link carries no email or token, so the person types the address. The page always shows the
 * same confirmation, whatever the server found, and never signs anyone in.
 */
export function InviteLinkRequestForm({ endpoint = INVITE_LINK_REQUESTS_ENDPOINT }: { endpoint?: string }) {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = email.trim()
    if (!emailPattern.test(value)) { setError(COPY.emailInvalid); return }
    setError('')
    setState('sending')
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit', email: value }),
        credentials: 'omit',
      })
      if (!response.ok) throw new Error('request_failed')
      setState('sent')
    } catch {
      setState('idle')
      setError(COPY.networkError)
    }
  }

  if (state === 'sent') {
    return <div className="auth-success invite-request-confirmation" role="status"><p>{COPY.confirmation}</p></div>
  }
  return <form className="invite-form invite-request-form" onSubmit={(event) => void submit(event)} noValidate>
    <label htmlFor="invite-request-email">{COPY.emailLabel}</label>
    <input id="invite-request-email" type="email" autoComplete="email" inputMode="email" value={email}
      onChange={(event) => setEmail(event.target.value)} disabled={state === 'sending'} maxLength={320} />
    {error && <p className="message message--error" role="alert">{error}</p>}
    <button className="button button--primary invite-action" type="submit" disabled={state === 'sending'}>
      {state === 'sending' ? COPY.requestSending : COPY.requestButton}
    </button>
  </form>
}
