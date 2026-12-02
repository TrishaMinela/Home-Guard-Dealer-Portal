import { createContext, useCallback, useContext, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  resumeIndex,
  shouldAutoOpenTutorial,
  stateOnLeave,
  tourIntro,
  tutorialDeviceKey,
  tutorialEyebrow,
  tutorialHelpLabel,
  tutorialStepPath,
  tutorialSteps,
  welcomeDescription,
  welcomeTitle,
  type TutorialRole,
  type LeaveReason,
  type TutorialSave,
  type TutorialStep,
  type TutorialStepId,
  type TutorialStatus,
} from '../features/welcome-tutorial/tutorial'
import { useDialogBehavior } from './modal/useDialogBehavior'
import '../styles/welcomeTutorial.css'

export type TutorialPersistence = {
  /** Saved on the user's account (Supabase Auth user_metadata). null = nothing saved. */
  status: TutorialStatus | null
  /** Where the user left off, when status is in_progress. */
  step?: TutorialStepId | null
  /** Saves the user's choice or place to their account. May fail; the same-device backup still applies. */
  save: (state: TutorialSave) => Promise<void>
}

type TutorialContextValue = { open: () => void; role: TutorialRole }

const TutorialContext = createContext<TutorialContextValue | null>(null)

type DeviceState = { status: TutorialStatus; step: TutorialStepId | null }

function readDevice(userId: string | undefined): DeviceState | null {
  if (!userId) return null
  try {
    const [status, step] = (window.localStorage.getItem(tutorialDeviceKey(userId)) ?? '').split(':')
    if (status === 'completed' || status === 'skipped') return { status, step: null }
    if (status === 'in_progress') return { status, step: (step as TutorialStepId) || null }
    return null
  } catch {
    return null
  }
}

function writeDevice(userId: string | undefined, state: TutorialSave) {
  if (!userId) return
  try {
    window.localStorage.setItem(tutorialDeviceKey(userId), state.step ? `${state.status}:${state.step}` : state.status)
  } catch {
    // Storage can be unavailable (private mode). The account setting still applies.
  }
}

/**
 * After a step's button opens a page, moves keyboard focus to that page's heading so screen readers start there.
 * Pages that load data may replace their heading once, so this keeps checking briefly. It stops as soon as the
 * user moves focus themselves, or presses a key or taps.
 */
function focusPageHeading() {
  const deadline = Date.now() + 2500
  let stopped = false
  const stop = () => { stopped = true }
  window.addEventListener('keydown', stop, { once: true })
  window.addEventListener('pointerdown', stop, { once: true })
  const finish = () => {
    window.removeEventListener('keydown', stop)
    window.removeEventListener('pointerdown', stop)
  }
  let scrolled: Element | null = null
  const attempt = () => {
    if (stopped || Date.now() > deadline) return finish()
    const heading = document.querySelector<HTMLElement>('main h1')
    const active = document.activeElement
    const free = !active || active === document.body || !active.isConnected
    if (heading && !document.querySelector('dialog[open]') && free) {
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
      if (scrolled !== heading) { heading.scrollIntoView({ block: 'start' }); scrolled = heading }
    }
    window.requestAnimationFrame(attempt)
  }
  window.requestAnimationFrame(() => window.requestAnimationFrame(attempt))
}

type ProviderProps = {
  role: TutorialRole
  userId?: string
  persistence?: TutorialPersistence
  children: ReactNode
}

