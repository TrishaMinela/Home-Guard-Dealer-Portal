import { useEffect, useId, useRef, type ReactNode } from 'react'

type Props = {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  /** While true the dialog cannot be dismissed (a request is in flight). */
  busy?: boolean
  /** Clicking the dimmed area closes the dialog only when this is true. */
  closeOnBackdrop?: boolean
  footer?: ReactNode
  children: ReactNode
  className?: string
}

/**
 * A centered, scroll-contained dialog: header with an always-visible close button,
 * a body that scrolls inside the dialog, a footer that stays in view, Escape to close,
 * background scroll lock, and focus returned to whatever opened it.
 */
export function InternalUserDialog({ open, title, description, onClose, busy = false, closeOnBackdrop = true, footer, children, className = '' }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      element.showModal()
      document.body.classList.add('has-dialog')
      element.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    } else if (!open && element.open) {
      element.close()
    }
  }, [open])

  useEffect(() => () => document.body.classList.remove('has-dialog'), [])

  function requestClose() {
    if (!busy) onClose()
  }

  return <dialog
    ref={dialog}
    className={`internal-dialog ${className}`.trim()}
    aria-labelledby={titleId}
    aria-describedby={description ? descriptionId : undefined}
    onCancel={(event) => { event.preventDefault(); requestClose() }}
    onClose={() => {
      document.body.classList.remove('has-dialog')
      previousFocus.current?.focus()
    }}
    onClick={(event) => {
      if (!closeOnBackdrop || event.target !== event.currentTarget) return
      const rect = event.currentTarget.getBoundingClientRect()
      const outside = event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
      if (outside) requestClose()
    }}
  >
    {open && <>
      <header className="internal-dialog__header">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p id={descriptionId}>{description}</p>}
        </div>
        <button className="internal-dialog__close" type="button" aria-label="Close" disabled={busy} onClick={requestClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 18 18M18 6 6 18" /></svg>
        </button>
      </header>
      <div className="internal-dialog__body">{children}</div>
      {footer && <footer className="internal-dialog__footer">{footer}</footer>}
    </>}
  </dialog>
}
