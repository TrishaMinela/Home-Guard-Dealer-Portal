import assert from 'node:assert/strict'
import test from 'node:test'
import { dealerSetupChecklist } from '../src/features/dealer-setup/checklist.ts'
import {
  checklistItemChecked,
  nextChecklistOverrides,
  readChecklistOverrides,
  writeChecklistOverrides,
  type ChecklistCheckStorage,
} from '../src/features/dealer-setup/checklistChecks.ts'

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
  logo_url: 'https://cdn.example/original.png',
}

function mockStorage(): ChecklistCheckStorage & { dump: () => Map<string, string> } {
  const values = new Map<string, string>()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    dump: () => values,
  }
}

test('manual and saved checklist boxes toggle without changing the saved-field rules', () => {
  const items = dealerSetupChecklist(dealer)
  const workflows = items.find((item) => item.id === 'workflows')
  const company = items.find((item) => item.id === 'company-details')
  const routing = items.find((item) => item.id === 'lead-routing')
  assert.ok(workflows && company && routing)
  assert.equal(checklistItemChecked(workflows.status, {}, workflows.id), false)
  assert.equal(checklistItemChecked(company.status, {}, company.id), true)

  const checkedWorkflow = nextChecklistOverrides({}, workflows.id, workflows.status)
  assert.equal(checkedWorkflow.workflows, true)
  assert.equal(checklistItemChecked(workflows.status, checkedWorkflow, workflows.id), true)
  assert.deepEqual(nextChecklistOverrides(checkedWorkflow, workflows.id, workflows.status), {})

  const uncheckedCompany = nextChecklistOverrides({}, company.id, company.status)
  assert.equal(uncheckedCompany['company-details'], false)
  assert.equal(checklistItemChecked(company.status, uncheckedCompany, company.id), false)
  assert.deepEqual(nextChecklistOverrides(uncheckedCompany, company.id, company.status), {})

  assert.equal(checklistItemChecked(routing.status, { 'lead-routing': true }, routing.id), true)
  const stillConfirm = dealerSetupChecklist(dealer).find((item) => item.id === 'workflows')
  assert.equal(stillConfirm?.status, 'confirm')
})

test('checklist checks survive a refresh through the browser store', () => {
  const storage = mockStorage()
  const dealerId = 'dealer-1'
  writeChecklistOverrides(storage, dealerId, { workflows: true, 'lead-routing': true, 'company-details': false })
  assert.deepEqual(readChecklistOverrides(storage, dealerId), {
    workflows: true,
    'lead-routing': true,
    'company-details': false,
  })
  writeChecklistOverrides(storage, dealerId, { workflows: false })
  assert.deepEqual(readChecklistOverrides(storage, dealerId), { workflows: false })
  assert.deepEqual(readChecklistOverrides(storage, 'other-dealer'), {})
  storage.setItem('hgi.dealer-setup-checklist.dealer-1', '{not json')
  assert.deepEqual(readChecklistOverrides(storage, dealerId), {})
})
