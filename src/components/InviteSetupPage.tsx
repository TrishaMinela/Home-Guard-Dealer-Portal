import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AuthBrand } from './AuthBrand'
import { PasswordField } from './PasswordField'
import { supabase } from '../lib/supabase'
import { tutorialMetadata, tutorialStatusFromMetadata } from '../features/welcome-tutorial/tutorial'
import { authorizedDestination } from '../utils/authorizedDestination'
import { passwordRuleError } from '../utils/passwordRules'
import { portalEntryCopy } from '../utils/portalEntryCopy'
import { HGI_CONTACT_EMAIL, HGI_CONTACT_HREF, INVITE_STATUS_PARAM, readInviteLinkProblem, type InviteLinkProblem } from '../utils/inviteLinkProblem'
import { InviteLinkRequestForm } from '../features/invite-requests/InviteLinkRequestForm'
import { INVITE_REQUEST_COPY } from '../features/invite-requests/inviteRequestCopy'
import { inviteLink24hConfirmed } from '../features/invite-requests/inviteRequestConfig'

type InviteStep = 'loading' | 'welcome' | 'password' | 'ready' | 'existing' | InviteLinkProblem

function invitationSignal(): boolean {
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return search.get('type') === 'invite'
    || hash.get('type') === 'invite'
    || (hash.has('access_token') && hash.has('refresh_token'))
}

function invitationProblem(): InviteLinkProblem | null {
  return readInviteLinkProblem(window.location.search, window.location.hash)
}

function clearInviteUrl(problem?: InviteLinkProblem): void {
  // The error hash is cleared. A problem is remembered as a plain word (never a token) so a refresh shows the same page.
  window.history.replaceState({}, document.title, problem ? `/auth/invite?${INVITE_STATUS_PARAM}=${problem}` : '/auth/invite')
}

function InviteContactActions() {
  return <>
    <a className="button button--primary invite-action" href={HGI_CONTACT_HREF}>Contact Your HGI Representative</a>
    <a className="button button--outline invite-action" href="/">Return to Portal Sign In</a>
    <p className="invite-contact-note">Questions? Email <a href={HGI_CONTACT_HREF}>{HGI_CONTACT_EMAIL}</a>.</p>
  </>
}

