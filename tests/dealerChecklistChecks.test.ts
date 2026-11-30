import assert from 'node:assert/strict'
import test from 'node:test'
import { dealerSetupChecklist } from '../src/features/dealer-setup/checklist.ts'
import {
  checklistBoxChecked,
  checklistUnavailable,
  checksFromRows,
  createSupabaseChecklistClient,
  isManualChecklistItem,
  parseSaveRow,
  type ChecklistQuery,
} from '../src/features/dealer-setup/onboardingChecklist.ts'

const dealer = {
  company_name: 'Northstar',
  slug: 'northstar',
  primary_contact_name: 'Alex',
  email: 'alex@northstar.example',
  phone: '555-0100',
  address: '1 Main',
  city: 'Austin',
  state: 'TX',
  zip: '78701',
}

test('saved dealer fields still check themselves and manual items start unchecked', () => {
  const items = dealerSetupChecklist(dealer)
  const company = items.find((item) => item.id === 'company-details')
  const workflows = items.find((item) => item.id === 'workflows')
  const routing = items.find((item) => item.id === 'lead-routing')
  assert.ok(company && workflows && routing)
  assert.equal(isManualChecklistItem(company.id), false)
  assert.equal(isManualChecklistItem(workflows.id), true)
  assert.equal(checklistBoxChecked(company.status, undefined, false), true)
  assert.equal(checklistBoxChecked(workflows.status, undefined, true), false)
  assert.equal(checklistBoxChecked(routing.status, { completed: true, version: 2 }, true), true)
  assert.equal(dealerSetupChecklist(dealer).find((item) => item.id === 'workflows')?.status, 'confirm')
})

test('shared checklist loads, saves, rolls back a failure, and keeps the newer check on a conflict', async () => {
  const rows = [{ item_key: 'workflows', completed: true, version: 3 }]
  let saveResult: { data: unknown; error: { code?: string; message?: string } | null } = {
    data: [{ item_key: 'lead-routing', completed: true, version: 1, conflict: false }],
    error: null,
  }
  const query: ChecklistQuery = {
    from: () => ({
      select: () => ({
        eq: async () => ({ data: rows, error: null }),
      }),
    }),
    rpc: async () => saveResult,
  }
  const client = createSupabaseChecklistClient(query)
  const loaded = await client.load('dealer-1')
  assert.equal(loaded.kind, 'ready')
  if (loaded.kind !== 'ready') return
  assert.deepEqual(loaded.checks.workflows, { completed: true, version: 3 })

  const saved = await client.save({ dealerId: 'dealer-1', itemKey: 'lead-routing', completed: true, expectedVersion: 0 })
  assert.deepEqual(saved, { kind: 'saved', check: { completed: true, version: 1 } })

  saveResult = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }
  const failed = await client.save({ dealerId: 'dealer-1', itemKey: 'workflows', completed: false, expectedVersion: 3 })
  assert.equal(failed.kind, 'failed')
  if (failed.kind === 'failed') assert.match(failed.message, /put back/)

  saveResult = { data: [{ completed: true, version: 4, conflict: true }], error: null }
  const conflict = await client.save({ dealerId: 'dealer-1', itemKey: 'workflows', completed: false, expectedVersion: 3 })
  assert.deepEqual(conflict, { kind: 'conflict', check: { completed: true, version: 4 } })
})

test('a missing checklist table is treated as not turned on yet', () => {
  assert.equal(checklistUnavailable({ code: 'PGRST205', message: 'Could not find the table public.dealer_onboarding_checklist in the schema cache' }), true)
  assert.equal(checklistUnavailable({ code: '42P01', message: 'relation "public.dealer_onboarding_checklist" does not exist' }), true)
  assert.equal(checklistUnavailable({ code: '57014', message: 'timeout' }), false)
  assert.deepEqual(checksFromRows([{ item_key: 'workflows', completed: false, version: 1 }, { item_key: 'company-details', completed: true, version: 1 }]), {
    workflows: { completed: false, version: 1 },
  })
  assert.deepEqual(parseSaveRow({ completed: false, version: 2, conflict: false }), {
    check: { completed: false, version: 2 },
    conflict: false,
  })
})
