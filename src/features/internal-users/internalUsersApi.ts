import { supabase } from '../../lib/supabase'
import type { InternalRole, InternalUserStatus, InternalUserSummary } from './internalRoles'

export type InternalUser = {
  email: string
  name: string | null
  role: InternalRole
  status: InternalUserStatus
  invitedAt: string | null
  createdAt: string
  lastActiveAt: string | null
  isSelf: boolean
}

export type InternalUsersResult = {
  users: InternalUser[]
  summary: InternalUserSummary
  canChange: boolean
  notice?: string
  warning?: string
}

export type InternalUserAction =
  | { action: 'invite'; email: string; role: InternalRole }
  | { action: 'change_role'; email: string; role: InternalRole }
  | { action: 'resend' | 'cancel_invite' | 'disable' | 'reactivate' | 'revoke'; email: string }

export class InternalUsersError extends Error {
  readonly code: string
  readonly status: number | undefined
  constructor(message: string, code: string, status?: number) {
    super(message)
    this.name = 'InternalUsersError'
    this.code = code
    this.status = status
  }
}

type ApiPayload = {
  users?: InternalUser[]
  summary?: InternalUserSummary
  capabilities?: { canChange?: boolean }
  notice?: string
  warning?: string
  error?: string
  code?: string
}

/** The browser sends only the signed-in user's own token. Every permission check happens on the server. */
export async function requestInternalUsers(body?: InternalUserAction): Promise<InternalUsersResult> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new InternalUsersError('Your session has expired. Please sign in again.', 'authentication_required', 401)
  let response: Response
  try {
    response = await fetch('/api/internal-users', {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new InternalUsersError('Unable to reach the server. Check your connection and try again.', 'network_failure')
  }
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  let payload: ApiPayload = {}
  if (contentType.includes('application/json')) {
    try { payload = await response.json() as ApiPayload } catch { payload = {} }
  } else if (response.ok) {
    throw new InternalUsersError('Internal users could not be loaded. Please try again.', 'server_failure', response.status)
  }
  if (!response.ok) {
    throw new InternalUsersError(
      payload.error ?? 'The request could not be completed. Please try again.',
      payload.code ?? (response.status === 403 ? 'permission_denied' : response.status === 401 ? 'authentication_required' : 'server_failure'),
      response.status,
    )
  }
  const users = payload.users ?? []
  return {
    users,
    summary: payload.summary ?? {
      total: users.length,
      active: users.filter((user) => user.status === 'active').length,
      pending: users.filter((user) => user.status === 'pending').length,
      disabled: users.filter((user) => user.status === 'disabled').length,
    },
    canChange: payload.capabilities?.canChange === true,
    notice: payload.notice,
    warning: payload.warning,
  }
}
