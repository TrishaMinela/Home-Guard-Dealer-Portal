import { useId, useState, type FormEvent } from 'react'
import {
  DEFAULT_INVITE_ROLE,
  INTERNAL_ROLES,
  INTERNAL_ROLE_LABELS,
  INTERNAL_ROLE_SUMMARIES,
  type InternalRole,
} from './internalRoles'
import { InternalUserDialog } from './InternalUserDialog'

type Props = {
  open: boolean
  isSending: boolean
  error: string
  onClose: () => void
  onSend: (email: string, role: InternalRole) => void
}

const emailPattern = /^\S+@\S+\.\S+$/

export function InviteInternalUserModal({ open, isSending, error, onClose, onSend }: Props) {
  // The form is mounted only while the dialog is open, so it starts fresh every time.
  const [dirty, setDirty] = useState(false)
  if (!open && dirty) setDirty(false)
  return <InternalUserDialog
    open={open}
    title="Invite internal user"
    description="They will receive the Home Guard Industries invitation email to set up their account."
    busy={isSending}
    dirty={dirty}
    onClose={onClose}
    className="internal-dialog--invite"
    footer={<>
      <button className="button button--outline" type="button" disabled={isSending} onClick={onClose}>Cancel</button>
      <button className="button button--primary" type="submit" form="invite-internal-user-form" disabled={isSending}>{isSending ? 'Sending…' : 'Send Invitation'}</button>
    </>}
  >
    {open && <InviteForm isSending={isSending} error={error} onSend={onSend} onDirtyChange={setDirty} />}
  </InternalUserDialog>
}

function InviteForm({ isSending, error, onSend, onDirtyChange }: Pick<Props, 'isSending' | 'error' | 'onSend'> & { onDirtyChange: (dirty: boolean) => void }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<InternalRole>(DEFAULT_INVITE_ROLE)
  const [fieldError, setFieldError] = useState('')
  const emailId = useId()
  const roleId = useId()
  const errorId = useId()

  function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = email.trim()
    if (!emailPattern.test(trimmed)) { setFieldError('Enter a valid email address.'); return }
    setFieldError('')
    onSend(trimmed.toLowerCase(), role)
  }

  const shownError = fieldError || error

  return <form id="invite-internal-user-form" className="internal-form" noValidate onSubmit={submit}>
    <div className="internal-form__field">
      <label htmlFor={emailId}>Email address <span aria-hidden="true">*</span></label>
      <input id={emailId} type="email" autoComplete="off" inputMode="email" required placeholder="name@homeguardindustries.com"
        value={email} disabled={isSending} aria-invalid={Boolean(fieldError)} aria-describedby={shownError ? errorId : undefined}
        onChange={(event) => { setEmail(event.target.value); onDirtyChange(event.target.value.trim() !== '') }} />
    </div>
    <div className="internal-form__field">
      <label htmlFor={roleId}>Role <span aria-hidden="true">*</span></label>
      <select id={roleId} value={role} disabled={isSending} onChange={(event) => setRole(event.target.value as InternalRole)}>
        {INTERNAL_ROLES.map((value) => <option key={value} value={value}>{INTERNAL_ROLE_LABELS[value]}</option>)}
      </select>
      <p className="internal-form__hint">{INTERNAL_ROLE_SUMMARIES[role]}</p>
    </div>
    {role === 'super_admin' && <p className="internal-form__caution" role="note">Super Admins can invite, change and remove other internal users. Only choose this for people who need full control.</p>}
    {shownError && <p id={errorId} className="message message--error" role="alert">{shownError}</p>}
  </form>
}
