import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { ConfirmationModal } from '../components/ConfirmationModal'
import { InviteLinkRequestPanel } from '../features/invite-requests/InviteLinkRequestPanel'
import { PageHeader, Panel, StatusBadge } from '../components/ui'
import { InviteTeamMemberModal } from '../features/dealer-team/InviteTeamMemberModal'
import { TEAM_ROLE_LABELS, TEAM_STATUS_LABELS, type TeamMember, type TeamRole } from '../features/dealer-team/dealerTeam'
import { DealerTeamError, requestDealerTeam, type DealerTeamResult } from '../features/dealer-team/dealerTeamApi'
import type { TeamAction } from '../features/dealer-team/dealerTeam'
import { formatTeamDate, formatTeamDateTime, teamConfirmationCopy, type PendingTeamChange } from '../features/dealer-team/teamCopy'
import '../styles/companyProfile.css'
import '../styles/dealerTeam.css'

type Props = {
  dealerName: string
  /** Tests and screenshots only: skip the network. */
  load?: () => Promise<DealerTeamResult>
  send?: (action: TeamAction) => Promise<DealerTeamResult>
  /** After you change your own access the Portal reloads so the new role takes effect. */
  onOwnAccessChanged?: () => void
}

const STATUS_TONE = { active: 'success', pending: 'warning', disabled: 'neutral' } as const
const LAST_ADMIN_HINT = 'Your dealership needs at least one active Dealer Admin.'

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof DealerTeamError) return error.message
  return error instanceof Error && error.message ? error.message : fallback
}

export function CompanyProfileTabs({ showTeam }: { showTeam: boolean }) {
  const navRef = useRef<HTMLElement>(null)
  // Phones: the tab strip scrolls sideways, so bring the current tab into view.
  useEffect(() => {
    const active = navRef.current?.querySelector<HTMLElement>('a.active')
    if (active && navRef.current) navRef.current.scrollLeft = Math.max(0, active.offsetLeft - navRef.current.clientWidth + active.offsetWidth + 8)
  }, [])
  return <nav ref={navRef} className="dealer-settings-nav" aria-label="Company profile sections">
    <Link to="/company#company-details">Company Details</Link>
    <Link to="/company/branding">Website Branding Studio</Link>
    <Link to="/company#website-address">Website Address</Link>
    {showTeam && <NavLink to="/company/team" end>Team Management</NavLink>}
  </nav>
}

