import type { Lead } from '../types/lead'
import { formatPortalDateTime } from '../utils/dateTime'
import {
  contactDisplayName,
  formatLeadStatus,
  paginate,
  type LeadContact,
  type LeadContactView,
} from '../utils/leadContacts'
import { LeadStatusBadge } from './LeadContactHistory'
import '../styles/leadContacts.css'

type LeadContactTableProps = {
  views: LeadContactView[]
  page: number
  onPageChange: (page: number) => void
  filtersActive: boolean
  showDealer: boolean
  dealerNameFor: (lead: Lead) => string
  onOpen: (contact: LeadContact) => void
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}

export function LeadContactTable({ views, page, onPageChange, filtersActive, showDealer, dealerNameFor, onOpen }: LeadContactTableProps) {
  const current = paginate(views, page)
  const submissionCount = views.reduce((sum, view) => sum + view.matching.length, 0)

  return (
    <>
      <p className="lead-contacts__count" aria-live="polite">
        Showing {current.start}–{current.end} of {plural(current.total, 'contact', 'contacts')}
        {' '}({plural(submissionCount, filtersActive ? 'matching submission' : 'submission', filtersActive ? 'matching submissions' : 'submissions')})
      </p>
      <div className="table-scroll">
        <table className={`leads-table lead-contacts-table${showDealer ? ' admin-table' : ''}`}>
          <thead>
            <tr>
              <th>Name</th>
              {showDealer && <th>Dealer</th>}
              <th>Email</th>
              <th>Phone</th>
              <th>Submissions</th>
              <th>Latest Submission</th>
              <th>Status</th>
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {current.items.map(({ contact, matching }) => {
              const total = contact.submissions.length
              const otherStatuses = contact.statuses.length - 1
              const name = contactDisplayName(contact)
              const place = [[contact.city, contact.state].filter(Boolean).join(', '), contact.zip].filter(Boolean).join(' ')
              return (
                <tr className="lead-row" key={contact.key} tabIndex={0} onClick={() => onOpen(contact)} onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onOpen(contact)
                  }
                }}>
                  <td data-label="Name">
                    <span className="lead-contacts__name">
                      <strong>{name}</strong>
                      {place && <span className="lead-contacts__place">{place}</span>}
                    </span>
                  </td>
                  {showDealer && <td data-label="Dealer">{dealerNameFor(contact.latest)}</td>}
                  <td data-label="Email">{contact.email || '—'}</td>
                  <td data-label="Phone">{contact.phone || '—'}</td>
                  <td data-label="Submissions">
                    <span className="lead-contacts__submissions">
                      <strong>{plural(total, 'submission', 'submissions')}</strong>
                      {filtersActive && matching.length < total && <span>{matching.length} matching</span>}
                    </span>
                  </td>
                  <td data-label="Latest"><time dateTime={contact.latestSubmittedAt}>{formatPortalDateTime(contact.latestSubmittedAt)}</time></td>
                  <td data-label="Status">
                    <span className="lead-contacts__status" title={contact.statuses.map(formatLeadStatus).join(', ')}>
                      <LeadStatusBadge status={contact.latest.status} />
                      {otherStatuses > 0 && <span>+{plural(otherStatuses, 'other status', 'other statuses')}</span>}
                    </span>
                  </td>
                  <td data-label="Action">
                    <button className="lead-view-button" type="button" aria-label={`View lead history for ${name}`} onClick={(event) => {
                      event.stopPropagation()
                      onOpen(contact)
                    }}>View Lead</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {current.pageCount > 1 && (
        <nav className="lead-contacts__pagination" aria-label="Lead pages">
          <button className="button button--outline" type="button" disabled={current.page <= 1} onClick={() => onPageChange(current.page - 1)}>Previous</button>
          <span>Page {current.page} of {current.pageCount}</span>
          <button className="button button--outline" type="button" disabled={current.page >= current.pageCount} onClick={() => onPageChange(current.page + 1)}>Next</button>
        </nav>
      )}
    </>
  )
}
