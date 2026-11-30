import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSampleZapierLead, DEFAULT_SAMPLE_CONTACT, sampleContactFromInput } from '../api/_lib/sampleDoorBuilderLead.ts'

const contact = sampleContactFromInput(DEFAULT_SAMPLE_CONTACT)

test('a sample lead answers that the customer is working with this dealer', () => {
  const payload = buildSampleZapierLead({
    contact,
    dealer: { slug: 'diligent-exterior-remodeling', companyName: ' Diligent  Exterior ', leadSource: 'diligent-exterior-remodeling-door-builder-lead' },
    submittedAt: '2026-11-23T00:00:00.000Z',
  })
  assert.equal(payload.working_with_dealer, 'yes')
  assert.equal(payload.working_dealer_name, 'Diligent Exterior')
  assert.equal(payload.notes, 'TEST LEAD — NOT A REAL CUSTOMER\nWorking with a dealer: Yes — Dealer: Diligent Exterior')
  assert.equal(payload.dealer_name, ' Diligent  Exterior ')
  assert.equal(payload.dealer_slug, 'diligent-exterior-remodeling')
  assert.equal(payload.lead_source, 'diligent-exterior-remodeling-door-builder-lead')
  assert.equal(payload.test, true)
})

test('an extra sample note stays on the test line and the dealer answer stays on its own line', () => {
  const payload = buildSampleZapierLead({
    contact: { ...contact, note: 'Call after 5.' },
    dealer: { slug: 'northstar', companyName: 'Northstar', leadSource: 'northstar-door-builder-lead' },
    submittedAt: '2026-11-23T00:00:00.000Z',
  })
  assert.equal(payload.working_with_dealer, 'yes')
  assert.equal(payload.working_dealer_name, 'Northstar')
  assert.equal(payload.notes, 'TEST LEAD — NOT A REAL CUSTOMER Call after 5.\nWorking with a dealer: Yes — Dealer: Northstar')
})

test('the default sample contact is synthetic', () => {
  assert.equal(contact.email, 'sample.lead@example.com')
  assert.equal(contact.phone, '555-010-0142')
  assert.equal(contact.fullName, 'Alex Sample')
  assert.doesNotMatch(`${contact.email} ${contact.phone} ${contact.fullName}`, /trisha|8083934057|91762/i)
})
