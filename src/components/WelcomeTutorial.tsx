import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  WELCOME_DESCRIPTION,
  WELCOME_TITLE,
  shouldAutoOpenTutorial,
  tutorialDeviceKey,
  tutorialSteps,
  type DealerTutorialRole,
  type TutorialIcon,
  type TutorialStatus,
} from '../features/welcome-tutorial/tutorial'
import '../styles/welcomeTutorial.css'

export type TutorialPersistence = {
  /** Saved on the user's account (Supabase Auth user_metadata). null = nothing saved. */
  status: TutorialStatus | null
  /** Saves Finish or Skip to the user's account. May fail; the same-device backup still applies. */
  save: (status: 'completed' | 'skipped') => Promise<void>
}

type TutorialContextValue = { open: () => void }

const TutorialContext = createContext<TutorialContextValue | null>(null)

function readDevice(userId: string | undefined): TutorialStatus | null {
  if (!userId) return null
  try {
    const value = window.localStorage.getItem(tutorialDeviceKey(userId))
    return value === 'completed' || value === 'skipped' ? value : null
  } catch {
    return null
  }
}

function writeDevice(userId: string | undefined, status: 'completed' | 'skipped') {
  if (!userId) return
  try {
    window.localStorage.setItem(tutorialDeviceKey(userId), status)
  } catch {
    // Storage can be unavailable (private mode). The account setting still applies.
  }
}

type ProviderProps = {
  role: DealerTutorialRole
  userId?: string
  persistence?: TutorialPersistence
  children: ReactNode
}

/** Dealer-portal tutorial: opens by itself once for a newly invited user, and any time from an ⓘ Tutorial button. */
export function WelcomeTutorialProvider({ role, userId, persistence, children }: ProviderProps) {
  // Decided once, when the portal first shows after sign-in. Later account updates never reopen it.
  const [isOpen, setIsOpen] = useState(() => shouldAutoOpenTutorial(persistence?.status ?? null, readDevice(userId)))
  const [savedThisVisit, setSavedThisVisit] = useState<TutorialStatus | null>(null)
  const saved = savedThisVisit ?? persistence?.status ?? null

  const open = useCallback(() => setIsOpen(true), [])

  const close = useCallback((result: 'completed' | 'skipped') => {
    setIsOpen(false)
    // Only a user still marked "pending" needs saving. Reopening later from ⓘ writes nothing.
    if (saved !== 'pending') return
    setSavedThisVisit(result)
    writeDevice(userId, result)
    void persistence?.save(result).catch(() => undefined)
  }, [saved, userId, persistence])

  const value = useMemo(() => ({ open }), [open])

  return (
    <TutorialContext.Provider value={value}>
      {children}
      {isOpen ? <WelcomeTutorialDialog role={role} onClose={close} /> : null}
    </TutorialContext.Provider>
  )
}

/** ⓘ Tutorial control. Renders nothing outside the dealer portal (for example HGI staff editing a dealer). */
export function TutorialHelpButton({ className = '' }: { className?: string }) {
  const context = useContext(TutorialContext)
  if (!context) return null
  return (
    <button type="button" className={`tutorial-help ${className}`.trim()} aria-haspopup="dialog" aria-label="Open the Dealer Portal tutorial" title="Help and tutorial" onClick={context.open}>
      <span className="tutorial-help__icon" aria-hidden="true">i</span>
      <span className="tutorial-help__label">Tutorial</span>
    </button>
  )
}

const icons: Record<TutorialIcon, ReactNode> = {
  dashboard: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  company: <><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" /><path d="M16 9h2a2 2 0 0 1 2 2v10" /><path d="M8 7h4M8 11h4M8 15h4M3 21h18" /></>,
  branding: <><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.9 1.8-1.9 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3Z" /><circle cx="7.5" cy="11" r="1.2" /><circle cx="10" cy="7" r="1.2" /><circle cx="15" cy="7.5" r="1.2" /></>,
  leads: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>,
  marketing: <><path d="M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1Z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19.5 5.5a9 9 0 0 1 0 13" /></>,
}

function focusable(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
}