export function DealerTeamPage({ dealerName, load = () => requestDealerTeam(), send = requestDealerTeam, onOwnAccessChanged = () => window.location.assign('/dashboard') }: Props) {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [canChange, setCanChange] = useState(false)
  const [teamName, setTeamName] = useState(dealerName)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [success, setSuccess] = useState('')
  const [warning, setWarning] = useState('')
  const [actionError, setActionError] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const [pending, setPending] = useState<PendingTeamChange | null>(null)
  const [confirmError, setConfirmError] = useState('')
  const loadRef = useRef(load)

  const apply = useCallback((result: DealerTeamResult) => {
    setMembers(result.members)
    setCanChange(result.canChange)
    if (result.dealerName) setTeamName(result.dealerName)
  }, [])

  const refresh = useCallback(async () => {
    setIsLoading(true)
    setLoadError('')
    try { apply(await loadRef.current()) }
    catch (caught) { setLoadError(errorMessage(caught, 'Unable to load your team.')) }
    finally { setIsLoading(false) }
  }, [apply])

  useEffect(() => {
    let current = true
    loadRef.current().then((result) => { if (current) apply(result) })
      .catch((caught: unknown) => { if (current) setLoadError(errorMessage(caught, 'Unable to load your team.')) })
      .finally(() => { if (current) setIsLoading(false) })
    return () => { current = false }
  }, [apply])

  function clearBanners() { setSuccess(''); setWarning(''); setActionError('') }

  function announce(result: DealerTeamResult, fallback: string) {
    apply(result)
    setSuccess(result.notice ?? fallback)
    setWarning(result.warning ?? '')
  }

  async function invite(email: string, role: TeamRole) {
    setIsBusy(true); setInviteError(''); clearBanners()
    try {
      announce(await send({ action: 'invite', email, role }), `Invitation sent to ${email}.`)
      setInviteOpen(false)
    } catch (caught) {
      setInviteError(errorMessage(caught, 'The invitation could not be sent.'))
    } finally { setIsBusy(false) }
  }

  async function resend(member: TeamMember) {
    setIsBusy(true); clearBanners()
    try { announce(await send({ action: 'resend', email: member.email }), `A new invitation was sent to ${member.email}.`) }
    catch (caught) { setActionError(errorMessage(caught, 'The invitation could not be resent.')) }
    finally { setIsBusy(false) }
  }

  async function confirmPending() {
    if (!pending) return
    setIsBusy(true); setConfirmError(''); clearBanners()
    const action: TeamAction = pending.kind === 'change_role'
      ? { action: 'change_role', email: pending.member.email, role: pending.role }
      : { action: pending.kind, email: pending.member.email }
    const ownAccessChanged = pending.member.isSelf && (pending.kind === 'remove' || (pending.kind === 'change_role' && pending.role === 'dealer_member'))
    try {
      const result = await send(action)
      setPending(null)
      if (ownAccessChanged) { onOwnAccessChanged(); return }
      announce(result, 'Team access was updated.')
    } catch (caught) {
      setConfirmError(errorMessage(caught, 'The change could not be saved.'))
    } finally { setIsBusy(false) }
  }

  function startConfirmation(change: PendingTeamChange) {
    clearBanners(); setConfirmError(''); setPending(change)
  }

  const copy = pending ? teamConfirmationCopy(pending) : null
  const countLabel = `${members.length} ${members.length === 1 ? 'person' : 'people'}`

  return <section className="page-content company-profile team-page">
    <PageHeader
      title="Company Profile"
      description="Invite and manage the people who can use this dealership’s Portal."
    />
    <CompanyProfileTabs showTeam />

    <div className="team-page__body">
      <InviteLinkRequestPanel onResolved={() => void refresh()} />
      {success && <p className="team-banner team-banner--success" role="status">{success}</p>}
      {warning && <p className="team-banner team-banner--warning" role="alert">{warning}</p>}
      {actionError && <p className="team-banner team-banner--error" role="alert">{actionError}</p>}
      {!isLoading && !loadError && !canChange && <p className="team-banner team-banner--info" role="status">You can see your team, but inviting and changing access is switched off until Home Guard finishes one setup step.</p>}

      <Panel
        className="team-panel"
        title="Team Management"
        titleId="team-management-title"
        meta={isLoading || loadError ? undefined : countLabel}
        actions={<button className="button button--primary button--compact" type="button" disabled={isLoading || Boolean(loadError) || !canChange || isBusy} onClick={() => { clearBanners(); setInviteError(''); setInviteOpen(true) }}>Invite User</button>}
        flush
      >
        {isLoading ? <p className="team-empty">Loading your team…</p>
          : loadError ? <div className="team-empty" role="alert"><p>{loadError}</p><button className="button button--outline" type="button" onClick={() => void refresh()}>Try Again</button></div>
          : members.length === 0 ? <p className="team-empty">No one is on this team yet. Use Invite User to add someone.</p>
          : <div className="ui-table-wrap"><table className="ui-table team-table">
            <thead><tr>
              <th scope="col">Name</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Invited</th><th scope="col">Last active</th>
              <th scope="col" className="ui-table__action"><span className="team-sr">Actions</span></th>
            </tr></thead>
            <tbody>
              {members.map((member) => {
                const locked = member.isLastActiveAdmin
                const otherRole: TeamRole = member.role === 'dealer_admin' ? 'dealer_member' : 'dealer_admin'
                return <tr key={member.email}>
                  <td data-label="Name">
                    <div className="ui-person__text team-person">
                      <strong>{member.name || member.email}{member.isSelf && <span className="team-you">You</span>}</strong>
                      {member.name && <span>{member.email}</span>}
                    </div>
                  </td>
                  <td data-label="Role"><StatusBadge tone={member.role === 'dealer_admin' ? 'brand' : 'neutral'}>{TEAM_ROLE_LABELS[member.role]}</StatusBadge></td>
                  <td data-label="Status"><StatusBadge tone={STATUS_TONE[member.status]} dot>{TEAM_STATUS_LABELS[member.status]}</StatusBadge></td>
                  <td data-label="Invited" className="ui-table__muted">{formatTeamDate(member.invitedAt ?? member.addedAt)}</td>
                  <td data-label="Last active" className="ui-table__muted">{formatTeamDateTime(member.lastActiveAt)}</td>
                  <td data-label="" className="ui-table__action team-table__actions-cell"><div className="team-table__actions">
                    {member.status === 'pending' ? <>
                      <button className="button button--outline button--compact" type="button" disabled={isBusy || !canChange} onClick={() => void resend(member)}>Resend</button>
                      <button className="button button--outline button--compact" type="button" disabled={isBusy || !canChange || locked} title={locked ? LAST_ADMIN_HINT : undefined}
                        aria-label={`Cancel invitation for ${member.email}`} onClick={() => startConfirmation({ kind: 'cancel_invite', member })}>Cancel Invite</button>
                    </> : <>
                      <button className="button button--outline button--compact" type="button" disabled={isBusy || !canChange || (locked && otherRole === 'dealer_member')} title={locked ? LAST_ADMIN_HINT : undefined}
                        aria-label={`Make ${member.name || member.email} a ${TEAM_ROLE_LABELS[otherRole]}`} onClick={() => startConfirmation({ kind: 'change_role', member, role: otherRole })}>
                        {otherRole === 'dealer_admin' ? 'Make Admin' : 'Make Member'}
                      </button>
                      <button className="button button--danger-outline button--compact" type="button" disabled={isBusy || !canChange || locked} title={locked ? LAST_ADMIN_HINT : undefined}
                        aria-label={`Remove ${member.name || member.email}`} onClick={() => startConfirmation({ kind: 'remove', member })}>Remove</button>
                    </>}
                  </div></td>
                </tr>
              })}
            </tbody>
          </table></div>}
      </Panel>
      {!isLoading && !loadError && members.some((member) => member.isLastActiveAdmin) && <p className="team-footnote">{LAST_ADMIN_HINT} The last one can’t be removed or made a Dealer Member.</p>}
    </div>

    <InviteTeamMemberModal open={inviteOpen} dealerName={teamName} isSending={isBusy} error={inviteError}
      onClose={() => { if (!isBusy) setInviteOpen(false) }} onSend={(email, role) => void invite(email, role)} />
    <ConfirmationModal
      open={Boolean(pending)}
      title={copy?.title ?? ''}
      message={copy?.message ?? ''}
      target={pending?.member.email}
      confirmLabel={copy?.confirmLabel ?? 'Confirm'}
      confirmingLabel={copy?.confirmingLabel}
      destructive={copy?.destructive}
      sensitive
      isConfirming={isBusy}
      error={confirmError}
      onCancel={() => { if (!isBusy) { setPending(null); setConfirmError('') } }}
      onConfirm={() => void confirmPending()}
    />
  </section>
}
