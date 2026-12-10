import { useEffect, useState, type FormEvent } from 'react'
import type { AuthError, User } from '@supabase/supabase-js'
import { BrowserRouter } from 'react-router-dom'
import { adminDisplayName } from './components/adminAccount'
import { AdminLayout } from './components/AdminLayout'
import { BillingClientLayout } from './components/BillingClientLayout'
import { ForgotPasswordPage } from './components/ForgotPasswordPage'
import { InviteSetupPage } from './components/InviteSetupPage'
import { LoginPage } from './components/LoginPage'
import { PortalLayout } from './components/PortalLayout'
import { ResetPasswordPage } from './components/ResetPasswordPage'
import { AuthBrand } from './components/AuthBrand'
import { useAccountAccess } from './hooks/useAccountAccess'
import { supabase } from './lib/supabase'
import type { TutorialPersistence } from './components/WelcomeTutorial'
import { tutorialMetadata, tutorialStatusFromMetadata, tutorialStepFromMetadata } from './features/welcome-tutorial/tutorial'
import './App.css'
import './styles/dealerDetail.css'
// Shared controls last, so selects, buttons and selected states look the same on every page.
import './styles/controls.css'

function authenticationErrorMessage(error: AuthError): string {
  if (error.code === 'invalid_credentials') return 'The email or password is incorrect.'
  if (error.status === 429) return 'Too many sign-in attempts. Please wait a moment and try again.'
  return 'We could not sign you in right now. Please try again.'
}

function App() {
  const isInviteRoute = window.location.pathname === '/auth/invite'
  const isForgotPasswordRoute = window.location.pathname === '/auth/forgot-password'
  const isResetPasswordRoute = window.location.pathname === '/auth/reset-password'
  const [user, setUser] = useState<User | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isLoadingSession, setIsLoadingSession] = useState(true)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const {
    access,
    isLoading: isLoadingAccess,
    updateDealer,
  } = useAccountAccess(user)

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null)
      setIsLoadingSession(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      setIsLoadingSession(false)
    })

    return () => subscription.unsubscribe()
  }, [])

  if (isInviteRoute) return <InviteSetupPage />
  if (isForgotPasswordRoute) return <ForgotPasswordPage />
  if (isResetPasswordRoute) return <ResetPasswordPage />

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setIsSigningIn(true)

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (signInError) {
      setError(authenticationErrorMessage(signInError))
    }

    setIsSigningIn(false)
  }

  async function handleSignOut() {
    setError('')
    setPassword('')
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'global' })
    if (!signOutError) return
    const { error: localError } = await supabase.auth.signOut({ scope: 'local' })
    if (localError) setError('We could not sign you out. Please try again.')
  }

  if (isLoadingSession) {
    return <div className="app-status">Loading portal...</div>
  }

  if (!user) {
    return (
      <LoginPage
        email={email}
        password={password}
        error={error}
        isSigningIn={isSigningIn}
        onEmailChange={setEmail}
        onPasswordChange={setPassword}
        onSubmit={handleSignIn}
      />
    )
  }

  if (isLoadingAccess) {
    return <div className="app-status">Loading account...</div>
  }

  if (!access || access.type === 'none') {
    return (
      <main className="access-state">
        <section className="access-state__card">
          <div className="brand-mark" aria-hidden="true">
            HG
          </div>
          <h1>Home Guard Dealer Portal</h1>
          <p className="message message--error">
            {access?.message ?? 'Unable to verify your account access.'}
          </p>
          <p className="account-email">Signed in as: {user.email}</p>
          {error && <p className="message message--error">{error}</p>}
          <button className="button button--primary" onClick={handleSignOut}>
            Sign Out
          </button>
        </section>
      </main>
    )
  }

  if (access.type === 'dealer_unavailable') {
    return (
      <main className="access-state">
        <section className="access-state__card">
          <AuthBrand subtitle="Dealer Portal" />
          <h1>Portal access unavailable</h1>
          <p>{access.message}</p>
          <p className="account-email">Signed in as: {user.email}</p>
          {error && <p className="message message--error">{error}</p>}
          <button className="button button--primary" type="button" onClick={() => void handleSignOut()}>
            Sign Out
          </button>
        </section>
      </main>
    )
  }

  // The signed-in user's own profile data (user_metadata). Display preference only: no access rule reads it.
  // Every Portal role (Dealer Admin, Dealer Member, Home Guard admins) uses the same saved progress.
  const tutorial: TutorialPersistence = {
    status: tutorialStatusFromMetadata(user.user_metadata),
    step: tutorialStepFromMetadata(user.user_metadata),
    save: async ({ status, step }) => {
      const { error: saveError } = await supabase.auth.updateUser({ data: tutorialMetadata(status, step) })
      if (saveError) throw saveError
    },
  }

  if (access.type === 'admin') {
    return (
      <BrowserRouter>
        <AdminLayout
          email={user.email ?? ''}
          displayName={adminDisplayName(user.user_metadata)}
          isInternalBillingAdmin={access.isInternalBillingAdmin}
          isBillingAccessManager={access.isBillingAccessManager}
          userId={access.userId}
          tutorial={tutorial}
          signOutError={error}
          onSignOut={handleSignOut}
        />
      </BrowserRouter>
    )
  }

  if (access.type === 'billing_client') {
    return (
      <BrowserRouter>
        <BillingClientLayout email={user.email ?? ''} accounts={access.billingAccounts} signOutError={error} onSignOut={handleSignOut} />
      </BrowserRouter>
    )
  }

  return (
    <BrowserRouter>
      <PortalLayout
        dealer={access.dealer}
        dealerRole={access.dealerRole}
        userId={access.userId}
        tutorial={tutorial}
        email={user.email ?? ''}
        signOutError={error}
        onSignOut={handleSignOut}
        onDealerUpdated={updateDealer}
      />
    </BrowserRouter>
  )
}

export default App
