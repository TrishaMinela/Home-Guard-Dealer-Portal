import { TEAM_ROLE_LABELS, type TeamMember, type TeamRole } from './dealerTeam'

export type PendingTeamChange =
  | { kind: 'change_role'; member: TeamMember; role: TeamRole }
  | { kind: 'remove' | 'cancel_invite'; member: TeamMember }

export function teamConfirmationCopy(change: PendingTeamChange) {
  const who = change.member.isSelf ? 'your' : `${change.member.name || change.member.email}’s`
  if (change.kind === 'change_role') {
    const label = TEAM_ROLE_LABELS[change.role]
    const selfDemotion = change.member.isSelf && change.role === 'dealer_member'
    return {
      title: `Make ${change.member.isSelf ? 'yourself' : 'this person'} a ${label}?`,
      message: selfDemotion
        ? 'You will lose access to Company Profile, Branding Studio, Settings and Team Management right away. Another Dealer Admin can change it back.'
        : change.role === 'dealer_admin'
          ? `This gives ${who} full Dealer Admin access to this dealership, including managing the team.`
          : `This changes ${who} access to Dealer Member: Dashboard, Leads and Marketing Tools only.`,
      confirmLabel: `Make ${label}`,
      confirmingLabel: 'Saving…',
      destructive: selfDemotion,
    }
  }
  if (change.kind === 'cancel_invite') {
    return {
      title: 'Cancel this invitation?',
      message: 'The invitation link will no longer give access to this dealership. You can invite them again later.',
      confirmLabel: 'Cancel Invitation',
      confirmingLabel: 'Canceling…',
      destructive: true,
    }
  }
  return {
    title: change.member.isSelf ? 'Remove your own access?' : 'Remove dealership access?',
    message: change.member.isSelf
      ? 'You will be signed out of this dealership’s Portal. Your sign-in account is kept, and another Dealer Admin can add you back.'
      : 'They will no longer be able to open this dealership’s Portal. Their sign-in account is kept, and you can invite them again later.',
    confirmLabel: 'Remove Access',
    confirmingLabel: 'Removing…',
    destructive: true,
  }
}

export function formatTeamDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatTeamDateTime(value: string | null): string {
  if (!value) return 'Never'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Never'
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}
