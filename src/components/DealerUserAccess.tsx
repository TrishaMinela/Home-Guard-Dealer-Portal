import { useEffect, useState, type FormEvent } from 'react'
import { ConfirmationModal } from './ConfirmationModal'
import { DealerPasswordModal } from './DealerPasswordModal'
import { supabase } from '../lib/supabase'
import { DealerSectionHeader } from './DealerSectionHeader'
import { DealerOutlineIcon } from './DealerOutlineIcon'
import { dealerInviteRole, dealerRoleLabel, type DealerInviteRole } from '../utils/dealerRole'
import { explainPreviewConfiguration, previewConfigurationNotice } from '../utils/previewConfiguration'

type DealerUser = {
  name: string
  email: string
  status: 'active' | 'pending'
  role: string
  accessGrantedAt: string
  invitedAt: string | null
  lastSignInAt: string | null
}

async function requestDealerAccess(dealerId: string, body?: object) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your session has expired. Please sign in again.')
  const response = await fetch(body ? '/api/dealer-user-access' : `/api/dealer-user-access?dealerId=${encodeURIComponent(dealerId)}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify({ dealerId, ...body }) : undefined,
  })
  const result = await response.json() as { users?: DealerUser[]; notice?: string; warning?: string; error?: string }
  if (!response.ok) throw new Error(result.error ?? 'Dealer access request failed.')
  return { users: result.users ?? [], notice: result.notice, warning: result.warning }
}

export function DealerUserAccess({ dealerId, sectionId, canSetPassword = false, previewUsers }: { dealerId: string; sectionId?: string; canSetPassword?: boolean; previewUsers?: DealerUser[] }) {
  const fixture = import.meta.env.DEV ? previewUsers : undefined
  const [users, setUsers] = useState<DealerUser[]>(fixture ?? [])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<DealerInviteRole>('dealer_member')
  const [loading, setLoading] = useState(!fixture)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [pendingRemoval, setPendingRemoval] = useState<DealerUser | null>(null)
  const [pendingPasswordConfirmation, setPendingPasswordConfirmation] = useState<DealerUser | null>(null)
  const [passwordTarget, setPasswordTarget] = useState<DealerUser | null>(null)
  const [passwordError, setPasswordError] = useState('')

  useEffect(() => {
    if (fixture) return
    let current = true
    void requestDealerAccess(dealerId).then((result) => {
      if (current) setUsers(result.users)
    }).catch((caught: unknown) => {
      if (current) setError(caught instanceof Error ? caught.message : 'Unable to load dealer users.')
    }).finally(() => {
      if (current) setLoading(false)
    })
    return () => { current = false }
  }, [dealerId, fixture])

  async function grant(event: FormEvent) {
    event.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter a valid email address.'); return }
    if (fixture) {
      const invited = email.trim().toLowerCase()
      setUsers((current) => [...current, { name: '', email: invited, status: 'pending', role, accessGrantedAt: new Date().toISOString(), invitedAt: new Date().toISOString(), lastSignInAt: null }])
      setSuccess('Preview only. This user was not invited.')
      setEmail('')
      return
    }
    setSaving(true); setError(''); setSuccess('')
    try {
      const result = await requestDealerAccess(dealerId, { action: 'grant', email: email.trim().toLowerCase(), role })
      setUsers(result.users); setSuccess(result.notice ?? 'Dealer access was granted.')
      if (result.warning) setError(result.warning)
      setEmail('')
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to grant dealer access.') }
    finally { setSaving(false) }
  }

  async function update(user: DealerUser, action: 'revoke' | 'resend') {
    setSaving(true); setError(''); setSuccess('')
    try {
      const result = await requestDealerAccess(dealerId, { action, email: user.email })
      setUsers(result.users); setSuccess(result.notice ?? 'Dealer access was updated.')
      if (result.warning) setError(result.warning)
      if (action === 'revoke') setPendingRemoval(null)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to update dealer access.') }
    finally { setSaving(false) }
  }

  async function setPassword(password: string) {
    if (!passwordTarget) return
    setSaving(true); setPasswordError(''); setError(''); setSuccess('')
    try {
      const result = await requestDealerAccess(dealerId, { action: 'set-password', email: passwordTarget.email, password })
      setUsers(result.users); setSuccess(result.notice ?? 'Password updated successfully.'); setPasswordTarget(null)
    } catch (caught) { setPasswordError(caught instanceof Error ? caught.message : 'Unable to update this password.') }
    finally { setSaving(false) }
  }

  return <>
    <section className="content-card dd-section billing-access-card dealer-user-access dealer-setup-anchor" id={sectionId} tabIndex={-1}>
      <DealerSectionHeader icon="users" eyebrow="Dealer security" title="Dealer Users / Access" description="Manage dealer users, their roles, and access to the Dealer Portal. Access managers can add existing accounts or send the secure Portal invitation to new users." actionLabel="Manage Users" actionHref="#add-dealer-user" actionIcon="manage" />
      {error && <p className={explainPreviewConfiguration(error) === previewConfigurationNotice ? 'message' : 'message message--error'} role={explainPreviewConfiguration(error) === previewConfigurationNotice ? 'status' : 'alert'}>{explainPreviewConfiguration(error)}</p>}
      {success && <p className="message message--success" role="status">{success}</p>}
      <div className="dd-split">
        <div className="dd-panel billing-access-card__form" id="add-dealer-user">
          <h3>Add Dealer User</h3>
          <p>Invite an existing account or a new Portal user.</p>
          <form onSubmit={(event) => void grant(event)}>
            <label><span>Email Address</span><input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="user@example.com" disabled={saving} /></label>
            <label>
              <span>Role</span>
              <select id="dealer-invite-role" value={role} disabled={saving} onChange={(event) => {
                const next = dealerInviteRole(event.target.value)
                if (next) setRole(next)
              }}>
                <option value="dealer_member">Dealer Member</option>
                <option value="dealer_admin">Dealer Admin</option>
              </select>
            </label>
            <button className="button button--primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Add User'}</button>
          </form>
        </div>
        <div className="dd-panel">
          <h3>Access summary</h3>
          <p>Membership is scoped only to this dealer.</p>
          <dl className="dd-stats">
            <div className="dd-stat"><dt>Users</dt><dd>{users.length}</dd></div>
            <div className="dd-stat"><dt>Active</dt><dd>{users.filter((user) => user.status === 'active').length}</dd></div>
            <div className="dd-stat"><dt>Pending</dt><dd>{users.filter((user) => user.status === 'pending').length}</dd></div>
          </dl>
        </div>
      </div>
      <div className="billing-access-card__list">
        <div className="billing-access-card__list-heading"><div><h3>Current Users ({users.length})</h3><p>Membership is scoped only to this dealer.</p></div></div>
        {loading ? <div className="billing-access-empty"><strong>Loading dealer users…</strong></div> : users.length === 0 ? <div className="billing-access-empty"><strong>No dealer users assigned</strong><p>Add an existing account or invite a new dealer user.</p></div> : (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>User</th><th>Account</th><th>Role</th><th>Access granted</th><th>Last Active</th><th>Invitation</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.email}>
                    <td>
                      <span className="dd-user">
                        <span className="dd-user__icon" aria-hidden="true"><DealerOutlineIcon name="users" /></span>
                        <span>{user.name ? <span>{user.name}</span> : null}<strong>{user.email}</strong></span>
                      </span>
                    </td>
                    <td><span className={`billing-status billing-status--${user.status === 'active' ? 'paid' : 'draft'}`}>{user.status}</span></td>
                    <td><span className={`dd-role${user.role === 'dealer_admin' ? ' dd-role--admin' : ''}`}>{dealerRoleLabel(user.role)}</span></td>
                    <td>{new Date(user.accessGrantedAt).toLocaleString()}</td>
                    <td>{user.lastSignInAt ? new Date(user.lastSignInAt).toLocaleString() : 'Never'}</td>
                    <td>{user.status === 'pending' ? user.invitedAt ? `Sent ${new Date(user.invitedAt).toLocaleDateString()}` : 'Pending setup' : 'Complete'}</td>
                    <td>
                      <details className="dd-row-menu">
                        <summary aria-label={`Actions for ${user.email}`}>···</summary>
                        <div className="table-actions">
                          {user.status === 'pending' && <button className="button button--outline button--compact" type="button" disabled={saving} onClick={() => void update(user, 'resend')}>Resend Invite</button>}
                          {canSetPassword && <button className="button button--outline button--compact" type="button" disabled={saving} onClick={() => setPendingPasswordConfirmation(user)}>Set Password</button>}
                          <button className="button button--danger-outline button--compact" type="button" disabled={saving} onClick={() => setPendingRemoval(user)}>Remove Dealer Access</button>
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="dd-note">Choose Dealer Member or Dealer Admin before sending the invitation. Dealer Member is the default. An existing membership keeps its current role. This does not change billing or CRM roles.</p>
    </section>
    <ConfirmationModal open={Boolean(pendingRemoval)} title="Remove dealer access?" message="This user will lose access to this dealer. Their sign-in and any other legitimate roles will remain unchanged." target={pendingRemoval?.email} confirmLabel="Remove Access" confirmingLabel="Removing…" destructive isConfirming={saving} onCancel={() => { if (!saving) setPendingRemoval(null) }} onConfirm={() => { if (pendingRemoval) void update(pendingRemoval, 'revoke') }} />
    <ConfirmationModal open={Boolean(pendingPasswordConfirmation)} title="Change dealer user password?" message="This replaces the user’s current Portal password. Their dealer access and other account permissions will remain unchanged." target={pendingPasswordConfirmation?.email} confirmLabel="Continue" sensitive onCancel={() => setPendingPasswordConfirmation(null)} onConfirm={() => { setPasswordTarget(pendingPasswordConfirmation); setPendingPasswordConfirmation(null); setPasswordError('') }} />
    {passwordTarget && <DealerPasswordModal open email={passwordTarget.email} isSaving={saving} error={passwordError} onCancel={() => { setPasswordTarget(null); setPasswordError('') }} onSubmit={(password) => void setPassword(password)} />}
  </>
}