/** Portal tutorial for every role: opens by itself once for a newly invited user, and any time from an ⓘ Tutorial button. */
export function WelcomeTutorialProvider({ role, userId, persistence, children }: ProviderProps) {
  const navigate = useNavigate()
  const device = useMemo(() => readDevice(userId), [userId])
  // Decided once, when the portal first shows after sign-in. Later account updates never reopen it.
  const [isOpen, setIsOpen] = useState(() => shouldAutoOpenTutorial(persistence?.status ?? null, device?.status ?? null))
  const [savedThisVisit, setSavedThisVisit] = useState<TutorialSave | null>(null)
  // The account is the source of truth. The device copy only fills in when the account still says "pending" (a failed save).
  const accountStatus = persistence?.status ?? null
  const fromDevice = accountStatus === 'pending' && device && device.status !== 'pending'
  const status: TutorialStatus | null = savedThisVisit?.status ?? (fromDevice ? device.status : accountStatus)
  const step: TutorialStepId | null = savedThisVisit ? savedThisVisit.step ?? null : fromDevice ? device.step : persistence?.step ?? null
  const resumeAt = resumeIndex(role, status, step)

  const open = useCallback(() => setIsOpen(true), [])

  const close = useCallback((reason: LeaveReason, index: number, target?: TutorialStep) => {
    setIsOpen(false)
    const next = stateOnLeave(role, status, reason, index)
    if (next) {
      setSavedThisVisit(next)
      writeDevice(userId, next)
      void persistence?.save(next).catch(() => undefined)
    }
    if (reason === 'action' && target) {
      // Never a page this role cannot open: the path comes from the same admin-only rule as the menu.
      const path = tutorialStepPath(role, target)
      if (path) {
        navigate(path)
        focusPageHeading()
      }
    }
  }, [role, status, userId, persistence, navigate])

  const value = useMemo(() => ({ open, role }), [open, role])

  return (
    <TutorialContext.Provider value={value}>
      {children}
      {isOpen ? <WelcomeTutorialDialog role={role} resumeAt={resumeAt} onClose={close} /> : null}
    </TutorialContext.Provider>
  )
}

/** ⓘ Tutorial control. Renders nothing outside a tutorial provider (for example HGI staff editing a dealer). */
export function TutorialHelpButton({ className = '' }: { className?: string }) {
  const context = useContext(TutorialContext)
  if (!context) return null
  return (
    <button type="button" className={`tutorial-help ${className}`.trim()} aria-haspopup="dialog" aria-label={tutorialHelpLabel(context.role)} title="Help and tutorial" onClick={context.open}>
      <span className="tutorial-help__icon" aria-hidden="true">i</span>
      <span className="tutorial-help__label">Tutorial</span>
    </button>
  )
}

const icons: Record<TutorialStepId, ReactNode> = {
  dashboard: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  company: <><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" /><path d="M16 9h2a2 2 0 0 1 2 2v10" /><path d="M8 7h4M8 11h4M8 15h4M3 21h18" /></>,
  branding: <><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.9 1.8-1.9 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3Z" /><circle cx="7.5" cy="11" r="1.2" /><circle cx="10" cy="7" r="1.2" /><circle cx="15" cy="7.5" r="1.2" /></>,
  leads: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>,
  admin_dashboard: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  admin_dealers: <><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" /><path d="M16 9h2a2 2 0 0 1 2 2v10" /><path d="M8 7h4M8 11h4M8 15h4M3 21h18" /></>,
  admin_leads: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>,
  admin_inventory: <><path d="M3 8l9-5 9 5v8l-9 5-9-5V8Z" /><path d="M3 8l9 5 9-5M12 13v8" /></>,
  admin_ai_usage: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  admin_billing: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h4" /></>,
  admin_billing_access: <><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6l8-3Z" /><path d="m9 12 2 2 4-4" /></>,
  admin_users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M19 8v6M16 11h6" /></>,
  marketing: <><path d="M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1Z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19.5 5.5a9 9 0 0 1 0 13" /></>,
}

type DialogProps = {
  role: TutorialRole
  /** Index of the step the user left at, or null to start at the beginning. */
  resumeAt: number | null
  onClose: (reason: LeaveReason, index: number, target?: TutorialStep) => void
}

