// Trisha's ten "duplicate contacts" scenarios, checked against the one contact grouping the
// whole Portal uses (src/utils/leadContacts.ts). Synthetic TEST ONLY leads; no database.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import type { Lead } from '../src/types/lead.ts'
import { buildCsv } from '../src/utils/csvExport.ts'
import { leadContactCsvColumns, leadSubmissionCsvColumns } from '../src/utils/leadContactCsv.ts'
import {
  contactsByLatestStatus,
  filterLeadContacts,
  findContactForLead,
  groupLeadsByContact,
  leadContactMetrics,
  matchingSubmissions,
  paginate,
  recentContacts,
  sortLeadContacts,
} from '../src/utils/leadContacts.ts'
import { dealerA, dealerB, syntheticLeads } from './fixtures/syntheticLeadContacts.ts'

let sequence = 0
function submission(overrides: Partial<Lead> & Pick<Lead, 'created_at'>): Lead {
  sequence += 1
  const id = `eeeeeeee-0000-4000-8000-${String(sequence).padStart(12, '0')}`
  return {
    id, submission_id: `sub-${sequence}`, dealer_id: dealerA, first_name: 'Robin', last_name: 'Repeat',
    email: 'robin.repeat@sample.example', phone: '555-012-0001', address: '1 Test Way', city: 'Sample City', state: 'IN',
    zip: '46201', preferred_contact_method: 'email', project_timeline: 'Within 3 months', comments: null, status: 'new',
    source: 'door-builder', visualizer_url: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null,
    door_configuration: { schemaVersion: 2, configuration: { style: { name: `Style ${sequence}` } } }, updated_at: overrides.created_at,
    ...overrides,
  }
}

const csvLines = (csv: string) => csv.replace(/^\uFEFF/, '').split('\r\n')

test('1. one contact with one submission is one contact row', () => {
  const contacts = groupLeadsByContact([submission({ created_at: '2026-11-01T10:00:00.000Z' })])
  assert.equal(contacts.length, 1)
  assert.equal(contacts[0].submissions.length, 1)
})

test('2. one contact with several submissions is one row with the right count, latest date, ZIP and status', () => {
  const leads = [
    submission({ created_at: '2026-11-01T10:00:00.000Z', zip: '46201', status: 'new' }),
    submission({ created_at: '2026-11-03T10:00:00.000Z', email: ' ROBIN.Repeat@sample.example ', zip: '46202', status: 'contacted' }),
    submission({ created_at: '2026-11-05T10:00:00.000Z', zip: '46203', status: 'quoted' }),
    submission({ created_at: '2026-11-06T10:00:00.000Z', zip: '', status: 'new' }),
    submission({ created_at: '2026-11-07T10:00:00.000Z', zip: '46204', status: 'sold' }),
  ]
  const [robin, ...rest] = groupLeadsByContact(leads)
  assert.equal(rest.length, 0)
  assert.equal(robin.submissions.length, 5)
  assert.equal(robin.latestSubmittedAt, '2026-11-07T10:00:00.000Z')
  assert.equal(robin.zip, '46204')
  assert.equal(robin.latest.status, 'sold')
  // The records themselves are untouched: five ids, five statuses, nothing merged away.
  assert.deepEqual(robin.submissions.map((lead) => lead.status), ['sold', 'new', 'quoted', 'contacted', 'new'])
  assert.equal(new Set(robin.submissions.map((lead) => lead.id)).size, 5)
})

test('3. two different people are two rows, even with the same name', () => {
  const contacts = groupLeadsByContact([
    submission({ created_at: '2026-11-01T10:00:00.000Z', email: 'pat.one@sample.example', first_name: 'Pat', last_name: 'Same' }),
    submission({ created_at: '2026-11-02T10:00:00.000Z', email: 'pat.two@sample.example', first_name: 'Pat', last_name: 'Same' }),
  ])
  assert.equal(contacts.length, 2)
})

test('4. the same person at two dealerships is two dealer-scoped contacts, and HGI direct is its own scope', () => {
  const contacts = groupLeadsByContact([
    submission({ created_at: '2026-11-01T10:00:00.000Z', dealer_id: dealerA }),
    submission({ created_at: '2026-11-02T10:00:00.000Z', dealer_id: dealerB }),
    submission({ created_at: '2026-11-03T10:00:00.000Z', dealer_id: null }),
    submission({ created_at: '2026-11-04T10:00:00.000Z', dealer_id: dealerB }),
  ])
  assert.equal(contacts.length, 3)
  for (const contact of contacts) assert.equal(new Set(contact.submissions.map((lead) => lead.dealer_id)).size, 1)
  assert.deepEqual(contacts.map((contact) => contact.submissions.length), [2, 1, 1])
})

