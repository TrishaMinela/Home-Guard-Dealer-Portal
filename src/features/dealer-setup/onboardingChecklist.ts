import type { SetupStatus } from './checklist.ts'

/** Manual checks Home Guard confirms by hand. Saved dealer fields are not in this list. */
export const manualChecklistItemKeys = ['dealer-admin', 'marketing', 'workflows', 'crm', 'lead-routing'] as const

export type ManualChecklistItemKey = (typeof manualChecklistItemKeys)[number]

export type SharedCheck = { completed: boolean; version: number }

export type ChecklistProblem =
  | { kind: 'unavailable' }
  | { kind: 'failed'; message: string }

export type ChecklistLoad =
  | { kind: 'ready'; checks: Record<string, SharedCheck> }
  | ChecklistProblem

export type ChecklistSave =
  | { kind: 'saved'; check: SharedCheck }
  | { kind: 'conflict'; check: SharedCheck }
  | ChecklistProblem

type QueryError = { code?: string; message?: string; details?: string }

export type ChecklistQuery = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): PromiseLike<{ data: unknown; error: QueryError | null }>
    }
  }
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: QueryError | null }>
}

export function isManualChecklistItem(itemId: string): itemId is ManualChecklistItemKey {
  return (manualChecklistItemKeys as readonly string[]).includes(itemId)
}

/** Saved dealer fields check themselves. A manual item is checked only when Home Guard saved that choice. */
export function checklistBoxChecked(status: SetupStatus, manual: SharedCheck | undefined, manualItem: boolean) {
  if (manualItem) return manual?.completed === true
  return status === 'ready'
}

export function checklistUnavailable(error: QueryError | null) {
  const code = error?.code ?? ''
  const message = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  return code === '42P01'
    || code === 'PGRST202'
    || code === 'PGRST205'
    || (message.includes('dealer_onboarding_checklist') && (message.includes('does not exist') || message.includes('could not find') || message.includes('schema cache')))
    || (message.includes('set_dealer_onboarding_check') && message.includes('could not find'))
}

export function checksFromRows(rows: unknown): Record<string, SharedCheck> {
  const checks: Record<string, SharedCheck> = {}
  if (!Array.isArray(rows)) return checks
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const record = row as { item_key?: unknown; completed?: unknown; version?: unknown }
    if (typeof record.item_key !== 'string' || !isManualChecklistItem(record.item_key)) continue
    if (typeof record.completed !== 'boolean') continue
    const version = typeof record.version === 'number' ? record.version : 0
    checks[record.item_key] = { completed: record.completed, version }
  }
  return checks
}

export function parseSaveRow(data: unknown): { check: SharedCheck; conflict: boolean } | null {
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== 'object') return null
  const record = row as { completed?: unknown; version?: unknown; conflict?: unknown }
  if (typeof record.completed !== 'boolean' || typeof record.version !== 'number') return null
  return { check: { completed: record.completed, version: record.version }, conflict: record.conflict === true }
}

export function optimisticCheck(current: SharedCheck | undefined, completed: boolean): SharedCheck {
  return { completed, version: current?.version ?? 0 }
}

export function restoreCheck(checks: Record<string, SharedCheck>, itemKey: string, previous: SharedCheck | undefined) {
  const next = { ...checks }
  if (previous) next[itemKey] = previous
  else delete next[itemKey]
  return next
}

export function createSupabaseChecklistClient(query: ChecklistQuery) {
  return {
    async load(dealerId: string): Promise<ChecklistLoad> {
      const { data, error } = await query.from('dealer_onboarding_checklist').select('item_key, completed, version').eq('dealer_id', dealerId)
      if (error) return checklistUnavailable(error) ? { kind: 'unavailable' } : { kind: 'failed', message: 'Shared checks could not be loaded. Checks from the dealer record still show.' }
      return { kind: 'ready', checks: checksFromRows(data) }
    },
    async save(args: { dealerId: string; itemKey: string; completed: boolean; expectedVersion: number }): Promise<ChecklistSave> {
      const { data, error } = await query.rpc('set_dealer_onboarding_check', {
        p_dealer_id: args.dealerId,
        p_item_key: args.itemKey,
        p_completed: args.completed,
        p_expected_version: args.expectedVersion,
      })
      if (error) {
        return checklistUnavailable(error)
          ? { kind: 'unavailable' }
          : { kind: 'failed', message: 'That check could not be saved. It has been put back.' }
      }
      const parsed = parseSaveRow(data)
      if (!parsed) return { kind: 'failed', message: 'That check could not be saved. It has been put back.' }
      return parsed.conflict ? { kind: 'conflict', check: parsed.check } : { kind: 'saved', check: parsed.check }
    },
  }
}
