import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildCsv } from '../src/utils/csvExport.ts'
import { doorBuilderAssetUrl, leadConfigurationImages, safeHttpUrl } from '../src/utils/leadAssets.ts'
import { leadContactCsvColumns, leadSubmissionCsvColumns } from '../src/utils/leadContactCsv.ts'
import {
  contactKeyFor,
  filterLeadContacts,
  findContactForLead,
  groupLeadsByContact,
  LEAD_QUERY_ROW_LIMIT,
  leadContactMetrics,
  leadTotalsMayBeIncomplete,
  matchingSubmissions,
  normalizePhone,
  paginate,
  sameEmailElsewhere,
  sortLeadContacts,
} from '../src/utils/leadContacts.ts'
import { alexLatestId, dealerA, dealerB, syntheticLeads } from './fixtures/syntheticLeadContacts.ts'

const dealerALeads = syntheticLeads.filter((lead) => lead.dealer_id === dealerA)
const byName = (contacts: ReturnType<typeof groupLeadsByContact>, first: string, last: string) =>
  contacts.filter((contact) => contact.firstName.toLowerCase() === first.toLowerCase() && contact.lastName.toLowerCase() === last.toLowerCase())

test('one submission is one contact, and nothing is dropped or duplicated', () => {
  const contacts = groupLeadsByContact(dealerALeads)
  const blair = byName(contacts, 'Blair', 'Single')
  assert.equal(blair.length, 1)
  assert.equal(blair[0].submissions.length, 1)
  assert.equal(contacts.reduce((sum, contact) => sum + contact.submissions.length, 0), dealerALeads.length)
  const ids = contacts.flatMap((contact) => contact.submissions.map((lead) => lead.id))
  assert.equal(new Set(ids).size, dealerALeads.length)
  assert.equal(contacts.length, 30)
})

test('several submissions from one email, typed with different capitals and spaces, are one contact, newest first', () => {
  const [alex] = byName(groupLeadsByContact(dealerALeads), 'Alex', 'Sample')
  assert.equal(alex.matchedBy, 'email')
  assert.deepEqual(alex.submissions.map((lead) => lead.id), [
    alexLatestId,
    'aaaaaaaa-1111-4000-8000-000000000002',
    'aaaaaaaa-1111-4000-8000-000000000001',
  ])
  assert.equal(alex.latest.id, alexLatestId)
  assert.equal(alex.latestSubmittedAt, '2026-11-28T14:05:00.000Z')
  assert.equal(alex.firstSubmittedAt, '2026-11-02T15:10:00.000Z')
  assert.equal(alex.contactId, 'aaaaaaaa-1111-4000-8000-000000000001')
  assert.deepEqual(alex.statuses, ['new', 'contacted'])
  // Each submission keeps its own notes, status and configuration.
  assert.deepEqual(alex.submissions.map((lead) => lead.status), ['new', 'contacted', 'new'])
  assert.equal(new Set(alex.submissions.map((lead) => lead.comments)).size, 3)
})

test('missing emails never merge different people', () => {
  const contacts = groupLeadsByContact(dealerALeads)
  const [casey] = byName(contacts, 'Casey', 'NoEmail')
  assert.equal(casey.matchedBy, 'phone-name')
  assert.equal(casey.submissions.length, 2)
  const [drew] = byName(contacts, 'Drew', 'Other')
  assert.equal(drew.submissions.length, 1, 'same phone, different name stays separate')
  const eli = byName(contacts, 'Eli', 'Unknown')
  assert.equal(eli.length, 2, 'no email and no phone: each submission is its own contact')
  assert.ok(eli.every((contact) => contact.matchedBy === 'single' && contact.submissions.length === 1))
  const noEmailWithPhone = { id: 'x', dealer_id: dealerA, email: '', phone: '555-010-0101', first_name: 'Alex', last_name: 'Sample' }
  assert.match(contactKeyFor(noEmailWithPhone).key, /phone-name/, 'an email-less submission is not folded into an email contact')
  assert.equal(normalizePhone('12345'), '', 'short phone numbers are not used as a key')
  assert.equal(normalizePhone('+1 (555) 010-0130'), normalizePhone('555.010.0130'))
})

