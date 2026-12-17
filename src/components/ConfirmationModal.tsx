import { useId } from 'react'
import { ModalFrame } from './modal/ModalFrame'

type Props = {
  open: boolean
  title: string
  message: string
  target?: string
  details?: readonly string[]
  confirmLabel: string
  confirmingLabel?: string
  cancelLabel?: string
  destructive?: boolean
  /** Security-sensitive or hard to undo: a click on the backdrop must not answer it. Destructive confirmations are always protected. */
  sensitive?: boolean
  isConfirming?: boolean
  error?: string
  onCancel: () => void
  onConfirm: () => void
}

export function ConfirmationModal({
  open,
  title,
  message,
  target,
  details = [],
  confirmLabel,
  confirmingLabel = 'Working…',
  cancelLabel = 'Cancel',
  destructive = false,
  sensitive = false,
  isConfirming = false,
  error = '',
  onCancel,
  onConfirm,
}: Props) {
  const messageId = useId()

  function close() {
    if (isConfirming) return
    onCancel()
  }

  return (
    <ModalFrame
      open={open}
      title={title}
      size="sm"
      role="alertdialog"
      className="confirmation-dialog"
      dismissOnBackdrop={!destructive && !sensitive && !isConfirming}
      busy={isConfirming}
      onRequestClose={close}
      describedById={messageId}
      footer={
        <>
          <button className="button button--outline" type="button" disabled={isConfirming} onClick={close}>{cancelLabel}</button>
          <button className={`button ${destructive ? 'button--danger' : 'button--primary'}`} type="button" disabled={isConfirming} onClick={onConfirm}>{isConfirming ? confirmingLabel : confirmLabel}</button>
        </>
      }
    >
      <div className="confirmation-dialog__copy">
        <p id={messageId}>{message}</p>
        {details.length > 0 ? (
          <ul className="confirmation-dialog__details">
            {details.map((item) => <li key={item}>{item}</li>)}
          </ul>
        ) : null}
        {target && <p className="confirmation-dialog__target">{target}</p>}
        {error && <p className="message message--error confirmation-dialog__error" role="alert">{error}</p>}
      </div>
    </ModalFrame>
  )
}
