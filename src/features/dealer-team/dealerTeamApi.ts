import { supabase } from '../../lib/supabase'
import type { TeamAction, TeamMember, TeamRole, TeamSummary } from './dealerTeam'

export type DealerTeamResult = {
  dealerName: string
  members: TeamMember[]
  summary: TeamSummary
  canChange: boolean
  notice?: string
  warning?: string
}

export class DealerTeamError extends Error {
  readonly code: string
  readonly status: number | undefined
  constructor(message: string, code: string, status?: number) {
    super(message)
    this.name = 'DealerTeamError'
    this.code = code
    this.status = status
  }
}

type ApiPayload = {
  dealer?: { name?: string }
  members?: TeamMember[]
  summary?: TeamSummary
  capabilities?: { canChange?: boolean; defaultRole?: TeamRole }
  notice?: string
  warning?: string
  error?: string
  code?: string
}

/**
 * The browser sends only the signed-in user's own token and the action. It never sends a dealer id:
 * the server and the database work out the dealership from the caller's own membership.
 */
export async function requestDealerTeam(body?: TeamAction): Promise<DealerTeamResult> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new DealerTeamError('Your session has expired. Please sign in again.', 'authentication_required', 401)
  let response: Response
  try {
    response = await fetch('/api/dealer-team', {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new DealerTeamError('Unable to reach the server. Check your connection and try again.', 'network_failure')
  }
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  let payload: ApiPayload = {}
  if (contentType.includes('application/json')) {
    try { payload = await response.json() as ApiPayload } catch { payload = {} }
  } else if (response.ok) {
    throw new DealerTeamError('Your team could not be loaded. Please try again.', 'server_failure', response.status)
  }
  if (!response.ok) {
    throw new DealerTeamError(
      payload.error ?? 'The request could not be completed. Please try again.',
      payload.code ?? (response.status === 403 ? 'permission_denied' : response.status === 401 ? 'authentication_required' : 'server_failure'),
      response.status,
    )
  }
  const members = payload.members ?? []
  return {
    dealerName: payload.dealer?.name ?? '',
    members,
    summary: payload.summary ?? {
      total: members.length,
      admins: members.filter((member) => member.role === 'dealer_admin').length,
      members: members.filter((member) => member.role === 'dealer_member').length,
      pending: members.filter((member) => member.status === 'pending').length,
    },
    canChange: payload.capabilities?.canChange === true,
    notice: payload.notice,
    warning: payload.warning,
  }
}
