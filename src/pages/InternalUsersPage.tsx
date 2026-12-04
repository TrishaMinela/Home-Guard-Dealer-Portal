import { useCallback, useEffect, useRef, useState } from 'react'
import { ConfirmationModal } from '../components/ConfirmationModal'
import { InviteLinkRequestPanel } from '../features/invite-requests/InviteLinkRequestPanel'
import { InternalUserDetailDialog } from '../features/internal-users/InternalUserDetailDialog'
import { InviteInternalUserModal } from '../features/internal-users/InviteInternalUserModal'
import { INTERNAL_ROLE_LABELS, type InternalRole, type InternalUserSummary } from '../features/internal-users/internalRoles'
import { STATUS_LABELS, confirmationCopy, formatDate, formatDateTime, type PendingChange } from '../features/internal-users/internalUserCopy'
import {
  InternalUsersError,
  requestInternalUsers,
  type InternalUser,
  type InternalUserAction,
  type InternalUsersResult,
} from '../features/internal-users/internalUsersApi'
import '../styles/internalUsers.css'
import { PageTitleRow } from '../components/ui'

const emptySummary: InternalUserSummary = { total: 0, active: 0, pending: 0, disabled: 0 }

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof InternalUsersError) return error.message
  return error instanceof Error && error.message ? error.message : fallback
}

type Props = {
  /** Development screenshots and tests only: skips the network and shows these people. */
  load?: () => Promise<InternalUsersResult>
  send?: (action: InternalUserAction) => Promise<InternalUsersResult>
}

