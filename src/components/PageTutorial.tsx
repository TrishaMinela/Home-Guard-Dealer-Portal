import { useCallback, useContext, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { pageTutorialFor, TEAM_TAB_PATHS, type PageTutorialContent, type PageTutorialContext } from '../features/welcome-tutorial/pageTutorials'
import { TutorialContext } from './tutorialContext'
import { useDialogBehavior } from './modal/useDialogBehavior'
import '../styles/welcomeTutorial.css'

/**
 * Reads what the page itself shows, so Team Management (built elsewhere) is described only once its tab exists,
 * without this file depending on that code. A tab is "the Team Management tab" when it is a link, button or tab
 * named Team Management (or marked data-tutorial-tab="team-management"), or links to a known team route.
 */
function readPageContext(): PageTutorialContext {
  const team = Array.from(document.querySelectorAll<HTMLElement>('main a, main button, main [role="tab"], main [data-tutorial-tab]'))
    .filter((element) => element.dataset.tutorialTab === 'team-management' || /^\s*team management\s*$/i.test(element.textContent ?? '')
      || TEAM_TAB_PATHS.some((path) => element.getAttribute('href')?.split(/[?#]/)[0] === path))
  const active = team.some((element) => element.getAttribute('aria-selected') === 'true' || element.getAttribute('aria-current') === 'page' || element.classList.contains('is-active'))
  return { hasTeamTab: team.length > 0, teamTabActive: active }
}

/**
 * The ⓘ Tutorial button that sits beside every page title. It opens a short walkthrough for the page the user is on,
 * built from the per-page, per-role registry. It only opens when pressed: nothing here starts by itself, on navigation
 * or at sign-in, and nothing is saved. Renders nothing outside a Portal layout or where the role has no steps.
 */
export function PageTutorialButton({ className = '' }: { className?: string }) {
  const context = useContext(TutorialContext)
  const location = useLocation()
  const [opened, setOpened] = useState<{ path: string; content: PageTutorialContent } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const role = context?.role

  // The page the walkthrough describes can change under it (navigation, a tab switch). It then no longer shows, instead of describing the wrong page.
  const path = `${location.pathname}${location.search}${location.hash}`
  const content = opened?.path === path ? opened.content : null

  const open = useCallback(() => {
    if (!role) return
    const found = pageTutorialFor(role, location.pathname, location.search, location.hash, readPageContext())
    setOpened(found ? { path, content: found } : null)
  }, [role, path, location.pathname, location.search, location.hash])

  if (!role || !pageTutorialFor(role, location.pathname, location.search, location.hash, { hasTeamTab: true })) return null
  return (
    <>
      <button ref={button} type="button" className={`tutorial-help tutorial-help--page ${className}`.trim()} aria-haspopup="dialog" aria-label="Open the tutorial for this page" title="Tutorial for this page" onClick={open}>
        <span className="tutorial-help__icon" aria-hidden="true">i</span>
        <span className="tutorial-help__label">Tutorial</span>
      </button>
      {content ? createPortal(<PageTutorialDialog content={content} returnFocusRef={button} onClose={() => setOpened(null)} />, document.body) : null}
    </>
  )
}

function PageTutorialDialog({ content, returnFocusRef, onClose }: { content: PageTutorialContent; returnFocusRef: React.RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const { page, intro, steps } = content
  const [index, setIndex] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const step = steps[index]
  const last = index === steps.length - 1
  // The same dialog behavior as every Portal popup: Escape, the X and a click outside all close it; Tab stays inside; focus returns to the button.
  const behavior = useDialogBehavior({ dialogRef: dialog, onRequestClose: onClose, initialFocusRef: heading, returnFocusRef })

  return (
    <dialog ref={dialog} className="welcome-tutorial page-tutorial" aria-labelledby={titleId} aria-describedby={descriptionId} {...behavior}>
      <div className="welcome-tutorial__frame">
        <header className="welcome-tutorial__head">
          <div className="brand-mark welcome-tutorial__mark" aria-hidden="true">HG</div>
          <div className="welcome-tutorial__titles">
            <p className="eyebrow">Tutorial</p>
            <h2 id={titleId} ref={heading} tabIndex={-1}>{page}</h2>
          </div>
          <button type="button" className="welcome-tutorial__close" aria-label="Close tutorial" onClick={onClose}>×</button>
        </header>
        <div className="welcome-tutorial__body">
          <p id={descriptionId} className="welcome-tutorial__description">{intro}</p>
          {steps.length > 1 ? (
            <div className="welcome-tutorial__progress">
              <p aria-live="polite">Step {index + 1} of {steps.length}</p>
              <div className="welcome-tutorial__bar" role="progressbar" aria-label="Tutorial progress" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1} aria-valuetext={`Step ${index + 1} of ${steps.length}`}>
                {steps.map((item, itemIndex) => <span key={item.title} className={itemIndex === index ? 'is-current' : itemIndex < index ? 'is-done' : ''} />)}
              </div>
            </div>
          ) : null}
          <section className="welcome-tutorial__step page-tutorial__step" aria-labelledby={`${titleId}-step`}>
            <div className="welcome-tutorial__copy">
              <h3 id={`${titleId}-step`}>{step.title}</h3>
              <p>{step.text}</p>
            </div>
          </section>
        </div>
        <footer className="welcome-tutorial__actions">
          <span className="welcome-tutorial__spacer" />
          <div className="welcome-tutorial__nav">
            {index > 0 ? <button type="button" className="button button--outline" onClick={() => setIndex(index - 1)}>Back</button> : null}
            {last
              ? <button type="button" className="button button--primary" onClick={onClose}>Done</button>
              : <button type="button" className="button button--outline welcome-tutorial__next" onClick={() => setIndex(index + 1)}>Next</button>}
          </div>
        </footer>
      </div>
    </dialog>
  )
}
