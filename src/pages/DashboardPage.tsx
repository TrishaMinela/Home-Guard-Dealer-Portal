import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { LeadRowLimitNote } from '../components/LeadRowLimitNote'
import { TutorialHelpButton } from '../components/WelcomeTutorial'
import { EmptyState, ErrorState, KpiStrip, LoadingState, Panel, StatusBadge, formatStatusLabel, leadStatusTone, type KpiItem } from '../components/ui'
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
  const show = (count: number) => (isLoading ? '—' : error ? 'Unavailable' : count)
  const ready = !isLoading && !error

  const metrics: KpiItem[] = [
    { label: 'Total Contacts', value: show(counts.totalContacts), detail: ready ? 'Unique people who have sent a submission' : undefined },
    { label: 'New Contacts This Month', value: show(counts.newContactsThisMonth), detail: ready ? `First submission this month · ${plural(counts.submissionsThisMonth, 'submission', 'submissions')} this month` : undefined },
    { label: 'New Contacts Last 30 Days', value: show(counts.newContactsLast30Days), detail: ready ? `First submission in the last 30 days · ${plural(counts.submissionsLast30Days, 'submission', 'submissions')} in 30 days` : undefined },
    { label: 'Total Submissions', value: show(counts.totalSubmissions), detail: ready ? `Every Door Builder submission · ${new Intl.NumberFormat().format(counts.submissionsMarkedNew)} with status New` : undefined },
  ]

  const recentLeads = [...dealerLeads].sort(newestFirst).slice(0, 5)
  const statusCounts = useMemo(() => {
    const byStatus = new Map<string, number>()
    for (const lead of dealerLeads) {
      const key = lead.status.trim().toLowerCase() || 'unknown'
      byStatus.set(key, (byStatus.get(key) ?? 0) + 1)
    }
    return [...byStatus.entries()].sort((left, right) => right[1] - left[1])
  }, [dealerLeads])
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
          <Panel className="recent-leads" title="Recent Submissions" titleId="recent-submissions-title" actions={<Link className="ui-link" to="/leads" aria-label="See all submissions">See all</Link>} flush>
            {isLoading && <LoadingState>Loading recent submissions...</LoadingState>}
            {!isLoading && error && <ErrorState>Lead counts could not be loaded. This is not the same as having no leads.</ErrorState>}
            {ready && recentLeads.length === 0 && (
              <EmptyState icon={dealerInitials(dealerName)} title="No leads yet.">Door Builder submissions from your customers will appear here.</EmptyState>
            )}
            {ready && recentLeads.length > 0 && (
              <div className="ui-table-wrap">
                <table className="ui-table ui-table--recent">
                  <thead>
                    <tr>
                      <th scope="col">Contact</th>
                      <th scope="col" className="ui-table__hide-sm">ZIP</th>
                      <th scope="col">Status</th>
                      <th scope="col">Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentLeads.map((lead) => (
                      <tr key={lead.id}>
                        <td>
                          <Link className="ui-person ui-person--link recent-lead" to={`/leads/${lead.id}`} aria-label={`View lead for ${lead.first_name} ${lead.last_name}, submitted ${formatDate(lead.created_at)}`}>
                            <span className="ui-avatar" aria-hidden="true">{lead.first_name.charAt(0)}{lead.last_name.charAt(0)}</span>
                            <span className="ui-person__text">
                              <strong>{lead.first_name} {lead.last_name}</strong>
                              <span>{lead.email}</span>
                              {(submissionsPerLead.get(lead.id) ?? 1) > 1 && (
                                <span className="recent-lead__contact-count">{plural(submissionsPerLead.get(lead.id) ?? 1, 'submission', 'submissions')} from this contact</span>
                              )}
                            </span>
                          </Link>
                        </td>
                        <td className="ui-table__muted ui-table__hide-sm">{lead.zip || 'No ZIP'}</td>
                        <td><StatusBadge tone={leadStatusTone(lead.status)}>{formatStatusLabel(lead.status)}</StatusBadge></td>
                        <td className="ui-table__muted"><time dateTime={lead.created_at}>{formatDate(lead.created_at)}</time></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
        <aside className="ui-dashboard__side" aria-label="Lead status">
          <Panel title="Leads by status" titleId="lead-status-title" meta={ready ? plural(dealerLeads.length, 'submission', 'submissions') : undefined} flush>
            {isLoading && <LoadingState>Loading…</LoadingState>}
            {ready && statusCounts.length === 0 && <EmptyState title="No submissions yet" />}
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