function WelcomeTutorialDialog({ role, resumeAt, onClose }: DialogProps) {
  const steps = tutorialSteps(role)
  const [index, setIndex] = useState(0)
  const [resuming, setResuming] = useState(resumeAt !== null)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const stepHeading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const step = steps[index]
  const last = index === steps.length - 1

  // Same standard as every Portal dialog: Escape, the X and the backdrop all leave and keep the user's place.
  // Focus starts on the title, stays inside, and returns to the button that opened it.
  const leave = () => onClose('dismiss', resuming ? 0 : index)
  const behavior = useDialogBehavior({ dialogRef: dialog, onRequestClose: leave, initialFocusRef: heading })

  function go(next: number) {
    setIndex(next)
    setResuming(false)
    window.requestAnimationFrame(() => stepHeading.current?.focus())
  }

  function onArrowKeys(event: KeyboardEvent<HTMLDialogElement>) {
    if (!dialog.current?.contains(event.target as Node)) return
    if (resuming) return
    const target = event.target as HTMLElement
    if (target.closest('button') && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) return
    if (event.key === 'ArrowRight' && !last) go(index + 1)
    if (event.key === 'ArrowLeft' && index > 0) go(index - 1)
  }

  const resumeStep = resumeAt !== null ? steps[resumeAt] : null

  return (
    <dialog
      ref={dialog}
      className="welcome-tutorial"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      {...behavior}
      onKeyDown={(event) => { behavior.onKeyDown(event); onArrowKeys(event) }}
    >
      <div className="welcome-tutorial__frame">
        <header className="welcome-tutorial__head">
          <div className="brand-mark welcome-tutorial__mark" aria-hidden="true">HG</div>
          <div className="welcome-tutorial__titles">
            <p className="eyebrow">{tutorialEyebrow(role)}</p>
            <h2 id={titleId} ref={heading} tabIndex={-1}>{welcomeTitle(role)}</h2>
          </div>
          <button type="button" className="welcome-tutorial__close" aria-label="Close tutorial" onClick={leave}>×</button>
        </header>
        <div className="welcome-tutorial__body">
          {resuming && resumeStep ? (
            <section className="welcome-tutorial__resume" aria-labelledby={`${titleId}-resume`}>
              <p id={descriptionId} className="welcome-tutorial__description">You started this tour earlier.</p>
              <h3 id={`${titleId}-resume`} ref={stepHeading} tabIndex={-1}>Pick up where you left off?</h3>
              <p>You were on step {(resumeAt ?? 0) + 1} of {steps.length}: <strong>{resumeStep.title}</strong>.</p>
            </section>
          ) : (
            <>
              <p id={descriptionId} className={`welcome-tutorial__description${index === 0 ? '' : ' is-compact'}`}>{index === 0 ? welcomeDescription(role) : tourIntro(role)}</p>
              <div className="welcome-tutorial__progress">
                <p aria-live="polite">Step {index + 1} of {steps.length}</p>
                <div className="welcome-tutorial__bar" role="progressbar" aria-label="Tutorial progress" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1} aria-valuetext={`Step ${index + 1} of ${steps.length}`}>
                  {steps.map((item, itemIndex) => <span key={item.id} className={itemIndex === index ? 'is-current' : itemIndex < index ? 'is-done' : ''} />)}
                </div>
              </div>
              <section className="welcome-tutorial__step" aria-labelledby={`${titleId}-step`}>
                <span className={`welcome-tutorial__icon is-${step.id}`} aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[step.id]}</svg>
                </span>
                <div className="welcome-tutorial__copy">
                  <h3 id={`${titleId}-step`} ref={stepHeading} tabIndex={-1}>{step.title}</h3>
                  <p>{step.text}</p>
                </div>
                <button type="button" className="button button--primary welcome-tutorial__action" onClick={() => onClose('action', index, step)}>
                  {step.actionLabel}<span aria-hidden="true"> →</span>
                </button>
              </section>
            </>
          )}
        </div>
        <footer className="welcome-tutorial__actions">
          {last && !resuming ? <span className="welcome-tutorial__spacer" /> : <button type="button" className="button button--outline welcome-tutorial__skip" onClick={() => onClose('skip', index)}>Skip Tutorial</button>}
          <div className="welcome-tutorial__nav">
            {resuming ? (
              <>
                <button type="button" className="button button--outline" onClick={() => go(0)}>Start over</button>
                <button type="button" className="button button--primary" onClick={() => go(resumeAt ?? 0)}>Continue</button>
              </>
            ) : (
              <>
                {index > 0 ? <button type="button" className="button button--outline" onClick={() => go(index - 1)}>Back</button> : null}
                {last
                  ? <button type="button" className="button button--outline welcome-tutorial__next" onClick={() => onClose('finish', index)}>Finish</button>
                  : <button type="button" className="button button--outline welcome-tutorial__next" onClick={() => go(index + 1)}>Next</button>}
              </>
            )}
          </div>
        </footer>
      </div>
    </dialog>
  )
}