test('5. contact details reach every submission, each one individually', () => {
  const leads = [0, 1, 2].map((day) => submission({ created_at: `2026-11-0${day + 1}T10:00:00.000Z` }))
  const contacts = groupLeadsByContact(leads)
  for (const lead of leads) assert.equal(findContactForLead(contacts, lead.id)?.submissions.length, 3)
  assert.deepEqual(contacts[0].submissions.map((lead) => lead.door_configuration), [...leads].reverse().map((lead) => lead.door_configuration))
})

test('6. search, filters, pagination and exports: contacts once, submissions all', () => {
  const contacts = groupLeadsByContact(syntheticLeads.filter((lead) => lead.dealer_id === dealerA))
  const all = filterLeadContacts(contacts, () => true)
  // Search by email returns Alex once, with all three submissions matching.
  const alex = filterLeadContacts(contacts, (lead) => lead.email.toLowerCase().includes('alex.sample'))
  assert.equal(alex.length, 1)
  assert.equal(alex[0].matching.length, 3)
  // A status filter keeps the contact once and says how many submissions matched.
  const contacted = filterLeadContacts(contacts, (lead) => lead.status === 'contacted')
  assert.equal(contacted.length, 2)
  assert.equal(contacted.reduce((sum, view) => sum + view.matching.length, 0), 2)
  // Pagination counts contacts, not submissions.
  const first = paginate(sortLeadContacts(all, 'latest'), 1)
  assert.equal(first.total, 30)
  assert.equal(first.pageCount, 2)
  assert.equal(paginate(all, 2).items.length, 5)
  // Contact export: one row per contact. Submission export: every submission.
  assert.equal(csvLines(buildCsv(all, leadContactCsvColumns())).length, 1 + 30)
  assert.equal(csvLines(buildCsv(matchingSubmissions(all), leadSubmissionCsvColumns())).length, 1 + 33)
})

test('7. dashboards: recent contacts, status counts and KPIs agree with the Leads table', () => {
  const now = new Date('2026-11-28T20:00:00.000Z')
  for (const leads of [syntheticLeads.filter((lead) => lead.dealer_id === dealerA), syntheticLeads]) {
    const contacts = groupLeadsByContact(leads)
    const metrics = leadContactMetrics(contacts, now)
    assert.equal(metrics.totalContacts, contacts.length)
    assert.equal(metrics.totalSubmissions, leads.length)
    const statuses = contactsByLatestStatus(contacts)
    assert.equal(statuses.reduce((sum, [, count]) => sum + count, 0), metrics.totalContacts)
    const recent = recentContacts(contacts, 8)
    assert.equal(new Set(recent.map((contact) => contact.key)).size, recent.length, 'no person twice in Recent Contacts')
    const latest = recent.map((contact) => Date.parse(contact.latestSubmittedAt))
    assert.deepEqual(latest, [...latest].sort((a, b) => b - a), 'most recent activity first')
  }
  // The old per-submission list repeated people; the contact list does not.
  const dealerLeads = syntheticLeads.filter((lead) => lead.dealer_id === dealerA)
  const oldRecent = [...dealerLeads].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5)
  const oldKeys = oldRecent.map((lead) => findContactForLead(groupLeadsByContact(dealerLeads), lead.id)!.key)
  assert.ok(new Set(oldKeys).size < oldKeys.length, 'fixture really has a repeat contact in the newest five submissions')
  assert.deepEqual(contactsByLatestStatus(groupLeadsByContact(dealerLeads)), [['new', 28], ['contacted', 1], ['quoted', 1]])
})

test('8 and 9. permissions, lead reads, webhooks and CRM delivery are untouched by the contact views', () => {
  // Dealers still read only their own dealership; the views add no query and no write.
  assert.match(readFileSync('src/hooks/useLeads.ts', 'utf8'), /\.eq\('dealer_id', dealerId\)/)
  for (const path of ['src/pages/DashboardPage.tsx', 'src/pages/AdminDashboardPage.tsx', 'src/pages/LeadsPage.tsx', 'src/pages/AdminLeadsPage.tsx', 'src/components/LeadContactTable.tsx', 'src/components/LeadContactHistory.tsx', 'src/utils/leadContacts.ts']) {
    assert.doesNotMatch(readFileSync(path, 'utf8'), /supabase|\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(|fetch\(/, path)
  }
  // Lead delivery code (webhooks, Zapier, Opta/CRM, lead intake) never uses the display grouping.
  for (const path of ['src/lib/submitLead.ts', 'src/utils/doorBuilderZapierPayload.ts', 'src/components/DoorBuilderLeadWebhook.tsx', 'src/components/DealerCrmIntegrations.tsx']) {
    assert.doesNotMatch(readFileSync(path, 'utf8'), /leadContacts|groupLeadsByContact/, path)
  }
  // The dealer dashboard groups only this dealership's submissions.
  assert.match(readFileSync('src/pages/DashboardPage.tsx', 'utf8'), /leads\.filter\(\(lead\) => sameDealer\(lead\.dealer_id, dealerId\)\)/)
})
