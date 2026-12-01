// Golden parity: the proposed SQL functions vs the portal's TypeScript grouping, filtering,
// sorting and metrics (src/utils/leadContacts.ts). Synthetic data from a disposable local DB.
// Usage: node --experimental-strip-types parity.ts <portal dir> <input.json>
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const [portal, input] = process.argv.slice(2)
const lc = await import(pathToFileURL(`${portal}/src/utils/leadContacts.ts`).href)
type Scenario = { name: string; dealerId: string | null; hgiOnly: boolean; search: string | null; status: string | null; sort: string; searchDealerNames: boolean; rows: Array<Record<string, unknown>> }
const data = JSON.parse(readFileSync(input, 'utf8')) as { leads: Array<Record<string, unknown>>; dealers: Record<string, string>; scenarios: Scenario[]; metrics: Array<{ dealerId: string | null; monthStart: string; since: string; now: string; sql: Record<string, number> }> }
let failures = 0
const fail = (message: string) => { failures += 1; if (failures <= 20) console.log('MISMATCH ' + message) }

for (const scenario of data.scenarios) {
  const scoped = data.leads.filter((lead) => (scenario.dealerId === null || lead.dealer_id === scenario.dealerId) && (!scenario.hgiOnly || lead.dealer_id === null))
  const contacts = lc.groupLeadsByContact(scoped)
  const term = (scenario.search ?? '').trim().toLowerCase()
  const wanted = scenario.status && scenario.status !== 'All' ? lc.normalizeLeadStatus(scenario.status) : null
  const owner = (lead: Record<string, unknown>) => lead.dealer_id === null ? 'HGI' : data.dealers[String(lead.dealer_id)] ?? 'Unknown Dealer'
  const matches = (lead: Record<string, unknown>) => {
    const values = [lead.first_name, lead.last_name, `${lead.first_name} ${lead.last_name}`, ...(scenario.searchDealerNames ? [owner(lead)] : []), lead.email, lead.phone, lead.zip]
    const okSearch = !term || values.filter(Boolean).some((value) => String(value).toLowerCase().includes(term))
    return okSearch && (!wanted || lc.normalizeLeadStatus(lead.status) === wanted)
  }
  const views = lc.sortLeadContacts(lc.filterLeadContacts(contacts, matches), scenario.sort)
  const expected = views.map((view: any) => [view.contact.key, view.contact.contactId, view.contact.latest.id, view.contact.submissions.length, view.matching.length, view.contact.email, view.contact.phone, view.contact.firstName, view.contact.lastName, view.contact.matchedBy].join('~'))
  const actual = scenario.rows.map((row) => [row.contact_key, row.contact_id, row.latest_id, row.submission_count, row.matching_count, row.email, row.phone, row.first_name, row.last_name, row.matched_by].join('~'))
  if (expected.length !== actual.length) fail(`${scenario.name}: ${expected.length} contacts in TS, ${actual.length} in SQL`)
  const firstDiff = expected.findIndex((value: string, index: number) => value !== actual[index])
  if (firstDiff >= 0) fail(`${scenario.name}: first difference at #${firstDiff}: TS ${expected[firstDiff]} | SQL ${actual[firstDiff]}`)
  const totalMatching = views.reduce((sum: number, view: any) => sum + view.matching.length, 0)
  if (!(scenario as { noTotals?: boolean }).noTotals && scenario.rows.length && Number(scenario.rows[0].total_matching_submissions) !== totalMatching) fail(`${scenario.name}: matching submissions TS ${totalMatching} SQL ${scenario.rows[0].total_matching_submissions}`)
}
for (const metric of data.metrics) {
  const scoped = data.leads.filter((lead) => metric.dealerId === null || lead.dealer_id === metric.dealerId)
  const ts = lc.leadContactMetrics(lc.groupLeadsByContact(scoped), new Date(metric.now))
  const pairs: Array<[string, number]> = [['total_contacts', ts.totalContacts], ['total_submissions', ts.totalSubmissions], ['new_contacts_this_month', ts.newContactsThisMonth], ['new_contacts_last_30_days', ts.newContactsLast30Days], ['submissions_this_month', ts.submissionsThisMonth], ['submissions_last_30_days', ts.submissionsLast30Days], ['submissions_marked_new', ts.submissionsMarkedNew]]
  for (const [key, value] of pairs) if (Number(metric.sql[key]) !== value) fail(`metrics ${metric.dealerId ?? 'all'} ${key}: TS ${value} SQL ${metric.sql[key]}`)
}
console.log(JSON.stringify({ scenarios: data.scenarios.length, metrics: data.metrics.length, failures }))
process.exit(failures ? 1 : 0)
