import { useEffect, useRef, useState } from 'react'
import type { Lead } from '../types/lead'
import { formatPortalDateTime } from '../utils/dateTime'
import {
  contactDisplayName,
  contactMatchLabel,
  formatLeadStatus,
  normalizeLeadStatus,
  type LeadContact,
} from '../utils/leadContacts'
import { leadConfigurationSummary } from '../utils/leadConfiguration'
import { LeadSubmissionDetails } from './LeadSubmissionDetails'
import '../styles/leadContacts.css'

type RelatedContact = { contact: LeadContact; dealerName: string }

type LeadContactHistoryProps = {
  contact: LeadContact
  focusLeadId?: string
  dealerNameFor: (lead: Lead) => string
  showDealer: boolean
  matchingIds?: ReadonlySet<string>
  related?: RelatedContact[]
  onOpenRelated?: (contact: LeadContact) => void
  onClose: () => void
  // Called once for each submission the first time it is shown expanded.
  onSubmissionViewed?: (leadId: string) => void
}

export function LeadStatusBadge({ status }: { status: string }) {
  return (
    <span className={`status-badge status-badge--${normalizeLeadStatus(status).replaceAll(' ', '-')}`}>
      {formatLeadStatus(status)}
    </span>
  )
}

export function LeadContactHistory({
  contact,
  focusLeadId,
  dealerNameFor,
  showDealer,
  matchingIds,
  related = [],
  onOpenRelated,
  onClose,
  onSubmissionViewed,
}: LeadContactHistoryProps) {
  const initiallyOpen = contact.submissions.some((lead) => lead.id === focusLeadId) ? focusLeadId! : contact.latest.id
  const [expanded, setExpanded] = useState<string[]>([initiallyOpen])
  const total = contact.submissions.length
  const dealerNames = [...new Set(contact.submissions.map(dealerNameFor))]

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    document.body.classList.add('has-dialog')
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.classList.remove('has-dialog')
    }
  }, [onClose])

  const reportedViews = useRef(new Set<string>())
  useEffect(() => {
    if (!onSubmissionViewed) return
    for (const leadId of expanded) {
      if (reportedViews.current.has(leadId)) continue
      reportedViews.current.add(leadId)
      onSubmissionViewed(leadId)
    }
  }, [expanded, onSubmissionViewed])

  useEffect(() => {
    // Opening an older submission's link scrolls to it; the latest one is already at the top.
    if (initiallyOpen !== contact.latest.id) {
      document.getElementById(`lead-submission-${initiallyOpen}`)?.scrollIntoView?.({ block: 'start' })
    }
  }, [contact.latest.id, initiallyOpen])

  function toggle(leadId: string) {
    setExpanded((current) => current.includes(leadId) ? current.filter((id) => id !== leadId) : [...current, leadId])
  }

  const allExpanded = expanded.length === total

  return (
    <div className="lead-detail-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <article className="lead-detail lead-contact" role="dialog" aria-modal="true" aria-labelledby="lead-detail-title">
        <header className="lead-detail__header">
          <div>
            <p className="eyebrow">Contact history</p>
            <h2 id="lead-detail-title">{contactDisplayName(contact)}</h2>
            <p>{[contact.email, contact.phone].filter(Boolean).join(' · ')}</p>
          </div>
          <button className="lead-detail__close" type="button" aria-label="Close lead details" onClick={onClose}>×</button>
        </header>

        <div className="lead-detail__body">
          <dl className="lead-contact__summary">
            <div><dt>Submissions</dt><dd>{total}</dd></div>
            <div><dt>Latest submission</dt><dd><time dateTime={contact.latestSubmittedAt}>{formatPortalDateTime(contact.latestSubmittedAt)}</time></dd></div>
            <div><dt>First submission</dt><dd><time dateTime={contact.firstSubmittedAt}>{formatPortalDateTime(contact.firstSubmittedAt)}</time></dd></div>
            <div><dt>{dealerNames.length === 1 ? 'Dealership' : 'Dealerships'}</dt><dd>{dealerNames.join(', ')}</dd></div>
          </dl>
          <p className="lead-contact__note">
            {contactMatchLabel(contact.matchedBy)}. Each submission keeps its own details and status.
            {contact.otherNames.length > 0 && <> Also submitted as {contact.otherNames.join(', ')}.</>}
          </p>
          {related.length > 0 && (
            <div className="lead-contact__related" role="note">
              <strong>Same email at other dealerships</strong>
              <span>These are kept as separate contacts.</span>
              <ul>
                {related.map(({ contact: other, dealerName }) => (
                  <li key={other.key}>
                    <button className="lead-view-button" type="button" onClick={() => onOpenRelated?.(other)}>
                      {dealerName} ({other.submissions.length} {other.submissions.length === 1 ? 'submission' : 'submissions'})
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="lead-contact__list-header">
            <h3>Submissions, newest first</h3>
            {total > 1 && (
              <button className="lead-view-button" type="button" onClick={() => setExpanded(allExpanded ? [] : contact.submissions.map((lead) => lead.id))}>
                {allExpanded ? 'Collapse all' : 'Expand all'}
              </button>
            )}
          </div>
          <ol className="lead-contact__submissions">
            {contact.submissions.map((lead, index) => {
              const isOpen = expanded.includes(lead.id)
              const summary = leadConfigurationSummary(lead)
              const dealerName = dealerNameFor(lead)
              const isMatch = matchingIds?.has(lead.id)
              return (
                <li className={`lead-submission${isOpen ? ' lead-submission--open' : ''}`} id={`lead-submission-${lead.id}`} key={lead.id}>
                  <button
                    className="lead-submission__toggle"
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`lead-submission-panel-${lead.id}`}
                    onClick={() => toggle(lead.id)}
                  >
                    <span className="lead-submission__title">
                      <strong>Submission {total - index} of {total}</strong>
                      <time dateTime={lead.created_at}>{formatPortalDateTime(lead.created_at)}</time>
                    </span>
                    <span className="lead-submission__meta">
                      {summary && <span>{summary}</span>}
                      {showDealer && <span className="lead-submission__dealer">{dealerName}</span>}
                      <span className="lead-submission__id">ID {lead.submission_id ?? lead.id}</span>
                    </span>
                    <span className="lead-submission__badges">
                      {isMatch && <span className="lead-submission__match">Matches filters</span>}
                      <LeadStatusBadge status={lead.status} />
                      <span className="lead-submission__chevron" aria-hidden="true">{isOpen ? '−' : '+'}</span>
                    </span>
                  </button>
                  {isOpen && (
                    <div className="lead-submission__panel" id={`lead-submission-panel-${lead.id}`}>
                      <LeadSubmissionDetails lead={lead} dealerName={dealerName} />
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      </article>
    </div>
  )
}
