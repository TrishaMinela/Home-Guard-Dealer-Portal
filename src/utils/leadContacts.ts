import type { Lead } from '../types/lead.ts'

// Groups Door Builder submissions (rows in public.leads) into contacts for display only.
// Nothing here writes, merges or deletes lead records: every submission keeps its own
// row, ID and status, and a contact is just a view over the submissions that share a key.
//
// Contact key, always scoped to one dealership (a null dealer_id is its own "HGI" scope):
// 1. Email: trimmed and lowercased. The usual case.
// 2. No email: the same 10-digit phone number AND the same full name. Both must match,
//    so two different people who share a household phone are kept apart unless they
//    also typed the same name.
// 3. Otherwise the submission is its own contact. We never guess.
// An email-less submission is not folded into an email contact, even when the phone and
// name match, so a contact's email address always belongs to every submission in it.

export const HGI_SCOPE = 'hgi'

export type LeadContactMatch = 'email' | 'phone-name' | 'single'

export type LeadContact = {
  key: string
  contactId: string
  scope: string
  dealerId: string | null
  matchedBy: LeadContactMatch
  submissions: Lead[]
  latest: Lead
  firstName: string
  lastName: string
  email: string
  phone: string
  city: string
  state: string
  zip: string
  latestSubmittedAt: string
  firstSubmittedAt: string
  statuses: string[]
  otherNames: string[]
}

export type LeadContactView = {
  contact: LeadContact
  matching: Lead[]
}

export type LeadContactSort = 'latest' | 'oldest' | 'name' | 'submissions'

export const leadContactSortOptions: Array<{ value: LeadContactSort; label: string }> = [
  { value: 'latest', label: 'Latest submission first' },
  { value: 'oldest', label: 'Oldest submission first' },
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'submissions', label: 'Most submissions' },
]

export const LEAD_CONTACTS_PAGE_SIZE = 25

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase()
}

export function normalizePhone(phone: string | null | undefined): string {
  let digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1)
  return digits.length === 10 ? digits : ''
}