export function InternalUsersPage({ load = () => requestInternalUsers(), send = requestInternalUsers }: Props) {
  const [users, setUsers] = useState<InternalUser[]>([])
  const [summary, setSummary] = useState<InternalUserSummary>(emptySummary)
  const [canChange, setCanChange] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [success, setSuccess] = useState('')
  const [warning, setWarning] = useState('')
  const [actionError, setActionError] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const [detailEmail, setDetailEmail] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingChange | null>(null)
  const [confirmError, setConfirmError] = useState('')
  const loadRef = useRef(load)

  const apply = useCallback((result: InternalUsersResult) => {
    setUsers(result.users)
    setSummary(result.summary)
    setCanChange(result.canChange)
  }, [])

  const refresh = useCallback(async () => {
    setIsLoading(true)
    setLoadError('')
    try { apply(await loadRef.current()) }
    catch (caught) { setLoadError(errorMessage(caught, 'Unable to load internal users.')) }
    finally { setIsLoading(false) }
  }, [apply])

  useEffect(() => {
    let current = true
    loadRef.current().then((result) => { if (current) apply(result) })
      .catch((caught: unknown) => { if (current) setLoadError(errorMessage(caught, 'Unable to load internal users.')) })
      .finally(() => { if (current) setIsLoading(false) })
    return () => { current = false }
  }, [apply])

  const detailUser = detailEmail ? users.find((user) => user.email === detailEmail) ?? null : null

  function announce(result: InternalUsersResult, fallback: string) {
    apply(result)
    setSuccess(result.notice ?? fallback)
    setWarning(result.warning ?? '')
  }

  async function invite(email: string, role: InternalRole) {
    setIsBusy(true); setInviteError(''); setSuccess(''); setWarning(''); setActionError('')
    try {
      const result = await send({ action: 'invite', email, role })
      announce(result, `Invitation sent to ${email}.`)
      setInviteOpen(false)
    } catch (caught) {
      setInviteError(errorMessage(caught, 'The invitation could not be sent.'))
    } finally { setIsBusy(false) }
  }

  async function resend(user: InternalUser) {
    setIsBusy(true); setSuccess(''); setWarning(''); setActionError('')
    try {
      announce(await send({ action: 'resend', email: user.email }), `A new invitation was sent to ${user.email}.`)
      setDetailEmail(null)
    } catch (caught) {
      setActionError(errorMessage(caught, 'The invitation could not be resent.'))
      setDetailEmail(null)
    } finally { setIsBusy(false) }
  }

  async function confirmPending() {
    if (!pending) return
    setIsBusy(true); setConfirmError(''); setSuccess(''); setWarning(''); setActionError('')
    try {
      const action: InternalUserAction = pending.kind === 'change_role'
        ? { action: 'change_role', email: pending.user.email, role: pending.role }
        : { action: pending.kind, email: pending.user.email }
      announce(await send(action), 'Access was updated.')
      setPending(null)
    } catch (caught) {
      setConfirmError(errorMessage(caught, 'The change could not be saved.'))
    } finally { setIsBusy(false) }
  }

  function startConfirmation(change: PendingChange) {
    setConfirmError('')
    setDetailEmail(null)
    setPending(change)
  }

  function cancelConfirmation() {
    if (isBusy) return
    if (pending) setDetailEmail(pending.user.email)
    setPending(null)
    setConfirmError('')
  }

  function openInvite() {
    setInviteError(''); setSuccess(''); setWarning(''); setActionError('')
    setInviteOpen(true)
  }

  const copy = pending ? confirmationCopy(pending) : null
  const cards: Array<[string, number]> = [
    ['Total internal users', summary.total],
    ['Active users', summary.active],
    ['Pending invitations', summary.pending],
    ['Disabled users', summary.disabled],
  ]

  return <section className="page-content internal-users-page">
    <header className="page-header page-header--with-action">
      <div>
        <PageTitleRow><h1>Internal User Management</h1></PageTitleRow>
        <p>Invite and manage Home Guard Industries team members and their access to the Dealer Portal.</p>
      </div>
      <button className="button button--primary" type="button" disabled={isLoading || Boolean(loadError) || !canChange} onClick={openInvite}>Invite User</button>
    </header>

    <InviteLinkRequestPanel onResolved={() => void refresh()} />
    {success && <p className="internal-banner internal-banner--success" role="status">{success}</p>}
    {warning && <p className="internal-banner internal-banner--warning" role="alert">{warning}</p>}
    {actionError && <p className="internal-banner internal-banner--error" role="alert">{actionError}</p>}
    {!isLoading && !loadError && !canChange && <p className="internal-banner internal-banner--info" role="status">You can see everyone here, but inviting and changing access is switched off until the database update is approved.</p>}

    <div className="internal-summary" aria-label="Summary">
      {cards.map(([label, value]) => <div className="metric-card internal-summary__card" key={label}>
        <p>{label}</p>
        <strong>{isLoading ? '–' : value}</strong>
      </div>)}
    </div>

    <article className="content-card internal-table-card">
      <header className="internal-table-card__header">
        <h2>Internal users</h2>
        {!isLoading && !loadError && <span>{users.length} {users.length === 1 ? 'person' : 'people'}</span>}
      </header>
      {isLoading ? <p className="internal-empty">Loading internal users…</p>
        : loadError ? <div className="internal-empty" role="alert"><p>{loadError}</p><button className="button button--outline" type="button" onClick={() => void refresh()}>Try Again</button></div>
        : users.length === 0 ? <p className="internal-empty">No internal users yet. Use Invite User to add the first one.</p>
        : <table className="internal-table">
          <thead><tr><th scope="col">User</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Invited / added</th><th scope="col">Last active</th><th scope="col"><span className="internal-table__sr">Actions</span></th></tr></thead>
          <tbody>
            {users.map((user) => <tr key={user.email}>
              <td data-label="User">
                <div className="internal-user">
                  <strong>{user.name || user.email}{user.isSelf && <span className="internal-you">You</span>}</strong>
                  {user.name && <span>{user.email}</span>}
                </div>
              </td>
              <td data-label="Role"><span className={`internal-role internal-role--${user.role}`}>{INTERNAL_ROLE_LABELS[user.role]}</span></td>
              <td data-label="Status"><span className={`internal-pill internal-pill--${user.status}`}>{STATUS_LABELS[user.status]}</span></td>
              <td data-label={user.status === 'pending' ? 'Invited' : 'Added'}>{formatDate(user.invitedAt ?? user.createdAt)}</td>
              <td data-label="Last active">{formatDateTime(user.lastActiveAt)}</td>
              <td data-label="" className="internal-table__cell-actions"><div className="internal-table__actions">
                {user.status === 'pending' && !user.isSelf && <button className="button button--outline button--compact" type="button" disabled={isBusy || !canChange} onClick={() => void resend(user)}>Resend</button>}
                <button className="button button--outline button--compact" type="button" aria-label={`Manage ${user.name || user.email}`} onClick={() => { setSuccess(''); setActionError(''); setDetailEmail(user.email) }}>Manage</button>
              </div></td>
            </tr>)}
          </tbody>
        </table>}
    </article>

    <InviteInternalUserModal open={inviteOpen} isSending={isBusy} error={inviteError} onClose={() => { if (!isBusy) setInviteOpen(false) }} onSend={(email, role) => void invite(email, role)} />
    <InternalUserDetailDialog
      user={detailUser}
      canChange={canChange}
      isBusy={isBusy}
      onClose={() => setDetailEmail(null)}
      onChangeRole={(user, role) => startConfirmation({ kind: 'change_role', user, role })}
      onDisable={(user) => startConfirmation({ kind: 'disable', user })}
      onReactivate={(user) => startConfirmation({ kind: 'reactivate', user })}
      onRevoke={(user) => startConfirmation({ kind: 'revoke', user })}
      onCancelInvite={(user) => startConfirmation({ kind: 'cancel_invite', user })}
      onResend={(user) => void resend(user)}
    />
    <ConfirmationModal
      open={Boolean(pending)}
      title={copy?.title ?? ''}
      message={copy?.message ?? ''}
      target={pending?.user.email}
      confirmLabel={copy?.confirmLabel ?? 'Confirm'}
      confirmingLabel={copy?.confirmingLabel}
      destructive={copy?.destructive}
      sensitive
      isConfirming={isBusy}
      error={confirmError}
      onCancel={cancelConfirmation}
      onConfirm={() => void confirmPending()}
    />
  </section>
}
