import { useCallback, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { LeadContactHistory } from '../components/LeadContactHistory'
import { LeadContactTable } from '../components/LeadContactTable'
import { LeadRowLimitNote } from '../components/LeadRowLimitNote'
import type { AdminDataState, AdminLead } from '../types/admin'
import { dateStamp, exportCsv } from '../utils/csvExport'
import { dealerFilterFromParam } from '../utils/dealerDirectory'
import { leadContactCsvColumns, leadSubmissionCsvColumns } from '../utils/leadContactCsv'
import {
  filterLeadContacts,
  findContactForLead,
  groupLeadsByContact,
  leadContactSortOptions,
  matchingSubmissions,
  normalizeLeadStatus,
  sameEmailElsewhere,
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

function getLeadOwner(lead: AdminLead, dealerNames: Map<string, string>) {
  return lead.dealer_id === null ? 'HGI' : dealerNames.get(lead.dealer_id) ?? 'Unknown Dealer'
}

type AdminLeadsPageProps = AdminDataState & {
  // Called when a submission is shown expanded, so its lead notification can be marked read.
  onSubmissionViewed?: (leadId: string) => void
}

export function AdminLeadsPage({ dealers, leads, isLoading, error, leadsIncomplete, onSubmissionViewed }: AdminLeadsPageProps) {
  const navigate = useNavigate()
  const { leadId } = useParams()
  const [search, setSearch] = useState('')
  // A dealer's page can open this list already filtered to that dealer (?dealer=<id>).
  const [searchParams] = useSearchParams()
  const [dealerFilter, setDealerId] = useState(() => dealerFilterFromParam(searchParams.get('dealer')))
  // An id that is not a known dealer falls back to all dealers once the dealers have loaded.
  const dealerId = dealerFilter === 'all' || dealerFilter === 'hgi' || isLoading || dealers.some((dealer) => dealer.id === dealerFilter)
    ? dealerFilter
    : 'all'
  const [status, setStatus] = useState('All')
  const [sort, setSort] = useState<LeadContactSort>('latest')
  const [page, setPage] = useState(1)

  const dealerNames = useMemo(
    () => new Map(dealers.map((dealer) => [dealer.id, dealer.company_name])),
    [dealers],
  )
  const dealerNameFor = useCallback((lead: AdminLead) => getLeadOwner(lead, dealerNames), [dealerNames])
  // HGI admins see every dealership, but a contact is still one person at one dealership:
  // the same email at two dealerships is two contacts, each labelled with its dealer.
  const contacts = useMemo(() => groupLeadsByContact(leads), [leads])
  const selectedLead = leadId ? leads.find((lead) => lead.id === leadId) ?? null : null
  const selectedContact = selectedLead ? findContactForLead(contacts, selectedLead.id) : null

  function openContact(contact: LeadContact) {
    navigate(`/admin/leads/${contact.latest.id}`)
  }

  const closeLead = useCallback(() => {
    navigate('/admin/leads')
  }, [navigate])

  const filtersActive = Boolean(search.trim()) || dealerId !== 'all' || status !== 'All'
  const filteredContacts = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase()
    const normalizedFilter = normalizeLeadStatus(status)
    const matches = (lead: AdminLead) => {
      const dealerName = getLeadOwner(lead, dealerNames)
      const matchesSearch =
        !normalizedSearch ||
        [
          lead.first_name,
          lead.last_name,
          `${lead.first_name} ${lead.last_name}`,
          dealerName,
          lead.email,
          lead.phone,
          lead.zip,
        ]
          .filter(Boolean)
          .some((value) => value?.toLowerCase().includes(normalizedSearch))
      const matchesDealer =
        dealerId === 'all' ||
        (dealerId === 'hgi' ? lead.dealer_id === null : lead.dealer_id === dealerId)
      const matchesStatus =
        status === 'All' || normalizeLeadStatus(lead.status) === normalizedFilter

      return matchesSearch && matchesDealer && matchesStatus
    }
    return sortLeadContacts(filterLeadContacts(contacts, matches), sort)
  }, [contacts, dealerId, dealerNames, search, sort, status])
  const matchingIds = useMemo(
    () => new Set(filteredContacts.flatMap((view) => view.matching.map((lead) => lead.id))),
    [filteredContacts],
  )
  const related = useMemo(
    () => selectedContact
      ? sameEmailElsewhere(contacts, selectedContact).map((contact) => ({ contact, dealerName: dealerNameFor(contact.latest) }))
      : [],
    [contacts, dealerNameFor, selectedContact],
  )

  const exportColumns = useMemo(() => leadSubmissionCsvColumns(dealerNameFor), [dealerNameFor])
  const contactExportColumns = useMemo(() => leadContactCsvColumns(dealerNameFor), [dealerNameFor])
  const exportDisabled = isLoading || Boolean(error) || filteredContacts.length === 0

  return (
    <div className="page-content">
      <header className="page-header admin-page-header">
        <p className="eyebrow">Home Guard</p>
        <PageTitleRow><h1>All Leads</h1></PageTitleRow>
        <p>View customer inquiries submitted directly to HGI or through a dealer. Each row is one contact at one dealership; open it to see every submission.</p>
      </header>

      <section className="content-card leads-card">
        <div className="lead-filters lead-filters--admin lead-filters--contacts">
          <div className="filter-field filter-field--search">
            <label htmlFor="admin-lead-search">Search leads</label>
            <input
              id="admin-lead-search"
              type="search"
              placeholder="Name, dealer, email, phone, or ZIP"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
            />
          </div>
          <div className="filter-field">
            <label htmlFor="admin-lead-dealer">Dealer</label>
            <select
              id="admin-lead-dealer"
              value={dealerId}
              onChange={(event) => {
                setDealerId(event.target.value)
                setPage(1)
              }}
            >
              <option value="all">All Dealers</option>
              <option value="hgi">HGI</option>
              {dealers.map((dealer) => (
                <option key={dealer.id} value={dealer.id}>{dealer.company_name}</option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="admin-lead-status">Status</label>
            <select
              id="admin-lead-status"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value)
                setPage(1)
              }}
            >
              {statusOptions.map((option) => <option key={option}>{option}</option>)}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="admin-lead-sort">Sort</label>
            <select
              id="admin-lead-sort"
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
              onClick={() => exportCsv(`home-guard-leads-${dateStamp()}.csv`, matchingSubmissions(filteredContacts), exportColumns)}
            >
              Export Submissions
            </button>
            <button
              className="button button--outline"
              type="button"
              disabled={exportDisabled}
              title="One row per contact, however many submissions they sent"
              onClick={() => exportCsv(`home-guard-lead-contacts-${dateStamp()}.csv`, filteredContacts, contactExportColumns)}
            >
              Export Contacts
            </button>
          </div>
        </div>

        {isLoading && <div className="data-state">Loading all leads...</div>}
        {!isLoading && error && <div className="data-state data-state--error" role="alert">{error}</div>}
        {!isLoading && !error && filteredContacts.length === 0 && (
          <div className="data-state">
            {leads.length === 0 ? 'No leads yet.' : 'No leads match your filters.'}
          </div>
        )}
        {!isLoading && !error && <LeadRowLimitNote incomplete={leadsIncomplete} />}
        {!isLoading && !error && filteredContacts.length > 0 && (
          <LeadContactTable
            views={filteredContacts}
            page={page}
            onPageChange={setPage}
            filtersActive={filtersActive}
            showDealer
            dealerNameFor={dealerNameFor}
            onOpen={openContact}
          />
        )}
      </section>
      {leadId && !isLoading && !selectedLead && (
        <div className="portal-alert" role="alert">
          {error
            ? 'This lead could not be opened because the lead list failed to load.'
            : 'This lead could not be found, or you do not have access to it.'}
        </div>
      )}
      {selectedContact && selectedLead && (
        <LeadContactHistory
          key={`${selectedContact.key}|${selectedLead.id}`}
          contact={selectedContact}
          focusLeadId={selectedLead.id}
          dealerNameFor={dealerNameFor}
          showDealer
          matchingIds={filtersActive ? matchingIds : undefined}
          related={related}
          onOpenRelated={openContact}
          onClose={closeLead}
          onSubmissionViewed={onSubmissionViewed}
        />
      )}
    </div>
  )
}