export function InviteSetupPage() {
  const inviteSignal = useRef(invitationSignal())
  const isUpdatingPassword = useRef(false)
  const [linkProblem] = useState(invitationProblem)
  const [step, setStep] = useState<InviteStep>(() => linkProblem ?? 'loading')
  const [session, setSession] = useState<Session | null>(null)
  const [destination, setDestination] = useState('/billing')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    let current = true

    async function handleSession(nextSession: Session | null) {
      if (!current) return
      if (isUpdatingPassword.current) return
      setSession(nextSession)
      if (!nextSession) {
        setStep('invalid')
        return
      }

      let nextDestination: string | null
      try {
        nextDestination = await authorizedDestination(nextSession.user.id)
      } catch {
        if (current) setStep('invalid')
        return
      }
      if (!current) return
      setDestination(nextDestination ?? '/')
      setStep(inviteSignal.current ? 'welcome' : 'existing')
      clearInviteUrl()
    }

    if (linkProblem) {
      clearInviteUrl(linkProblem)
      return () => { current = false }
    }

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) {
        if (current) setStep('invalid')
        return
      }
      void handleSession(data.session)
    })

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (nextSession) void handleSession(nextSession)
    })

    return () => {
      current = false
      authListener.subscription.unsubscribe()
    }
  }, [linkProblem])

  async function completeSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!session || !inviteSignal.current) {
      setStep('invalid')
      return
    }
    const ruleError = passwordRuleError(password)
    if (ruleError) {
      setError(ruleError)
      return
    }
    if (password !== confirmation) {
      setError('Passwords do not match.')
      return
    }

    setIsSaving(true)
    isUpdatingPassword.current = true
    const { error: updateError } = await supabase.auth.updateUser({ password })
    if (!updateError && !tutorialStatusFromMetadata(session.user.user_metadata)) {
      // Marks this newly invited user so the welcome tutorial opens once after they sign in, for whichever Portal their role opens.
      // A separate, best-effort save: if it fails, setup still succeeds and the tutorial stays available from ⓘ.
      // Password resets, existing accounts and anyone who already finished or skipped it never get this mark.
      await supabase.auth.updateUser({ data: tutorialMetadata('pending') }).catch(() => undefined)
    }
    isUpdatingPassword.current = false
    setIsSaving(false)
    if (updateError) {
      setError('We could not complete your account setup. Request a new invitation or try again.')
      return
    }
    let nextDestination: string | null
    try {
      nextDestination = await authorizedDestination(session.user.id)
    } catch {
      setStep('invalid')
      return
    }
    setDestination(nextDestination ?? '/')
    setPassword('')
    setConfirmation('')
    inviteSignal.current = false
    setStep('ready')
  }

  function goToPortal() {
    window.location.assign(destination)
  }

  return <main className="invite-page">
    <section className="invite-card" aria-live="polite">
      <AuthBrand subtitle="Dealer Portal" bordered />

      {step === 'loading' && <div className="invite-state"><p className="eyebrow">Secure invitation</p><h1>Verifying your invitation…</h1><p>Please wait while we securely prepare your Portal access.</p></div>}

      {step === 'welcome' && <div className="invite-state">
        <p className="eyebrow">You've been invited</p>
        <h1>Welcome to Home Guard Industries</h1>
        <p>{portalEntryCopy(destination).summary}</p>
        <p>If you already use this portal, continue with your existing password from the sign-in page. A new invitation does not replace a password you have already created unless you choose a new one here.</p>
        <div className="invite-benefits"><span>Your account will give you access to:</span><ul>{portalEntryCopy(destination).benefits.map((item) => <li key={item}>{item}</li>)}</ul></div>
        <button className="button button--primary invite-action" type="button" onClick={() => setStep('password')}>Continue</button>
      </div>}

      {step === 'password' && <div className="invite-state">
        <p className="eyebrow">Account security</p>
        <h1>Create your password</h1>
        <p>Choose a secure password to finish setting up your Home Guard Portal access.</p>
        <form className="invite-form" onSubmit={(event) => void completeSetup(event)}>
          <PasswordField id="invite-password" label="New password" autoComplete="new-password" value={password} onChange={setPassword} disabled={isSaving} />
          <PasswordField id="invite-password-confirmation" label="Confirm password" autoComplete="new-password" value={confirmation} onChange={setConfirmation} disabled={isSaving} />
          <p className="invite-password-note">Use at least 10 characters, including a letter and a number.</p>
          {error && <p className="message message--error" role="alert">{error}</p>}
          <button className="button button--primary invite-action" type="submit" disabled={isSaving}>{isSaving ? 'Completing setup…' : 'Complete Account Setup'}</button>
        </form>
      </div>}

      {step === 'ready' && <div className="invite-state">
        <p className="eyebrow">Setup complete</p><h1>Your account is ready</h1><p>Your secure Portal access has been set up successfully.</p>
        <button className="button button--primary invite-action" type="button" onClick={goToPortal}>{portalEntryCopy(destination).button}</button>
      </div>}

      {step === 'existing' && <div className="invite-state">
        <p className="eyebrow">Account ready</p>
        <h1>Your Portal account is already configured</h1>
        <p>This invitation was opened for an account that is already set up. Continue with your existing password and your own portal access.</p>
        <button className="button button--primary invite-action" type="button" onClick={goToPortal}>Continue to Portal</button>
        <a className="auth-back-link" href="/">Sign in with your existing password</a>
      </div>}

      {step === 'expired' && <div className="invite-state">
        <p className="eyebrow">Invitation expired</p>
        <h1>{INVITE_REQUEST_COPY.expiredTitle}</h1>
        <p>{INVITE_REQUEST_COPY.expiredBody}{inviteLink24hConfirmed(import.meta.env) ? ` ${INVITE_REQUEST_COPY.expired24h}` : ''}</p>
        <p>{INVITE_REQUEST_COPY.expiredPrompt}</p>
        <p className="invite-pending-note">{INVITE_REQUEST_COPY.pendingNotice}</p>
        <InviteLinkRequestForm />
      </div>}

      {step === 'used' && <div className="invite-state">
        <p className="eyebrow">Invitation already used</p>
        <h1>This invitation link has already been used</h1>
        <p>Each invitation link works once. If you already created your password, return to sign in and use it.</p>
        <p>If you cannot sign in, contact the Home Guard representative or dealer administrator who invited you to request a new invitation.</p>
        <InviteContactActions />
      </div>}

      {step === 'invalid' && <div className="invite-state">
        <p className="eyebrow">Invitation unavailable</p>
        <h1>This invitation link is not valid</h1>
        <p>The link may be incomplete or damaged. Open the newest invitation email and use its button, or paste the full link into your browser.</p>
        <p>{INVITE_REQUEST_COPY.expiredPrompt}</p>
        <InviteLinkRequestForm />
        <a className="auth-back-link" href="/">{INVITE_REQUEST_COPY.signInLabel}</a>
      </div>}
    </section>
  </main>
}
