import type { ReactNode } from 'react'
import { Modal } from '../../components/Modal'

type Props = {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  /** While true the dialog cannot be dismissed (a request is in flight). */
  busy?: boolean
  /** Clicking the dimmed area closes the dialog only when this is true. */
  closeOnBackdrop?: boolean
  /** Unsaved input: closing asks before discarding it. */
  dirty?: boolean
  footer?: ReactNode
  children: ReactNode
  className?: string
}

/**
 * The Internal User Management dialogs on the shared Portal popup standard (components/Modal):
 * fits the window, scrolls inside itself, fixed X, Escape and backdrop close, Tab stays inside,
 * the page behind is locked, focus returns to whatever opened it.
 */
export function InternalUserDialog({ open, title, description, onClose, busy = false, closeOnBackdrop = true, dirty = false, footer, children, className = '' }: Props) {
  return <Modal
    open={open}
    title={title}
    description={description}
    onClose={onClose}
    busy={busy}
    dirty={dirty}
    dismissOnBackdrop={closeOnBackdrop}
    footer={footer}
    className={`internal-dialog ${className}`.trim()}
  >
    {children}
  </Modal>
}