function WelcomeTutorialDialog({ role, onClose }: { role: DealerTutorialRole; onClose: (result: 'completed' | 'skipped') => void }) {
  const steps = tutorialSteps(role)
  const [index, setIndex] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const stepHeading = useRef<HTMLHeadingElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const descriptionId = useId()
  const step = steps[index]
  const last = index === steps.length - 1

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!element.open) element.showModal()
    document.body.classList.add('has-dialog')
    heading.current?.focus()
    return () => {
      document.body.classList.remove('has-dialog')
      if (element.open) element.close()
      previousFocus.current?.focus()
    }
  }, [])

  function go(next: number) {
    setIndex(next)
    window.requestAnimationFrame(() => stepHeading.current?.focus())
  }

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'Tab') {
      const items = focusable(event.currentTarget)
      if (!items.length) return
      const first = items[0]
      const lastItem = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || !event.currentTarget.contains(active) || active === heading.current)) {
        event.preventDefault()
        lastItem.focus()
      } else if (!event.shiftKey && active === lastItem) {
        event.preventDefault()
        first.focus()
      }
      return
    }
    const target = event.target as HTMLElement
    if (target.closest('button') && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) return
    if (event.key === 'ArrowRight' && !last) go(index + 1)
    if (event.key === 'ArrowLeft' && index > 0) go(index - 1)
  }

  return (
    <dialog
      ref={dialog}
      className="welcome-tutorial"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onKeyDown={onKeyDown}
      // Escape closes it and counts as Skip. A click on the backdrop does nothing, so it never closes by accident.
      onCancel={(event) => { event.preventDefault(); onClose('skipped') }}
    >
      <div className="welcome-tutorial__frame">
        <header className="welcome-tutorial__head">
          <div className="brand-mark welcome-tutorial__mark" aria-hidden="true">HG</div>
          <div className="welcome-tutorial__titles">
            <p className="eyebrow">Home Guard Dealer Portal</p>
            <h2 id={titleId} ref={heading} tabIndex={-1}>{WELCOME_TITLE}</h2>
          </div>
          <button type="button" className="welcome-tutorial__close" aria-label="Close tutorial" onClick={() => onClose('skipped')}>×</button>
        </header>
        <div className="welcome-tutorial__body">
          <p id={descriptionId} className={`welcome-tutorial__description${index === 0 ? '' : ' is-compact'}`}>{index === 0 ? WELCOME_DESCRIPTION : `${role === 'member' ? 'A quick tour of the pages you can use.' : 'A quick tour of your Dealer Portal.'}`}</p>
          <div className="welcome-tutorial__progress">
            <p aria-live="polite">Step {index + 1} of {steps.length}</p>
            <ol aria-hidden="true">
              {steps.map((item, itemIndex) => <li key={item.id} className={itemIndex === index ? 'is-current' : itemIndex < index ? 'is-done' : ''} />)}
            </ol>
          </div>
          <section className="welcome-tutorial__step" aria-labelledby={`${titleId}-step`}>
            <span className={`welcome-tutorial__icon is-${step.id}`} aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[step.id]}</svg>
            </span>
            <div className="welcome-tutorial__copy">
              <h3 id={`${titleId}-step`} ref={stepHeading} tabIndex={-1}>{step.title}</h3>
              <p className="welcome-tutorial__where">Find it in the menu: <strong>{step.where}</strong></p>
              <p>{step.intro}</p>
              <ul>{step.points.map((point) => <li key={point}>{point}</li>)}</ul>
              {step.note ? <p className="welcome-tutorial__note">{step.note}</p> : null}
            </div>
          </section>
        </div>
        <footer className="welcome-tutorial__actions">
          {last ? <span className="welcome-tutorial__spacer" /> : <button type="button" className="button button--outline welcome-tutorial__skip" onClick={() => onClose('skipped')}>Skip Tutorial</button>}
          <div className="welcome-tutorial__nav">
            {index > 0 ? <button type="button" className="button button--outline" onClick={() => go(index - 1)}>Back</button> : null}
            {last
              ? <button type="button" className="button button--primary" onClick={() => onClose('completed')}>Finish</button>
              : <button type="button" className="button button--primary" onClick={() => go(index + 1)}>Next</button>}
          </div>
        </footer>
      </div>
    </dialog>
  )
}

