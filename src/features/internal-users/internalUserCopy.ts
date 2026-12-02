import { INTERNAL_ROLE_LABELS, type InternalRole } from './internalRoles'
import type { InternalUser } from './internalUsersApi'

export type PendingChange =
  | { kind: 'change_role'; user: InternalUser; role: InternalRole }
  | { kind: 'disable' | 'reactivate' | 'revoke' | 'cancel_invite'; user: InternalUser }

export function confirmationCopy(change: PendingChange): { title: string; message: string; confirmLabel: string; confirmingLabel: string; destructive: boolean } {
  switch (change.kind) {
    case 'change_role': {
      const next = INTERNAL_ROLE_LABELS[change.role]
      const promoting = change.role === 'super_admin'
      const demoting = change.user.role === 'super_admin'
      return {
        title: 'Change role?',
        message: promoting
          ? `This person will become a ${next}. They will be able to invite, change and remove other internal users, and manage billing and settings.`
          : demoting
            ? `This person will become a ${next} and lose the ability to manage internal users.`
            : `This person will become a ${next}. Their access changes right away.`,
        confirmLabel: 'Change Role',
        confirmingLabel: 'Changing…',
        destructive: false,
      }
    }
    case 'disable':
      return {
        title: 'Disable access?',
        message: 'They will not be able to sign in until you reactivate them. Their role is kept so you can restore it later. A session that is already open can last up to an hour.',
        confirmLabel: 'Disable Access',
        confirmingLabel: 'Disabling…',
        destructive: true,
      }
    case 'reactivate':
      return {
        title: 'Reactivate this account?',
        message: `They will be able to sign in again as a ${INTERNAL_ROLE_LABELS[change.user.role]}.`,
        confirmLabel: 'Reactivate',
        confirmingLabel: 'Reactivating…',
        destructive: false,
      }
    case 'revoke':
      return {
        title: 'Remove internal access?',
        message: 'They will lose all internal Home Guard access. Their sign-in account is kept and nothing is deleted.',
        confirmLabel: 'Remove Access',
        confirmingLabel: 'Removing…',
        destructive: true,
      }
    case 'cancel_invite':
      return {
        title: 'Cancel this invitation?',
        message: 'They will not get internal access. Their account is kept, but the invitation will no longer give them any access.',
        confirmLabel: 'Cancel Invitation',
        confirmingLabel: 'Canceling…',
        destructive: true,
      }
  }
}

export function formatDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

export function formatDateTime(value: string | null): string {
  if (!value) return 'Never'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Never' : date.toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export const STATUS_LABELS = { active: 'Active', pending: 'Pending', disabled: 'Disabled' } as const
