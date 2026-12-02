import { useId, useRef, type RefObject } from 'react'
import { ModalFrame } from './modal/ModalFrame'

type Props = {
  open: boolean
  companyName: string
  isUpdating: boolean
  onCancel: () => void
  onConfirm: () => void
  returnFocusRef: RefObject<HTMLButtonElement | null>
}

export function DisableDealerDialog({ open, companyName, isUpdating, onCancel, onConfirm, returnFocusRef }: Props) {
  const descriptionId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  return (
    <ModalFrame
      open={open}
      title={`Disable ${companyName}?`}
      size="sm"
      className="disable-dealer-modal__dialog"
      // Destructive: only Cancel, the X or Escape answer it. A stray click on the backdrop never does.
      dismissOnBackdrop={false}
      busy={isUpdating}
      describedById={descriptionId}
      initialFocusRef={cancelRef}
      returnFocusRef={returnFocusRef}
      onRequestClose={() => { if (!isUpdating) onCancel() }}
      footer={<>
        <button ref={cancelRef} className="button button--outline" type="button" disabled={isUpdating} onClick={onCancel}>Cancel</button>
        <button className="button button--danger" type="button" disabled={isUpdating} onClick={onConfirm}>{isUpdating ? 'Disabling...' : 'Disable'}</button>
      </>}
    >
      <p id={descriptionId} className="disable-dealer-modal__text">This dealer will remain in Home Guard records, but will be marked inactive.</p>
    </ModalFrame>
  )
}
