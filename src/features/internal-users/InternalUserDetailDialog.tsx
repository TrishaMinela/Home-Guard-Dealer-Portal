import { useState } from 'react'
import { INTERNAL_ROLES, INTERNAL_ROLE_LABELS, INTERNAL_ROLE_SUMMARIES, type InternalRole } from './internalRoles'
import { InternalUserDialog } from './InternalUserDialog'
import { STATUS_LABELS, formatDate, formatDateTime } from './internalUserCopy'
import type { InternalUser } from './internalUsersApi'

type Props = {
  user: InternalUser | null
  canChange: boolean
  isBusy: boolean
  onClose: () => void
  onChangeRole: (user: InternalUser, role: InternalRole) => void
  onDisable: (user: InternalUser) => void
  onReactivate: (user: InternalUser) => void
  onRevoke: (user: InternalUser) => void
  onCancelInvite: (user: InternalUser) => void
  onResend: (user: InternalUser) => void
}

export function InternalUserDetailDialog({ user, ...rest }: Props) {
  return <InternalUserDialog
    open={Boolean(user)}
    title={user?.name || user?.email || 'User'}
    description={user?.name ? user.email : undefined}
    onClose={rest.onClose}
    busy={rest.isBusy}
    className="internal-dialog--detail"
    footer={<button className="button button--outline" type="button" disabled={rest.isBusy} onClick={rest.onClose}>Close</button>}
  >
    {user && <Details key={user.email} user={user} {...rest} />}
  </InternalUserDialog>
}

function Details({ user, canChange, isBusy, onChangeRole, onDisable, onReactivate, onRevoke, onCancelInvite, onResend }: Omit<Props, 'user' | 'onClose'> & { user: InternalUser }) {
  const [role, setRole] = useState<InternalRole>(user.role)
  const locked = !canChange || isBusy || user.isSelf
  return <>
    <dl className="internal-detail">
      <div><dt>Email</dt><dd>{user.email}</dd></div>
      <div><dt>Role</dt><dd>{INTERNAL_ROLE_LABELS[user.role]}</dd></div>
      <div><dt>Status</dt><dd><span className={`internal-pill internal-pill--${user.status}`}>{STATUS_LABELS[user.status]}</span></dd></div>
      <div><dt>{user.status === 'pending' ? 'Invited' : 'Added'}</dt><dd>{formatDate(user.invitedAt ?? user.createdAt)}</dd></div>
      <div><dt>Last active</dt><dd>{formatDateTime(user.lastActiveAt)}</dd></div>
    </dl>
    <p className="internal-detail__role-note">{INTERNAL_ROLE_SUMMARIES[user.role]}</p>

    <section className="internal-actions" aria-label="Manage access">
      <h3>Manage access</h3>
      {user.isSelf && <p className="internal-actions__note">This is your own account. You cannot change your own access. Ask another Super Admin.</p>}
      {!canChange && !user.isSelf && <p className="internal-actions__note">Changes are switched off until the database update is approved.</p>}
      <div className="internal-actions__role">
        <label htmlFor="internal-role-select">Role</label>
        <div>
          <select id="internal-role-select" value={role} disabled={locked} onChange={(event) => setRole(event.target.value as InternalRole)}>
            {INTERNAL_ROLES.map((value) => <option key={value} value={value}>{INTERNAL_ROLE_LABELS[value]}</option>)}
          </select>
          <button className="button button--outline" type="button" disabled={locked || role === user.role} onClick={() => onChangeRole(user, role)}>Change Role</button>
        </div>
      </div>
      <div className="internal-actions__buttons">
        {user.status === 'pending' && <button className="button button--outline" type="button" disabled={locked} onClick={() => onResend(user)}>Resend Invitation</button>}
        {user.status === 'pending' && <button className="button button--danger-outline" type="button" disabled={locked} onClick={() => onCancelInvite(user)}>Cancel Invitation</button>}
        {user.status === 'active' && <button className="button button--outline" type="button" disabled={locked} onClick={() => onDisable(user)}>Disable Access</button>}
        {user.status === 'disabled' && <button className="button button--outline" type="button" disabled={locked} onClick={() => onReactivate(user)}>Reactivate</button>}
        {user.status !== 'pending' && <button className="button button--danger-outline" type="button" disabled={locked} onClick={() => onRevoke(user)}>Remove Access</button>}
      </div>
    </section>
  </>
}
