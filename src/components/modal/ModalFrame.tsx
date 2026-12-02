import { useId, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useDialogBehavior } from './useDialogBehavior'
import '../../styles/modal.css'

export type ModalFrameProps = {
  open: boolean
  title: ReactNode
  /** One short line under the title. */
  description?: ReactNode
  /** Called by Escape, the X and (when allowed) a backdrop click. */
  onRequestClose: () => void
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** 'alertdialog' for confirmations that need an answer. */
  role?: 'dialog' | 'alertdialog'
  /** Standard popups close when the dimmed backdrop is clicked. Turn off for destructive or security-sensitive dialogs. */
  dismissOnBackdrop?: boolean
  /** Work in progress: the X is disabled. The caller must also ignore onRequestClose while busy. */
  busy?: boolean
  /** Actions that stay visible under the scrolling content. */
  footer?: ReactNode
  closeLabel?: string
  /** Id of an element inside the dialog that describes it (read out with the title). */
  describedById?: string
  className?: string
  initialFocusRef?: RefObject<HTMLElement | null>
  returnFocusRef?: RefObject<HTMLElement | null>
  children: ReactNode
}

/** The shared Portal dialog shell: sticky header with an X, one inner scroll area, optional sticky footer. */
export function ModalFrame(props: ModalFrameProps) {
  if (!props.open) return null
  return createPortal(<FrameDialog {...props} />, document.body)
}

function FrameDialog({
  title,
  description,
  onRequestClose,
  size = 'md',
  role = 'dialog',
  dismissOnBackdrop = true,
  busy = false,
  footer,
  closeLabel = 'Close',
  describedById,
  className = '',
  initialFocusRef,
  returnFocusRef,
  children,
}: ModalFrameProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const handlers = useDialogBehavior({ dialogRef: dialog, onRequestClose, dismissOnBackdrop, initialFocusRef, returnFocusRef })
  return (
    <dialog
      ref={dialog}
      className={`portal-modal portal-modal--${size}${className ? ` ${className}` : ''}`}
      role={role === 'alertdialog' ? 'alertdialog' : undefined}
      aria-labelledby={titleId}
      aria-describedby={describedById ?? (description ? descriptionId : undefined)}
      {...handlers}
    >
      <header className="portal-modal__header">
        <div className="portal-modal__titles">
          <h2 id={titleId}>{title}</h2>
          {description ? <p id={descriptionId}>{description}</p> : null}
        </div>
        <button type="button" className="portal-modal__close" data-modal-close aria-label={closeLabel} disabled={busy} onClick={onRequestClose}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <div className="portal-modal__body">{children}</div>
      {footer ? <footer className="portal-modal__footer">{footer}</footer> : null}
    </dialog>
  )
}