export function normalizeName(firstName: string | null | undefined, lastName: string | null | undefined): string {
  return `${firstName ?? ''} ${lastName ?? ''}`.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function dealerScope(dealerId: string | null | undefined): string {
  const normalized = (dealerId ?? '').trim().toLowerCase()
  return normalized || HGI_SCOPE
}

export function normalizeLeadStatus(status: string | null | undefined): string {
  return (status ?? '').trim().toLowerCase().replaceAll('_', ' ')
}

export function formatLeadStatus(status: string | null | undefined): string {
  return normalizeLeadStatus(status).replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function contactKeyFor(lead: Pick<Lead, 'id' | 'dealer_id' | 'email' | 'phone' | 'first_name' | 'last_name'>): {
  key: string
  matchedBy: LeadContactMatch
} {
  const scope = dealerScope(lead.dealer_id)
  const email = normalizeEmail(lead.email)
  if (email) return { key: `${scope}|email:${email}`, matchedBy: 'email' }
  const phone = normalizePhone(lead.phone)
  const name = normalizeName(lead.first_name, lead.last_name)
  if (phone && name) return { key: `${scope}|phone-name:${phone}|${name}`, matchedBy: 'phone-name' }
  return { key: `${scope}|lead:${lead.id}`, matchedBy: 'single' }
}

function timeOf(lead: Pick<Lead, 'created_at'>): number {
  const value = Date.parse(lead.created_at)
  return Number.isNaN(value) ? 0 : value
}

export function newestFirst(left: Lead, right: Lead): number {
  return timeOf(right) - timeOf(left) || right.id.localeCompare(left.id)
}

function firstFilled(submissions: Lead[], read: (lead: Lead) => string | null | undefined): string {
  for (const lead of submissions) {
    const value = read(lead)?.trim()
    if (value) return value
  }
  return ''
}

function buildContact(key: string, matchedBy: LeadContactMatch, unsorted: Lead[]): LeadContact {
  const submissions = [...unsorted].sort(newestFirst)
  const latest = submissions[0]
  const earliest = submissions[submissions.length - 1]
  const displayName = normalizeName(latest.first_name, latest.last_name)
  const otherNames: string[] = []
  const seenNames = new Set([displayName])
  for (const lead of submissions) {
    const name = normalizeName(lead.first_name, lead.last_name)
    if (!name || seenNames.has(name)) continue
    seenNames.add(name)
    otherNames.push(`${lead.first_name} ${lead.last_name}`.trim().replace(/\s+/g, ' '))
  }
  const statuses: string[] = []
  for (const lead of submissions) {
    const status = normalizeLeadStatus(lead.status)
    if (status && !statuses.includes(status)) statuses.push(status)
  }
  return {
    key,
    contactId: earliest.id,
    scope: dealerScope(latest.dealer_id),
    dealerId: latest.dealer_id,
    matchedBy,
    submissions,
    latest,
    firstName: latest.first_name?.trim() ?? '',
    lastName: latest.last_name?.trim() ?? '',
    email: firstFilled(submissions, (lead) => lead.email),
    phone: firstFilled(submissions, (lead) => lead.phone),
    city: firstFilled(submissions, (lead) => lead.city),
    state: firstFilled(submissions, (lead) => lead.state),
    zip: firstFilled(submissions, (lead) => lead.zip),
    latestSubmittedAt: latest.created_at,
    firstSubmittedAt: earliest.created_at,
    statuses,
    otherNames,
  }
}

export function groupLeadsByContact(leads: readonly Lead[]): LeadContact[] {
  const groups = new Map<string, { matchedBy: LeadContactMatch; leads: Lead[] }>()
  const seenIds = new Set<string>()
  for (const lead of leads) {
    if (seenIds.has(lead.id)) continue
    seenIds.add(lead.id)
    const { key, matchedBy } = contactKeyFor(lead)
    const group = groups.get(key)
    if (group) group.leads.push(lead)
    else groups.set(key, { matchedBy, leads: [lead] })
  }
  return sortLeadContacts(
    [...groups.entries()].map(([key, group]) => buildContact(key, group.matchedBy, group.leads)),
    'latest',
  )
}

export function contactDisplayName(contact: Pick<LeadContact, 'firstName' | 'lastName'>): string {
  return `${contact.firstName} ${contact.lastName}`.trim() || 'Unnamed contact'
}

export function filterLeadContacts(
  contacts: readonly LeadContact[],
  matchesSubmission: (lead: Lead) => boolean,
): LeadContactView[] {
  const views: LeadContactView[] = []
  for (const contact of contacts) {
    const matching = contact.submissions.filter(matchesSubmission)
    if (matching.length) views.push({ contact, matching })
  }
  return views
}

function byLatest(left: LeadContact, right: LeadContact): number {
  return newestFirst(left.latest, right.latest) || left.key.localeCompare(right.key)
}

export function sortLeadContacts<T extends LeadContact | LeadContactView>(items: readonly T[], sort: LeadContactSort): T[] {
  const contactOf = (item: T): LeadContact => ('contact' in item ? item.contact : item)
  const compare = (left: T, right: T): number => {
    const a = contactOf(left)
    const b = contactOf(right)
    if (sort === 'oldest') return byLatest(b, a)
    if (sort === 'name') {
      return contactDisplayName(a).localeCompare(contactDisplayName(b), undefined, { sensitivity: 'base' })
        || a.email.localeCompare(b.email)
        || byLatest(a, b)
    }
    if (sort === 'submissions') return b.submissions.length - a.submissions.length || byLatest(a, b)
    return byLatest(a, b)
  }
  return [...items].sort(compare)
}

export type LeadContactPage<T> = {
  items: T[]
  page: number
  pageCount: number
  start: number
  end: number
  total: number
}

export function paginate<T>(items: readonly T[], page: number, pageSize = LEAD_CONTACTS_PAGE_SIZE): LeadContactPage<T> {
  const total = items.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount)
  const startIndex = (current - 1) * pageSize
  const pageItems = items.slice(startIndex, startIndex + pageSize)
  return {
    items: pageItems,
    page: current,
    pageCount,
    start: total ? startIndex + 1 : 0,
    end: startIndex + pageItems.length,
    total,
  }
}

// "Recent Contacts": the people with the newest activity, one row per person (never one
// row per submission), ordered by each contact's latest submission.
export function recentContacts(contacts: readonly LeadContact[], count: number): LeadContact[] {
  return sortLeadContacts(contacts, 'latest').slice(0, count)
}

// "Leads by status" for contacts: each contact counts once, under the status of its latest
// submission, so the counts add up to the number of contacts. Most first.
export function contactsByLatestStatus(contacts: readonly LeadContact[]): Array<[string, number]> {
  const byStatus = new Map<string, number>()
  for (const contact of contacts) {
    const key = normalizeLeadStatus(contact.latest.status) || 'unknown'
    byStatus.set(key, (byStatus.get(key) ?? 0) + 1)
  }
  return [...byStatus.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
}

export function findContactForLead(contacts: readonly LeadContact[], leadId: string | undefined): LeadContact | null {
  if (!leadId) return null
  return contacts.find((contact) => contact.submissions.some((lead) => lead.id === leadId)) ?? null
}

// Submissions in the matching contacts, newest first across all of them: the same rows,
// order and columns the per-submission CSV export has always produced.
export function matchingSubmissions(views: readonly LeadContactView[]): Array<{ lead: Lead; contact: LeadContact }> {
  return views
    .flatMap((view) => view.matching.map((lead) => ({ lead, contact: view.contact })))
    .sort((left, right) => newestFirst(left.lead, right.lead))
}

// For HGI admins only: the same email at other dealerships, which stays a separate contact.
export function sameEmailElsewhere(contacts: readonly LeadContact[], contact: LeadContact): LeadContact[] {
  if (contact.matchedBy !== 'email') return []
  const email = normalizeEmail(contact.email)
  return contacts.filter((other) => other.matchedBy === 'email' && other.scope !== contact.scope && normalizeEmail(other.email) === email)
}

export function contactMatchLabel(matchedBy: LeadContactMatch): string {
  if (matchedBy === 'email') return 'Grouped by email address'
  if (matchedBy === 'phone-name') return 'No email: grouped by matching phone number and name'
  return 'No email: shown on its own'
}

// The dashboards' reporting periods: the calendar month so far (browser time) and the
// rolling last 30 days, the same periods the dealer dashboard has always used.
export function leadReportingPeriods(now = new Date()) {
  return {
    monthStart: new Date(now.getFullYear(), now.getMonth(), 1),
    thirtyDaysAgo: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
  }
}

export type LeadContactMetrics = {
  totalContacts: number
  totalSubmissions: number
  newContactsThisMonth: number
  newContactsLast30Days: number
  submissionsThisMonth: number
  submissionsLast30Days: number
  submissionsMarkedNew: number
  monthStart: Date
  thirtyDaysAgo: Date
}

// A contact is "new" in a period when its FIRST submission falls in that period, so a
// returning customer's later submissions count as submissions but not as a new contact.
export function leadContactMetrics(contacts: readonly LeadContact[], now = new Date()): LeadContactMetrics {
  const { monthStart, thirtyDaysAgo } = leadReportingPeriods(now)
  const since = (value: string, start: Date) => new Date(value) >= start
  const submissions = contacts.flatMap((contact) => contact.submissions)
  return {
    totalContacts: contacts.length,
    totalSubmissions: submissions.length,
    newContactsThisMonth: contacts.filter((contact) => since(contact.firstSubmittedAt, monthStart)).length,
    newContactsLast30Days: contacts.filter((contact) => since(contact.firstSubmittedAt, thirtyDaysAgo)).length,
    submissionsThisMonth: submissions.filter((lead) => since(lead.created_at, monthStart)).length,
    submissionsLast30Days: submissions.filter((lead) => since(lead.created_at, thirtyDaysAgo)).length,
    submissionsMarkedNew: submissions.filter((lead) => normalizeLeadStatus(lead.status) === 'new').length,
    monthStart,
    thirtyDaysAgo,
  }
}

/** Submissions per dealer in the last `days` days, most first. HGI direct leads are not a dealer and are left out. */
export function submissionsByDealerSince(leads: readonly Lead[], days = 30, now = new Date()): Array<[string, number]> {
  const since = now.getTime() - days * 86_400_000
  const byDealer = new Map<string, number>()
  for (const lead of leads) {
    if (!lead.dealer_id || Date.parse(lead.created_at) < since) continue
    byDealer.set(lead.dealer_id, (byDealer.get(lead.dealer_id) ?? 0) + 1)
  }
  return [...byDealer.entries()].sort((left, right) => right[1] - left[1])
}
