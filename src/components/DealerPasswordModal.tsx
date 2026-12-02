import { useId, useRef, useState, type FormEvent } from 'react'
import { Modal } from './Modal'

type Props = {
  open: boolean
  email: string
  isSaving: boolean
  error: string
  onCancel: () => void
  onSubmit: (password: string) => void
}

export function DealerPasswordModal({ open, email, isSaving, error, onCancel, onSubmit }: Props) {
  const passwordInput = useRef<HTMLInputElement>(null)
  const formId = useId()
  const descriptionId = useId()
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [validation, setValidation] = useState('')

  function close() {
    if (isSaving) return
    setPassword(''); setConfirmation(''); setValidation('')
    onCancel()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (password.length < 6) { setValidation('Password must be at least 6 characters.'); return }
    if (password !== confirmation) { setValidation('Passwords do not match.'); return }
    setValidation('')
    onSubmit(password)
  }

  // Security-sensitive: a click on the backdrop never closes it, so a half-typed password is not lost by accident.
  return <Modal
    open={open}
    title="Set password for dealer user"
    size="sm"
    className="dealer-password-dialog"
    dismissOnBackdrop={false}
    busy={isSaving}
    describedById={descriptionId}
    initialFocusRef={passwordInput}
    dirty={password !== '' || confirmation !== ''}
    discardTitle="Discard this password?"
    discardMessage="The new password has not been set. If you close now, what you typed is discarded."
    onClose={close}
    footer={<>
      <button className="button button--outline" type="button" disabled={isSaving} onClick={close}>Cancel</button>
      <button className="button button--primary" type="submit" form={formId} disabled={isSaving}>{isSaving ? 'Setting Password…' : 'Set Password'}</button>
    </>}
  >
    <form id={formId} onSubmit={submit}>
      <div className="confirmation-dialog__copy">
        <p id={descriptionId}>Set a new Portal password. The current password cannot be viewed, and dealer access will not change.</p>
        <p className="confirmation-dialog__target">{email}</p>
        <label className="dealer-password-field"><span>New password</span><input ref={passwordInput} type="password" autoComplete="new-password" value={password} disabled={isSaving} onChange={(event) => setPassword(event.target.value)} /></label>
        <label className="dealer-password-field"><span>Confirm password</span><input type="password" autoComplete="new-password" value={confirmation} disabled={isSaving} onChange={(event) => setConfirmation(event.target.value)} /></label>
        {(validation || error) && <p className="message message--error confirmation-dialog__error" role="alert">{validation || error}</p>}
      </div>
    </form>
  </Modal>
}