test('the same email at different dealerships is never one contact', () => {
  const contacts = groupLeadsByContact(syntheticLeads)
  const alexes = byName(contacts, 'Alex', 'Sample')
  assert.equal(alexes.length, 2)
  assert.deepEqual(new Set(alexes.map((contact) => contact.dealerId)), new Set([dealerA, dealerB]))
  for (const contact of contacts) {
    assert.equal(new Set(contact.submissions.map((lead) => lead.dealer_id)).size, 1, contact.key)
  }
  const hgi = byName(contacts, 'Gale', 'Direct')
  assert.equal(hgi.length, 1)
  assert.equal(hgi[0].dealerId, null)
  assert.equal(hgi[0].submissions.length, 2)
  const northwind = alexes.find((contact) => contact.dealerId === dealerA)!
  assert.deepEqual(sameEmailElsewhere(contacts, northwind).map((contact) => contact.dealerId), [dealerB])
  assert.equal(contacts.length, 33)
})

test('dealer ids are compared case-insensitively when scoping contacts', () => {
  const upper = syntheticLeads.slice(0, 3).map((lead, index) => index === 1 ? { ...lead, dealer_id: dealerA.toUpperCase() } : lead)
  assert.equal(groupLeadsByContact(upper).length, 1)
})

test('filters match single submissions, and the contact keeps its full history', () => {
  const contacts = groupLeadsByContact(dealerALeads)
  const contacted = filterLeadContacts(contacts, (lead) => lead.status === 'contacted')
  assert.deepEqual(contacted.map((view) => `${view.contact.firstName} ${view.contact.lastName}:${view.matching.length}/${view.contact.submissions.length}`).sort(), [
    'Alex Sample:1/3',
    'casey noemail:1/2',
  ])
  const searched = filterLeadContacts(contacts, (lead) => lead.email.toLowerCase().includes('alex.sample'))
  assert.equal(searched.length, 1)
  assert.equal(searched[0].matching.length, 3)
  assert.equal(filterLeadContacts(contacts, () => false).length, 0)
})

test('sorting and pagination keep counts accurate', () => {
  const contacts = groupLeadsByContact(dealerALeads)
  const views = filterLeadContacts(contacts, () => true)
  const latest = sortLeadContacts(views, 'latest')
  assert.equal(latest[0].contact.latest.id, alexLatestId)
  const oldest = sortLeadContacts(views, 'oldest')
  assert.equal(oldest[0].contact.lastName, 'Contact 01')
  assert.equal(sortLeadContacts(views, 'submissions')[0].contact.submissions.length, 3)
  const names = sortLeadContacts(views, 'name').map((view) => `${view.contact.firstName} ${view.contact.lastName}`.toLowerCase())
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)))
  const first = paginate(latest, 1)
  const second = paginate(latest, 2)
  assert.deepEqual([first.start, first.end, first.total, first.pageCount], [1, 25, 30, 2])
  assert.deepEqual([second.start, second.end, second.items.length], [26, 30, 5])
  assert.equal(paginate(latest, 99).page, 2)
  assert.equal(paginate([], 1).start, 0)
  const all = [...first.items, ...second.items].map((view) => view.contact.key)
  assert.equal(new Set(all).size, 30)
})

test('opening any submission id opens that contact', () => {
  const contacts = groupLeadsByContact(dealerALeads)
  assert.equal(findContactForLead(contacts, 'aaaaaaaa-1111-4000-8000-000000000001')?.latest.id, alexLatestId)
  assert.equal(findContactForLead(contacts, 'missing'), null)
})

test('submission CSV keeps the old columns and rows, and adds contact columns at the end', () => {
  const contacts = groupLeadsByContact(dealerALeads)
  const rows = matchingSubmissions(filterLeadContacts(contacts, () => true))
  assert.equal(rows.length, dealerALeads.length)
  assert.deepEqual(rows.map((row) => row.lead.created_at), [...rows.map((row) => row.lead.created_at)].sort().reverse())
  const columns = leadSubmissionCsvColumns()
  assert.deepEqual(columns.map((column) => column.header), [
    'First Name', 'Last Name', 'Email', 'Phone', 'Address', 'City', 'State', 'ZIP', 'Lead Date', 'Date Entered',
    'Lead Status', 'Lead Source', 'Visualizer URL', 'Submission ID', 'Contact ID', 'Contact Submissions',
  ])
  const csv = buildCsv(rows.slice(0, 1), columns).split('\r\n')
  assert.equal(csv.length, 2)
  assert.match(csv[1], /"ALEX\.SAMPLE@NORTHWIND\.EXAMPLE".*"Contacted"|"ALEX\.SAMPLE@NORTHWIND\.EXAMPLE".*"New"/)
  assert.match(csv[1], /"aaaaaaaa-1111-4000-8000-000000000001","3"$/)
  assert.equal(leadSubmissionCsvColumns(() => 'Northwind')[0].header, 'Lead Owner')
})

