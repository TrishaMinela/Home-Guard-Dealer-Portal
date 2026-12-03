import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { LeadRowLimitNote } from '../components/LeadRowLimitNote'
import { TutorialHelpButton } from '../components/WelcomeTutorial'
import { EmptyState, ErrorState, KpiStrip, LoadingState, Panel, StatusBadge, formatStatusLabel, leadStatusTone, type KpiItem } from '../components/ui'
import type { LeadDataState } from '../types/lead'
import { dealerInitials } from '../utils/dealerBrand'
import { sameDealer } from '../utils/dealerResourceAccess'
import { contactDisplayName, contactsByLatestStatus, groupLeadsByContact, leadContactMetrics, recentContacts } from '../utils/leadContacts'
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
  const show = (count: number) => (isLoading ? '—' : error ? 'Unavailable' : count)
  const ready = !isLoading && !error

  const metrics: KpiItem[] = [
    { label: 'Total Contacts', value: show(counts.totalContacts), detail: ready ? 'Unique people who have sent a submission' : undefined },
    { label: 'New Contacts This Month', value: show(counts.newContactsThisMonth), detail: ready ? `First submission this month · ${plural(counts.submissionsThisMonth, 'submission', 'submissions')} this month` : undefined },
    { label: 'New Contacts Last 30 Days', value: show(counts.newContactsLast30Days), detail: ready ? `First submission in the last 30 days · ${plural(counts.submissionsLast30Days, 'submission', 'submissions')} in 30 days` : undefined },
    { label: 'Total Submissions', value: show(counts.totalSubmissions), detail: ready ? `Every Door Builder submission · ${new Intl.NumberFormat().format(counts.submissionsMarkedNew)} with status New` : undefined },
  ]

  // One row per person: a contact with several submissions is listed once, at its latest.
  const recent = useMemo(() => recentContacts(contacts, 5), [contacts])
  // Each contact counts once, under its latest submission's status.
  const statusCounts = useMemo(() => contactsByLatestStatus(contacts), [contacts])
  const statusMax = statusCounts[0]?.[1] ?? 0

  return (
    <div className="page-content ui-page ui-dashboard">
      {/* Same markup PageHeader renders with `help`; kept inline so the heading text stays greppable for the tutorial checks. */}
      <header className="ui-page-header page-header">
        <div className="ui-page-header__main">
          <div className="ui-page-header__context">Dashboard</div>
          <div className="ui-page-header__title-row">
            <h1>Welcome, {dealerName}</h1>
            <TutorialHelpButton />
          </div>
          <p className="ui-page-header__description">Your Door Builder contacts and submissions at a glance.</p>
        </div>
      </header>

      {error && (
        <div className="portal-alert" role="alert">
          {error}
        </div>
      )}

      <KpiStrip label="Lead summary" items={metrics} itemClassName="metric-card lead-metric" />
      {ready && <LeadRowLimitNote incomplete={incomplete} />}

      <div className="ui-dashboard__grid">
        <div className="ui-dashboard__main">
          <Panel className="recent-leads" title="Recent Contacts" titleId="recent-contacts-title" actions={<Link className="ui-link" to="/leads" aria-label="See all contacts">See all</Link>} flush>
            {isLoading && <LoadingState>Loading recent contacts...</LoadingState>}
            {!isLoading && error && <ErrorState>Lead counts could not be loaded. This is not the same as having no leads.</ErrorState>}
            {ready && recent.length === 0 && (
              <EmptyState icon={dealerInitials(dealerName)} title="No leads yet.">Door Builder submissions from your customers will appear here.</EmptyState>
            )}
            {ready && recent.length > 0 && (
              <div className="ui-table-wrap">
                <table className="ui-table ui-table--recent">
                  <thead>
                    <tr>
                      <th scope="col">Contact</th>
                      <th scope="col" className="ui-table__hide-sm">ZIP</th>
                      <th scope="col">Status</th>
                      <th scope="col">Latest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((contact) => {
                      const name = contactDisplayName(contact)
                      const total = contact.submissions.length
                      return (
                        <tr key={contact.key}>
                          <td>
                            <Link className="ui-person ui-person--link recent-lead" to={`/leads/${contact.latest.id}`} aria-label={`View contact ${name}, ${plural(total, 'submission', 'submissions')}, latest ${formatDate(contact.latestSubmittedAt)}`}>
                              <span className="ui-avatar" aria-hidden="true">{contact.firstName.charAt(0)}{contact.lastName.charAt(0)}</span>
                              <span className="ui-person__text">
                                <strong>{name}</strong>
                                {contact.email && <span>{contact.email}</span>}
                                <span className="recent-lead__contact-count">{plural(total, 'submission', 'submissions')}</span>
                              </span>
                            </Link>
                          </td>
                          <td className="ui-table__muted ui-table__hide-sm">{contact.zip || 'No ZIP'}</td>
                          <td><StatusBadge tone={leadStatusTone(contact.latest.status)}>{formatStatusLabel(contact.latest.status)}</StatusBadge></td>
                          <td className="ui-table__muted"><time dateTime={contact.latestSubmittedAt}>{formatDate(contact.latestSubmittedAt)}</time></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
        <aside className="ui-dashboard__side" aria-label="Lead status">
          <Panel title="Leads by status" titleId="lead-status-title" meta={ready ? `${plural(counts.totalContacts, 'contact', 'contacts')}, by latest submission` : undefined} flush>
            {isLoading && <LoadingState>Loading…</LoadingState>}
            {ready && statusCounts.length === 0 && <EmptyState title="No contacts yet" />}
            {ready && statusCounts.length > 0 && (
              <ul className="ui-bars">
                {statusCounts.map(([status, count]) => (
                  <li key={status}>
                    <span className="ui-bars__label"><StatusBadge tone={leadStatusTone(status)}>{formatStatusLabel(status)}</StatusBadge></span>
                    <span className="ui-bars__track" aria-hidden="true"><span style={{ width: `${Math.max(6, (count / statusMax) * 100)}%` }} /></span>
                    <span className="ui-bars__value">{new Intl.NumberFormat().format(count)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Shortcuts" titleId="dealer-shortcuts-title" flush>
            <ul className="ui-list">
              <li className="ui-list__item"><div className="ui-list__text"><strong>Leads</strong><span>Every contact and submission, with export.</span></div><Link className="ui-link" to="/leads">Open</Link></li>
              <li className="ui-list__item"><div className="ui-list__text"><strong>Marketing Tools</strong><span>Your Door Builder link, banners and embed code.</span></div><Link className="ui-link" to="/marketing">Open</Link></li>
            </ul>
          </Panel>
        </aside>
      </div>
    </div>
  )
}
