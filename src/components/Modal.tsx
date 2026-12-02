import { useState } from 'react'
import { ConfirmationModal } from './ConfirmationModal'
import { ModalFrame, type ModalFrameProps } from './modal/ModalFrame'

export type ModalProps = Omit<ModalFrameProps, 'onRequestClose'> & {
  /** Closes the dialog. Escape, the X and a backdrop click all end up here (after the unsaved-changes question, if any). */
  onClose: () => void
  /** Unsaved edits: closing asks before discarding them. */
  dirty?: boolean
  discardTitle?: string
  discardMessage?: string
}

/** The standard Portal popup: ModalFrame plus "ignore while busy" and the unsaved-changes confirmation. */
export function Modal({
  onClose,
  dirty = false,
  busy = false,
  discardTitle = 'Discard your changes?',
  discardMessage = 'You have unsaved changes. If you close now, they will be lost.',
  ...frame
}: ModalProps) {
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)

  // If the parent closes the dialog some other way, forget a pending question so it is not asked again on the next open.
  if (!frame.open && confirmingDiscard) setConfirmingDiscard(false)

  function requestClose() {
    if (busy || confirmingDiscard) return
    if (dirty) setConfirmingDiscard(true)
    else onClose()
  }

  return (
    <>
      <ModalFrame {...frame} busy={busy} onRequestClose={requestClose} />
      <ConfirmationModal
        open={frame.open && confirmingDiscard}
        title={discardTitle}
        message={discardMessage}
        confirmLabel="Discard Changes"
        cancelLabel="Keep Editing"
        destructive
        onCancel={() => setConfirmingDiscard(false)}
        onConfirm={() => { setConfirmingDiscard(false); onClose() }}
      />
    </>
  )
}
