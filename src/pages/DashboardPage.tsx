import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { LeadRowLimitNote } from '../components/LeadRowLimitNote'
import { TutorialHelpButton } from '../components/WelcomeTutorial'
import type { LeadDataState } from '../types/lead'
import { dealerInitials } from '../utils/dealerBrand'
import { sameDealer } from '../utils/dealerResourceAccess'
import { groupLeadsByContact, leadContactMetrics, newestFirst } from '../utils/leadContacts'
import '../styles/leadContacts.css'

type DashboardPageProps = LeadDataState & {
  dealerId: string
  dealerName: string
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(date))
}

function formatStatus(status: string) {
  return status
    .trim()
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function plural(count: number, one: string, many: string) {
  return `${new Intl.NumberFormat().format(count)} ${count === 1 ? one : many}`
}

export function DashboardPage({
  dealerId,
  dealerName,
  leads,
  isLoading,
  error,
  incomplete,
}: DashboardPageProps) {
  // The same contacts as the Leads page: this dealership's submissions only, grouped by
  // the same rules, so the dashboard and the Leads table always agree.
  const dealerLeads = useMemo(() => leads.filter((lead) => sameDealer(lead.dealer_id, dealerId)), [dealerId, leads])
  const contacts = useMemo(() => groupLeadsByContact(dealerLeads), [dealerLeads])
  const counts = leadContactMetrics(contacts)
  const submissionsPerLead = new Map(contacts.flatMap((contact) => contact.submissions.map((lead) => [lead.id, contact.submissions.length] as const)))

  const metrics = [
    {
      label: 'Total Contacts',
      value: counts.totalContacts,
      detail: 'Unique people who have sent a submission',
    },
    {
      label: 'New Contacts This Month',
      value: counts.newContactsThisMonth,
      detail: `First submission this month · ${plural(counts.submissionsThisMonth, 'submission', 'submissions')} this month`,
    },
    {
      label: 'New Contacts Last 30 Days',
      value: counts.newContactsLast30Days,
      detail: `First submission in the last 30 days · ${plural(counts.submissionsLast30Days, 'submission', 'submissions')} in 30 days`,
    },
    {
      label: 'Total Submissions',
      value: counts.totalSubmissions,
      detail: `Every Door Builder submission · ${new Intl.NumberFormat().format(counts.submissionsMarkedNew)} with status New`,
    },
  ]

  const recentLeads = [...dealerLeads].sort(newestFirst).slice(0, 5)

  return (
    <div className="page-content">
      <header className="page-header page-header--with-help">
        <p className="eyebrow">Dashboard</p>
        <h1>Welcome, {dealerName}</h1>
        <p>Here’s a quick look at your dealer activity.</p>
        <TutorialHelpButton />
      </header>

      {error && (
        <div className="portal-alert" role="alert">
          {error}
        </div>
      )}

      <section className="metric-grid" aria-label="Lead summary">
        {metrics.map((metric) => (
          <article className="metric-card lead-metric" key={metric.label}>
            <p>{metric.label}</p>
            <strong>{isLoading ? '—' : error ? 'Unavailable' : metric.value}</strong>
            {!isLoading && !error && <small>{metric.detail}</small>}
          </article>
        ))}
      </section>
      {!isLoading && !error && <LeadRowLimitNote incomplete={incomplete} />}

      <section className="content-card recent-leads">
        <div className="content-card__header">
          <div>
            <p className="eyebrow">Activity</p>
            <h2>Recent Submissions</h2>
          </div>
        </div>

        {isLoading && <div className="data-state">Loading recent submissions...</div>}
        {!isLoading && error && (
          <div className="data-state data-state--error" role="alert">
            Lead counts could not be loaded. This is not the same as having no leads.
          </div>
        )}
        {!isLoading && !error && recentLeads.length === 0 && (
          <div className="empty-state">
            <span className="empty-state__icon" aria-hidden="true">{dealerInitials(dealerName)}</span>
            <p>No leads yet.</p>
          </div>
        )}
        {!isLoading && !error && recentLeads.length > 0 && (
          <div className="recent-lead-list">
            {recentLeads.map((lead) => (
              <Link className="recent-lead" key={lead.id} to={`/leads/${lead.id}`} aria-label={`View lead for ${lead.first_name} ${lead.last_name}, submitted ${formatDate(lead.created_at)}`}>
                <div className="lead-avatar" aria-hidden="true">
                  {lead.first_name.charAt(0)}{lead.last_name.charAt(0)}
                </div>
                <div className="recent-lead__customer">
                  <strong>{lead.first_name} {lead.last_name}</strong>
                  <span>{lead.email}</span>
                  {(submissionsPerLead.get(lead.id) ?? 1) > 1 && (
                    <span className="recent-lead__contact-count">{plural(submissionsPerLead.get(lead.id) ?? 1, 'submission', 'submissions')} from this contact</span>
                  )}
                </div>
                <span className="recent-lead__zip">{lead.zip || 'No ZIP'}</span>
                <span className="status-badge">{formatStatus(lead.status)}</span>
                <time dateTime={lead.created_at}>{formatDate(lead.created_at)}</time>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
