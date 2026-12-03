import { useCallback, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { LeadContactHistory } from '../components/LeadContactHistory'
import { LeadContactTable } from '../components/LeadContactTable'
import { LeadRowLimitNote } from '../components/LeadRowLimitNote'
import type { Lead, LeadDataState } from '../types/lead'
import { sameDealer, visibleLead } from '../utils/dealerResourceAccess'
import { dateStamp, exportCsv } from '../utils/csvExport'
import { leadContactCsvColumns, leadSubmissionCsvColumns } from '../utils/leadContactCsv'
import {
  filterLeadContacts,
  findContactForLead,
  groupLeadsByContact,
  leadContactSortOptions,
  matchingSubmissions,
  normalizeLeadStatus,
  sortLeadContacts,
  type LeadContact,
  type LeadContactSort,
} from '../utils/leadContacts'
import { PageTitleRow } from '../components/ui'

const statusOptions = [
  'All',
  'New',
  'Contacted',
  'Appointment Scheduled',
  'Quoted',
  'Sold',
  'Lost',
]

const dealerExportColumns = leadSubmissionCsvColumns()
const dealerContactExportColumns = leadContactCsvColumns()

type LeadsPageProps = LeadDataState & { dealerId: string; dealerSlug: string; dealerName: string }

export function LeadsPage({ leads, isLoading, error, incomplete, dealerId, dealerSlug, dealerName }: LeadsPageProps) {
  const navigate = useNavigate()
  const { leadId } = useParams()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('All')
  const [sort, setSort] = useState<LeadContactSort>('latest')
  const [page, setPage] = useState(1)
  const selectedLead = visibleLead(leads, dealerId, leadId)
  const leadUnavailable = Boolean(leadId) && !isLoading && !selectedLead

  // Contacts are only ever built from this dealership's own submissions, so one
  // contact can never contain another dealership's lead.
  const contacts = useMemo(
    () => groupLeadsByContact(leads.filter((lead) => sameDealer(lead.dealer_id, dealerId))),
    [dealerId, leads],
  )
  const selectedContact = selectedLead ? findContactForLead(contacts, selectedLead.id) : null

  function openContact(contact: LeadContact) {
    navigate(`/leads/${contact.latest.id}`)
  }

  const closeLead = useCallback(() => {
    navigate('/leads')
  }, [navigate])

  const filtersActive = Boolean(search.trim()) || status !== 'All'
  const filteredContacts = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase()
    const normalizedFilter = normalizeLeadStatus(status)
    const matches = (lead: Lead) => {
      const matchesSearch =
        !normalizedSearch ||
        [lead.first_name, lead.last_name, `${lead.first_name} ${lead.last_name}`, lead.email, lead.phone, lead.zip]
          .filter(Boolean)
          .some((value) => value?.toLowerCase().includes(normalizedSearch))
      const matchesStatus =
        status === 'All' || normalizeLeadStatus(lead.status) === normalizedFilter
      return matchesSearch && matchesStatus
    }
    return sortLeadContacts(filterLeadContacts(contacts, matches), sort)
  }, [contacts, search, sort, status])
  const matchingIds = useMemo(
    () => new Set(filteredContacts.flatMap((view) => view.matching.map((lead) => lead.id))),
    [filteredContacts],
  )
  const dealerNameFor = useCallback(() => dealerName, [dealerName])
  const exportDisabled = isLoading || Boolean(error) || filteredContacts.length === 0

  return (
    <div className="page-content">
      <header className="page-header">
        <PageTitleRow><h1>Leads</h1></PageTitleRow>
        <p>View customer inquiries connected to your dealership. Each row is one contact; open it to see every submission.</p>
      </header>

      <section className="content-card leads-card">
        <div className="lead-filters lead-filters--contacts">
          <div className="filter-field filter-field--search">
            <label htmlFor="lead-search">Search leads</label>
            <input
              id="lead-search"
              type="search"
              placeholder="Name, email, phone, or ZIP"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
            />
          </div>
          <div className="filter-field">
            <label htmlFor="lead-status">Status</label>
            <select
              id="lead-status"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value)
                setPage(1)
              }}
            >
              {statusOptions.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="lead-sort">Sort</label>
            <select
              id="lead-sort"
              value={sort}
              onChange={(event) => {
                setSort(event.target.value as LeadContactSort)
                setPage(1)
              }}
            >
              {leadContactSortOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
          <div className="lead-filters__action lead-filters__action--exports">
            <button
              className="button button--outline"
              type="button"
              disabled={exportDisabled}
              title="One row per Door Builder submission, including repeat submissions from the same contact"
              onClick={() => exportCsv(`${dealerSlug}-leads-${dateStamp()}.csv`, matchingSubmissions(filteredContacts), dealerExportColumns)}
            >
              Export Submissions
            </button>
            <button
              className="button button--outline"
              type="button"
              disabled={exportDisabled}
              title="One row per contact, however many submissions they sent"
              onClick={() => exportCsv(`${dealerSlug}-lead-contacts-${dateStamp()}.csv`, filteredContacts, dealerContactExportColumns)}
            >
              Export Contacts
            </button>
          </div>
        </div>

        {isLoading && <div className="data-state">Loading leads...</div>}
        {!isLoading && error && (
          <div className="data-state data-state--error" role="alert">
            {error}
          </div>
        )}
        {leadUnavailable && (
          <div className="portal-alert" role="alert">
            {error
              ? 'This lead could not be opened because the lead list failed to load.'
              : 'This lead could not be found, or you do not have access to it.'}
          </div>
        )}
        {!isLoading && !error && filteredContacts.length === 0 && (
          <div className="data-state">
            {contacts.length === 0 ? 'No leads yet.' : 'No leads match your filters.'}
          </div>
        )}
        {!isLoading && !error && <LeadRowLimitNote incomplete={incomplete} />}
        {!isLoading && !error && filteredContacts.length > 0 && (
          <LeadContactTable
            views={filteredContacts}
            page={page}
            onPageChange={setPage}
            filtersActive={filtersActive}
            showDealer={false}
            dealerNameFor={dealerNameFor}
            onOpen={openContact}
          />
        )}
      </section>
      {selectedContact && selectedLead && (
        <LeadContactHistory
          key={`${selectedContact.key}|${selectedLead.id}`}
          contact={selectedContact}
          focusLeadId={selectedLead.id}
          dealerNameFor={dealerNameFor}
          showDealer={false}
          matchingIds={filtersActive ? matchingIds : undefined}
          onClose={closeLead}
        />
      )}
    </div>
  )
}
