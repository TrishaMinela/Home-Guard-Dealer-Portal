import type { SetupStatus } from './checklist.ts'

/** Browser-only memory of manual checks. Automatic completion still comes from the dealer record. */
export const checklistCheckStoragePrefix = 'hgi.dealer-setup-checklist.'

export type ChecklistCheckStorage = Pick<Storage, 'getItem' | 'setItem'>

export function checklistCheckStorageKey(dealerId: string) {
  return `${checklistCheckStoragePrefix}${dealerId}`
}

/** A saved dealer field checks the box. A stored true or false replaces that until it is toggled back. */
export function checklistItemChecked(status: SetupStatus, overrides: Record<string, boolean>, itemId: string) {
  if (Object.prototype.hasOwnProperty.call(overrides, itemId)) return overrides[itemId] === true
  return status === 'ready'
}

export function nextChecklistOverrides(overrides: Record<string, boolean>, itemId: string, status: SetupStatus) {
  const nextChecked = !checklistItemChecked(status, overrides, itemId)
  const next = { ...overrides }
  if (nextChecked === (status === 'ready')) delete next[itemId]
  else next[itemId] = nextChecked
  return next
}

export function readChecklistOverrides(storage: ChecklistCheckStorage, dealerId: string): Record<string, boolean> {
  try {
    const raw = storage.getItem(checklistCheckStorageKey(dealerId))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const overrides: Record<string, boolean> = {}
    for (const [itemId, checked] of Object.entries(parsed)) {
      if (typeof checked === 'boolean') overrides[itemId] = checked
    }
    return overrides
  } catch {
    return {}
  }
}

export function writeChecklistOverrides(storage: ChecklistCheckStorage, dealerId: string, overrides: Record<string, boolean>) {
  storage.setItem(checklistCheckStorageKey(dealerId), JSON.stringify(overrides))
}