test('contact CSV has one row per contact', () => {
  const views = filterLeadContacts(groupLeadsByContact(syntheticLeads), () => true)
  const csv = buildCsv(views, leadContactCsvColumns(() => 'Dealer')).split('\r\n')
  assert.equal(csv.length, 1 + 33)
  assert.match(csv[0], /"Contact ID","Lead Owner","First Name"/)
})

test('only Door Builder asset paths become images, and links must be web links', () => {
  const base = 'https://www.hgidoorbuilder.com'
  assert.equal(doorBuilderAssetUrl('/assets/doors/3LT.png', base), 'https://www.hgidoorbuilder.com/assets/doors/3LT.png')
  assert.equal(doorBuilderAssetUrl('/assets/../secret', base), null)
  assert.equal(doorBuilderAssetUrl('https://evil.example/assets/x.png', base), null)
  assert.equal(doorBuilderAssetUrl('javascript:alert(1)', base), null)
  assert.equal(doorBuilderAssetUrl('cards/x.webp', base), null)
  assert.equal(safeHttpUrl('javascript:alert(1)'), null)
  assert.equal(safeHttpUrl(' https://www.hgidoorbuilder.com/a '), 'https://www.hgidoorbuilder.com/a')
  const images = leadConfigurationImages(syntheticLeads[0].door_configuration, base)
  assert.deepEqual(images.map((image) => image.label), ['Door style', 'Finish', 'Glass', 'Door swing'])
  assert.deepEqual(leadConfigurationImages(null, base), [])
})

test('the grouped views read leads the same way as before: no new queries or writes', () => {
  const hook = readFileSync('src/hooks/useLeads.ts', 'utf8')
  assert.match(hook, /\.eq\('dealer_id', dealerId\)/)
  for (const path of [
    'src/pages/LeadsPage.tsx',
    'src/pages/AdminLeadsPage.tsx',
    'src/components/LeadContactHistory.tsx',
    'src/components/LeadContactTable.tsx',
    'src/components/LeadSubmissionDetails.tsx',
    'src/utils/leadContacts.ts',
    'src/utils/leadContactCsv.ts',
    'src/utils/leadAssets.ts',
    'src/utils/leadConfiguration.ts',
    'src/components/LeadRowLimitNote.tsx',
    'src/pages/DashboardPage.tsx',
    'src/pages/AdminDashboardPage.tsx',
  ]) {
    const source = readFileSync(path, 'utf8')
    assert.doesNotMatch(source, /supabase|\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(|fetch\(/, path)
  }
  const page = readFileSync('src/pages/LeadsPage.tsx', 'utf8')
  assert.match(page, /groupLeadsByContact\(leads\.filter\(\(lead\) => sameDealer\(lead\.dealer_id, dealerId\)\)\)/)
})

// Fixed "now" for the reporting periods: Nov 28, 2026. Month start is Nov 1 (local time),
// and the 30-day window starts Oct 29.
const reportingNow = new Date('2026-11-28T20:00:00.000Z')

test('dealer dashboard counts contacts and submissions with the same grouping as Leads', () => {
  const metrics = leadContactMetrics(groupLeadsByContact(dealerALeads), reportingNow)
  assert.equal(metrics.totalContacts, 30)
  assert.equal(metrics.totalSubmissions, dealerALeads.length)
  assert.equal(metrics.totalSubmissions, 33)
  // New contacts: FIRST submission inside the period. Alex's 3 submissions are one new contact.
  assert.equal(metrics.newContactsThisMonth, 6)
  assert.equal(metrics.newContactsLast30Days, 8)
  assert.equal(metrics.submissionsThisMonth, 9)
  assert.equal(metrics.submissionsLast30Days, 11)
  assert.equal(metrics.submissionsMarkedNew, 30)
})

test('a returning contact is not new again, and admin totals keep dealerships apart', () => {
  const returning = dealerALeads.filter((lead) => lead.email.toLowerCase().includes('alex.sample'))
  const lateOnly = leadContactMetrics(groupLeadsByContact(returning), new Date('2026-12-20T12:00:00.000Z'))
  assert.equal(lateOnly.newContactsThisMonth, 0, 'first submission was in November')
  const admin = leadContactMetrics(groupLeadsByContact(syntheticLeads), reportingNow)
  assert.deepEqual(
    [admin.totalContacts, admin.totalSubmissions, admin.newContactsThisMonth, admin.newContactsLast30Days, admin.submissionsMarkedNew],
    [33, 38, 9, 11, 34],
  )
})

test('totals are flagged as possibly incomplete only at the per-request row limit', () => {
  assert.equal(LEAD_QUERY_ROW_LIMIT, 1000)
  assert.equal(leadTotalsMayBeIncomplete(999), false)
  assert.equal(leadTotalsMayBeIncomplete(1000), true)
})
