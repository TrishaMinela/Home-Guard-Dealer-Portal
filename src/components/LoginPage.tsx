import type { FormEvent } from 'react'
import { AuthBrand } from './AuthBrand'
import { PasswordField } from './PasswordField'

type LoginPageProps = {
  email: string
  password: string
  error: string
  isSigningIn: boolean
  onEmailChange: (value: string) => void
  onPasswordChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

export function LoginPage({
  email,
  password,
  error,
  isSigningIn,
  onEmailChange,
  onPasswordChange,
  onSubmit,
}: LoginPageProps) {
  return (
    <main className="login-page">
      <div className="login-shell">
        <AuthBrand subtitle="Dealer Portal" />

        <section className="login-card" aria-labelledby="login-title">
          <div className="login-card__intro">
            <h1 id="login-title">Welcome back</h1>
            <p>Sign in to your account. Dealers and Home Guard staff use this page.</p>
          </div>

          <form className="login-form" onSubmit={onSubmit}>
            <div className="login-form__field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="you@company.com"
                value={email}
                onChange={(event) => onEmailChange(event.target.value)}
                disabled={isSigningIn}
                required
              />
            </div>

            <div className="login-form__field">
              <PasswordField
                id="password"
                label="Password"
                autoComplete="current-password"
                value={password}
                onChange={onPasswordChange}
                disabled={isSigningIn}
                labelAside={<a className="login-form__forgot" href="/auth/forgot-password">Forgot password?</a>}
              />
            </div>

            <div className="form-message" aria-live="polite">
              {error && <p className="message message--error" role="alert">{error}</p>}
            </div>

            <button
              className="button button--primary button--full login-form__submit"
              type="submit"
              disabled={isSigningIn}
            >
              {isSigningIn ? 'Signing In...' : 'Sign In'}
            </button>
          </form>
        </section>

        <p className="login-help">Need access? Contact your Home Guard representative.</p>
      </div>
    </main>
  )
}
