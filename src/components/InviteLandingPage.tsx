import { useEffect, useRef, useState } from 'react'
import { AuthBrand } from './AuthBrand'
import { classifyInviteLinkError } from '../utils/inviteLinkProblem'

export function InviteLandingPage() {
  // Fragments never reach the server; keep the hash in memory only and remove it
  // from the address bar before loading any external resources or navigating.
  const token = useRef(new URLSearchParams(window.location.hash.slice(1)).get('token_hash') ?? '')
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    window.history.replaceState({}, document.title, '/auth/invite/continue')
  }, [])

  async function accept() {
    if (inFlight.current) return
    if (!token.current) {
      window.location.assign('/auth/invite?invite_status=invalid')
      return
    }
    inFlight.current = true
    setBusy(true)
    setMessage('')
    try {
      const { supabase } = await import('../lib/supabase')
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: token.current, type: 'invite' })
      if (error) {
        const problem = classifyInviteLinkError(error.code ?? '', error.message)
        token.current = ''
        window.location.assign(`/auth/invite?invite_status=${problem}`)
        return
      }
      if (!data.session) {
        token.current = ''
        window.location.assign('/auth/invite?invite_status=invalid')
        return
      }
      token.current = ''
      window.location.assign('/auth/invite#type=invite')
    } catch {
      setMessage('We could not verify your invitation. Please try again.')
      inFlight.current = false
      setBusy(false)
    }
  }

  return <main className="invite-page"><section className="invite-card">
    <AuthBrand subtitle="Dealer Portal" bordered />
    <div className="invite-state">
      <p className="eyebrow">Secure invitation</p>
      <h1>Welcome to Home Guard Industries</h1>
      <p>Continue to securely set up your account. Your invitation is verified only when you continue.</p>
      {message && <p className="message message--error" role="alert">{message}</p>}
      <button className="button button--primary invite-action" type="button" disabled={busy} onClick={() => void accept()}>{busy ? 'Verifying…' : 'Continue to Set Up Your Account'}</button>
    </div>
  </section></main>
}
