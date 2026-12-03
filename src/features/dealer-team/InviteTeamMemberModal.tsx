import { useId, useState, type FormEvent } from 'react'
import { Modal } from '../../components/Modal'
import { DEFAULT_TEAM_ROLE, TEAM_ROLES, TEAM_ROLE_LABELS, TEAM_ROLE_SUMMARIES, type TeamRole } from './dealerTeam'

type Props = {
  open: boolean
  dealerName: string
  isSending: boolean
  error: string
  onClose: () => void
  onSend: (email: string, role: TeamRole) => void
}

const emailPattern = /^\S+@\S+\.\S+$/

/** Invite a teammate to THIS dealership. Only Dealer Admin or Dealer Member; Dealer Member is the default. */
export function InviteTeamMemberModal({ open, dealerName, isSending, error, onClose, onSend }: Props) {
  const [dirty, setDirty] = useState(false)
  if (!open && dirty) setDirty(false)
  return <Modal
    open={open}
    title="Invite team member"
    description={`They will get the Home Guard Industries invitation email and join ${dealerName || 'your dealership'}.`}
    busy={isSending}
    dirty={dirty}
    onClose={onClose}
    className="team-dialog"
    footer={<>
      <button className="button button--outline" type="button" disabled={isSending} onClick={onClose}>Cancel</button>
      <button className="button button--primary" type="submit" form="invite-team-member-form" disabled={isSending}>{isSending ? 'Sending…' : 'Send Invitation'}</button>
    </>}
  >
    {open && <InviteForm isSending={isSending} error={error} onSend={onSend} onDirtyChange={setDirty} />}
  </Modal>
}

function InviteForm({ isSending, error, onSend, onDirtyChange }: Pick<Props, 'isSending' | 'error' | 'onSend'> & { onDirtyChange: (dirty: boolean) => void }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<TeamRole>(DEFAULT_TEAM_ROLE)
  const [fieldError, setFieldError] = useState('')
  const emailId = useId()
  const errorId = useId()
  const roleName = useId()

  function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = email.trim()
    if (!emailPattern.test(trimmed)) { setFieldError('Enter a valid email address.'); return }
    setFieldError('')
    onSend(trimmed.toLowerCase(), role)
  }

  const shownError = fieldError || error
  return <form id="invite-team-member-form" className="team-form" noValidate onSubmit={submit}>
    <div className="team-form__field">
      <label htmlFor={emailId}>Email address <span aria-hidden="true">*</span></label>
      <input id={emailId} type="email" autoComplete="off" inputMode="email" required placeholder="name@yourcompany.com"
        value={email} disabled={isSending} aria-invalid={Boolean(fieldError)} aria-describedby={shownError ? errorId : undefined}
        onChange={(event) => { setEmail(event.target.value); onDirtyChange(event.target.value.trim() !== '') }} />
    </div>
    <fieldset className="team-form__roles" disabled={isSending}>
      <legend>Role</legend>
      {TEAM_ROLES.map((value) => <label key={value} className={`team-role-option${role === value ? ' is-selected' : ''}`}>
        <input type="radio" name={roleName} value={value} checked={role === value} onChange={() => setRole(value)} />
        <span><strong>{TEAM_ROLE_LABELS[value]}</strong><small>{TEAM_ROLE_SUMMARIES[value]}</small></span>
      </label>)}
    </fieldset>
    {shownError && <p id={errorId} className="message message--error" role="alert">{shownError}</p>}
  </form>
}
