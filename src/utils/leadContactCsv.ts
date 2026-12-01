import type { Lead } from '../types/lead.ts'
import type { CsvColumn } from './csvExport.ts'
import { formatCsvTimestamp } from './dateTime.ts'
import { formatLeadStatus, type LeadContact, type LeadContactView } from './leadContacts.ts'

export type LeadSubmissionRow = { lead: Lead; contact: LeadContact }

// One row per submission. These are the columns the Leads export has always had, in the
// same order, with the contact columns added at the end so existing imports keep working.
export function leadSubmissionCsvColumns(leadOwner?: (lead: Lead) => string): CsvColumn<LeadSubmissionRow>[] {
  return [
    ...(leadOwner ? [{ header: 'Lead Owner', value: ({ lead }: LeadSubmissionRow) => leadOwner(lead) }] : []),
    { header: 'First Name', value: ({ lead }) => lead.first_name },
    { header: 'Last Name', value: ({ lead }) => lead.last_name },
    { header: 'Email', value: ({ lead }) => lead.email },
    { header: 'Phone', value: ({ lead }) => lead.phone },
    { header: 'Address', value: ({ lead }) => lead.address },
    { header: 'City', value: ({ lead }) => lead.city },
    { header: 'State', value: ({ lead }) => lead.state },
    { header: 'ZIP', value: ({ lead }) => lead.zip },
    { header: 'Lead Date', value: ({ lead }) => lead.created_at.slice(0, 10) },
    { header: 'Date Entered', value: ({ lead }) => formatCsvTimestamp(lead.created_at) },
    { header: 'Lead Status', value: ({ lead }) => formatLeadStatus(lead.status) },
    { header: 'Lead Source', value: ({ lead }) => lead.source },
    { header: 'Visualizer URL', value: ({ lead }) => lead.visualizer_url },
    { header: 'Submission ID', value: ({ lead }) => lead.submission_id },
    { header: 'Contact ID', value: ({ contact }) => contact.contactId },
    { header: 'Contact Submissions', value: ({ contact }) => String(contact.submissions.length) },
  ]
}

// One row per contact, for a de-duplicated contact list.
export function leadContactCsvColumns(leadOwner?: (lead: Lead) => string): CsvColumn<LeadContactView>[] {
  return [
    { header: 'Contact ID', value: ({ contact }) => contact.contactId },
    ...(leadOwner ? [{ header: 'Lead Owner', value: ({ contact }: LeadContactView) => leadOwner(contact.latest) }] : []),
    { header: 'First Name', value: ({ contact }) => contact.firstName },
    { header: 'Last Name', value: ({ contact }) => contact.lastName },
    { header: 'Email', value: ({ contact }) => contact.email },
    { header: 'Phone', value: ({ contact }) => contact.phone },
    { header: 'City', value: ({ contact }) => contact.city },
    { header: 'State', value: ({ contact }) => contact.state },
    { header: 'ZIP', value: ({ contact }) => contact.zip },
    { header: 'Submissions', value: ({ contact }) => String(contact.submissions.length) },
    { header: 'Matching Submissions', value: ({ matching }) => String(matching.length) },
    { header: 'First Submission', value: ({ contact }) => formatCsvTimestamp(contact.firstSubmittedAt) },
    { header: 'Latest Submission', value: ({ contact }) => formatCsvTimestamp(contact.latestSubmittedAt) },
    { header: 'Latest Status', value: ({ contact }) => formatLeadStatus(contact.latest.status) },
    { header: 'All Statuses', value: ({ contact }) => contact.statuses.map(formatLeadStatus).join('; ') },
    { header: 'Latest Lead Source', value: ({ contact }) => contact.latest.source },
    { header: 'Latest Visualizer URL', value: ({ contact }) => contact.latest.visualizer_url },
    { header: 'Grouped By', value: ({ contact }) => contact.matchedBy === 'email' ? 'Email' : contact.matchedBy === 'phone-name' ? 'Phone and name' : 'Single submission' },
  ]
}
