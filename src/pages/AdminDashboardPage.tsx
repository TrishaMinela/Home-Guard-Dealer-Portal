import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LeadRowLimitNote } from '../components/LeadRowLimitNote'
import { ActivityFeed, EmptyState, ErrorState, KpiStrip, LoadingState, PageHeader, Panel, StatusBadge, formatStatusLabel, leadStatusTone, type ActivityItem, type KpiItem } from '../components/ui'
import type { PersistedAdminNotification } from '../hooks/useAdminNotifications'
import type { AdminDataState } from '../types/admin'
import type { AiAdminIssue } from '../types/aiAdminIssue'
import { contactDisplayName, contactsByLatestStatus, groupLeadsByContact, leadContactMetrics, recentContacts, submissionsByDealerSince } from '../utils/leadContacts'
import { NOTIFICATION_PAGE_SIZE, orderNotifications, unreadNotificationCount } from '../utils/notificationList'
import { TutorialHelpButton } from '../components/WelcomeTutorial'
import '../styles/leadContacts.css'

type AdminDashboardPageProps = AdminDataState & {
  notifications: PersistedAdminNotification[]
  notificationsLoading: boolean
  notificationError: string
  aiIssues: AiAdminIssue[]
  aiIssuesLoading: boolean
  onNotificationOpen: (notification: PersistedAdminNotification) => void
}

const RECENT_CONTACTS = 8
const DEALER_ALERTS = 4
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const shortDateTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function notificationIcon(type: PersistedAdminNotification['type']) {
  return type === 'request' ? 'URL' : type === 'ai_issue' ? 'AI' : type === 'invite_request' ? 'IN' : 'L'
}

function notificationTone(notification: PersistedAdminNotification): ActivityItem['tone'] {
  if (notification.type === 'ai_issue') return notification.severity === 'critical' ? 'danger' : 'warning'
  if (notification.type === 'request' || notification.type === 'invite_request') return 'warning'
  return 'brand'
}

export function AdminDashboardPage({
  dealers,
  leads,
  isLoading,
  error,
  leadsIncomplete,
  notifications,
  notificationsLoading,
  notificationError,
  aiIssues,
  aiIssuesLoading,
  onNotificationOpen,
}: AdminDashboardPageProps) {
  const navigate = useNavigate()
  // Same grouping as All Leads: one contact per person per dealership (HGI direct leads
  // are their own group), so these totals match the All Leads table.
  const contacts = useMemo(() => groupLeadsByContact(leads), [leads])
  const counts = leadContactMetrics(contacts)
  const number = (value: number) => new Intl.NumberFormat().format(value)
  const dealerNames = useMemo(() => new Map(dealers.map((dealer) => [dealer.id, dealer.company_name])), [dealers])
  const pendingRequests = dealers.filter((dealer) => dealer.slug_request_status === 'pending')
  const ready = !isLoading && !error
  const value = (count: number) => (isLoading ? '—' : error ? 'Unavailable' : count)
  const metrics: KpiItem[] = [
    { label: 'Total Dealers', value: value(dealers.length) },
    { label: 'Active Dealers', value: value(dealers.filter((dealer) => dealer.is_active).length) },
    {
      label: 'Pending URL Requests',
      value: value(pendingRequests.length),
      tone: !isLoading && !error && pendingRequests.length > 0 ? 'attention' : 'default',
    },
    { label: 'Total Contacts', value: value(counts.totalContacts), detail: ready ? 'Unique people per dealership, including HGI direct' : undefined },
    { label: 'New Contacts This Month', value: value(counts.newContactsThisMonth), detail: ready ? `${number(counts.submissionsThisMonth)} submissions this month` : undefined },
    { label: 'New Contacts Last 30 Days', value: value(counts.newContactsLast30Days), detail: ready ? `${number(counts.submissionsLast30Days)} submissions in 30 days` : undefined },
    { label: 'Total Submissions', value: value(counts.totalSubmissions), detail: ready ? `Every Door Builder submission · ${number(counts.submissionsMarkedNew)} with status New` : undefined },
  ]
  // One row per contact (one person at one dealership), at its latest submission.
  const recent = useMemo(() => recentContacts(contacts, RECENT_CONTACTS), [contacts])
  // Each contact counts once, under its latest submission's status.
  const statusCounts = useMemo(() => contactsByLatestStatus(contacts), [contacts])
  const statusMax = statusCounts[0]?.[1] ?? 0
  const [visibleNotifications, setVisibleNotifications] = useState(NOTIFICATION_PAGE_SIZE)
  const orderedNotifications = orderNotifications(notifications)
  const shownNotifications = orderedNotifications.slice(0, visibleNotifications)
  const olderNotifications = orderedNotifications.length - shownNotifications.length
  const unreadNotifications = unreadNotificationCount(notifications)
  const hasNotifications = notifications.length > 0
  const criticalIssues = aiIssues.filter((issue) => issue.severity === 'critical')
  const dealersWithoutLogo = dealers.filter((dealer) => dealer.is_active && !dealer.logo_url)
  const dealerAlertCount = pendingRequests.length + dealersWithoutLogo.length

  // Submissions per dealer in the last 30 days, from the leads already loaded for this page.
  const topDealers = useMemo(() => submissionsByDealerSince(leads).slice(0, 5), [leads])
  const topDealerMax = topDealers[0]?.[1] ?? 0

  function openNotification(notification: PersistedAdminNotification) {
    onNotificationOpen(notification)
    navigate(notification.path)
  }

  const activityItems: ActivityItem[] = shownNotifications.map((notification) => ({
    id: notification.id,
    icon: notificationIcon(notification.type),
    tone: notificationTone(notification),
    title: notification.title,
    body: notification.message,
    meta: notification.isRead
      ? <span className="notification-read-tag">Read</span>
      : notification.occurrenceCount && notification.occurrenceCount > 1 ? `${notification.type === 'invite_request' ? 'Requested' : 'Occurred'} ${notification.occurrenceCount} times` : undefined,
    time: notification.occurredAt,
    unread: !notification.isRead,
    action: { label: notification.actionLabel, onSelect: () => openNotification(notification) },
  }))

  return (
    <div className="page-content ui-page ui-dashboard">
      <PageHeader
        title="Home Guard Admin Dashboard"
        description="Dealers, contacts and Door Builder activity across the network."
        help={<TutorialHelpButton />}
        status={!isLoading && !error && (
          <>
            {!aiIssuesLoading && criticalIssues.length > 0 && <StatusBadge tone="danger" dot>{criticalIssues.length} critical AI {criticalIssues.length === 1 ? 'issue' : 'issues'}</StatusBadge>}
            {pendingRequests.length > 0 && <StatusBadge tone="warning" dot>{pendingRequests.length} URL {pendingRequests.length === 1 ? 'request' : 'requests'}</StatusBadge>}
            {unreadNotifications > 0 && <StatusBadge tone="brand">{unreadNotifications} unread</StatusBadge>}
          </>
        )}
        actions={(
          <>
            <Link className="button button--primary" to="/admin/dealers/new">Add Dealer</Link>
          </>
        )}
      />

      {error && <div className="portal-alert" role="alert">{error}</div>}

      {!aiIssuesLoading && criticalIssues.length > 0 && (
        <section className="ai-critical-alert ui-inline-alert" role="alert">
          <div><strong>AI Visualizer needs attention</strong><span>{criticalIssues.length} unresolved critical {criticalIssues.length === 1 ? 'issue' : 'issues'} · {criticalIssues[0].title}</span></div>
          <button className="button button--outline button--small" type="button" onClick={() => navigate(`/admin/ai-usage?issue=${criticalIssues[0].id}`)}>View issue</button>
        </section>
      )}

      <KpiStrip label="Home Guard summary" items={metrics} itemClassName="metric-card lead-metric" />
      {!isLoading && !error && <LeadRowLimitNote incomplete={leadsIncomplete} />}

      <div className="ui-dashboard__grid">
        <div className="ui-dashboard__main">
          <Panel
            title="Recent contacts"
            titleId="recent-contacts-title"
            meta={!isLoading && !error ? `${number(counts.totalContacts)} contacts · ${number(counts.totalSubmissions)} submissions` : undefined}
            actions={<Link className="ui-link" to="/admin/leads" aria-label="See all contacts">See all</Link>}
            flush
          >
            {isLoading && <LoadingState>Loading contacts…</LoadingState>}
            {!isLoading && error && <ErrorState>Contacts could not be loaded. This is not the same as having none.</ErrorState>}
            {!isLoading && !error && recent.length === 0 && <EmptyState title="No contacts yet">New Door Builder submissions will appear here.</EmptyState>}
            {!isLoading && !error && recent.length > 0 && (
              <div className="ui-table-wrap">
                <table className="ui-table ui-table--recent">
                  <thead>
                    <tr>
                      <th scope="col">Contact</th>
                      <th scope="col" className="ui-table__hide-xs">Dealer</th>
                      <th scope="col" className="ui-table__hide-sm">ZIP</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="ui-table__hide-sm">Latest submission</th>
                      <th scope="col"><span className="ui-visually-hidden">Action</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((contact) => {
                      const total = contact.submissions.length
                      const leadPath = `/admin/leads/${contact.latest.id}`
                      const dealerLabel = contact.dealerId ? dealerNames.get(contact.dealerId) ?? 'Dealer' : 'HGI direct'
                      return (
                        <tr key={contact.key} className="ui-table__row--link recent-contact" onClick={() => navigate(leadPath)}>
                          <td>
                            <div className="ui-person">
                              <span className="ui-avatar" aria-hidden="true">{contact.firstName.charAt(0)}{contact.lastName.charAt(0)}</span>
                              <span className="ui-person__text">
                                <strong>{contactDisplayName(contact)}</strong>
                                {contact.email && <span>{contact.email}</span>}
                                {/* The Dealer column is hidden on phones; the same person at two dealerships stays told apart. */}
                                <span className="recent-contact__dealer">{dealerLabel}</span>
                                <span className="recent-lead__contact-count">{number(total)} {total === 1 ? 'submission' : 'submissions'}</span>
                              </span>
                            </div>
                          </td>
                          <td className="ui-table__muted ui-table__hide-xs">{dealerLabel}</td>
                          <td className="ui-table__muted ui-table__hide-sm">{contact.zip || '—'}</td>
                          <td><StatusBadge tone={leadStatusTone(contact.latest.status)}>{formatStatusLabel(contact.latest.status)}</StatusBadge></td>
                          <td className="ui-table__muted ui-table__hide-sm"><time dateTime={contact.latestSubmittedAt}>{shortDateTime.format(new Date(contact.latestSubmittedAt))}</time></td>
                          <td className="ui-table__action">
                            <Link className="ui-link" to={leadPath} onClick={(event) => event.stopPropagation()}>View Lead</Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel
            className="admin-notifications"
            title="Activity"
            titleId="notifications-title"
            meta={!isLoading && !notificationsLoading && hasNotifications ? (unreadNotifications === 0 ? 'No unread notifications' : `${unreadNotifications} unread`) : undefined}
          >
            {notificationError && <div className="notification-inline-error" role="alert">{notificationError}</div>}
            {(isLoading || notificationsLoading) && <LoadingState>Loading notifications…</LoadingState>}
            {!isLoading && !notificationsLoading && !hasNotifications && <EmptyState title="No new notifications.">New leads, URL requests and AI issues show up here.</EmptyState>}
            {!isLoading && !notificationsLoading && hasNotifications && (
              <>
                <ActivityFeed label="Notifications" items={activityItems} itemClassName="notification-item" />
                {olderNotifications > 0 && (
                  <button className="notification-show-older ui-show-more" type="button" onClick={() => setVisibleNotifications((current) => current + NOTIFICATION_PAGE_SIZE)}>
                    Show older notifications ({olderNotifications} more)
                  </button>
                )}
              </>
            )}
          </Panel>
        </div>

        <aside className="ui-dashboard__side" aria-label="Needs attention">
          <Panel title="AI Visualizer" titleId="ai-issues-title" meta={!aiIssuesLoading ? `${aiIssues.length} unresolved` : undefined} actions={<Link className="ui-link" to="/admin/ai-usage">AI Usage</Link>} flush>
            {aiIssuesLoading && <LoadingState>Checking AI issues…</LoadingState>}
            {!aiIssuesLoading && aiIssues.length === 0 && <EmptyState title="No open AI issues" />}
            {!aiIssuesLoading && aiIssues.length > 0 && (
              <ul className="ui-list">
                {aiIssues.slice(0, 4).map((issue) => (
                  <li className="ui-list__item" key={issue.id}>
                    <div className="ui-list__text">
                      <div className="ui-list__title-row">
                        <StatusBadge tone={issue.severity === 'critical' ? 'danger' : 'warning'}>{issue.severity}</StatusBadge>
                        <strong>{issue.title}</strong>
                      </div>
                      <span>{issue.admin_summary}</span>
                      <small>{shortDateTime.format(new Date(issue.last_seen_at))}{issue.occurrence_count > 1 ? ` · ${issue.occurrence_count} times` : ''}</small>
                    </div>
                    <button className="ui-link-button" type="button" onClick={() => navigate(`/admin/ai-usage?issue=${issue.id}`)}>View Issue</button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Dealer alerts" titleId="dealer-alerts-title" meta={!isLoading && !error ? `${dealerAlertCount}` : undefined} actions={<Link className="ui-link" to="/admin/dealers">Dealers</Link>} flush>
            {isLoading && <LoadingState>Loading dealers…</LoadingState>}
            {!isLoading && !error && dealerAlertCount === 0 && <EmptyState title="All dealers are set up" />}
            {!isLoading && !error && dealerAlertCount > 0 && (
              <ul className="ui-list">
                {pendingRequests.map((dealer) => (
                  <li className="ui-list__item" key={`request-${dealer.id}`}>
                    <div className="ui-list__text">
                      <div className="ui-list__title-row"><StatusBadge tone="warning">URL request</StatusBadge><strong>{dealer.company_name}</strong></div>
                      <span>Requested /{dealer.requested_slug}{dealer.slug_requested_at ? ` · ${shortDate.format(new Date(dealer.slug_requested_at))}` : ''}</span>
                    </div>
                    <Link className="ui-link" to={`/admin/dealers/${dealer.id}`}>View Request</Link>
                  </li>
                ))}
                {dealersWithoutLogo.slice(0, DEALER_ALERTS).map((dealer) => (
                  <li className="ui-list__item" key={`logo-${dealer.id}`}>
                    <div className="ui-list__text">
                      <div className="ui-list__title-row"><StatusBadge tone="neutral">No logo</StatusBadge><strong>{dealer.company_name}</strong></div>
                      <span>No logo saved yet for the Door Builder.</span>
                    </div>
                    <Link className="ui-link" to={`/admin/dealers/${dealer.id}/branding`}>Branding</Link>
                  </li>
                ))}
                {dealersWithoutLogo.length > DEALER_ALERTS && (
                  <li className="ui-list__more"><Link className="ui-link" to="/admin/dealers">{dealersWithoutLogo.length - DEALER_ALERTS} more without a logo</Link></li>
                )}
              </ul>
            )}
          </Panel>

          <Panel title="Leads by status" titleId="lead-status-title" meta={!isLoading && !error ? `${number(counts.totalContacts)} contacts, by latest submission` : undefined} flush>
            {isLoading && <LoadingState>Loading…</LoadingState>}
            {!isLoading && !error && statusCounts.length === 0 && <EmptyState title="No contacts yet" />}
            {!isLoading && !error && statusCounts.length > 0 && (
              <ul className="ui-bars">
                {statusCounts.map(([status, count]) => (
                  <li key={status}>
                    <span className="ui-bars__label"><StatusBadge tone={leadStatusTone(status)}>{formatStatusLabel(status)}</StatusBadge></span>
                    <span className="ui-bars__track" aria-hidden="true"><span style={{ width: `${Math.max(6, (count / statusMax) * 100)}%` }} /></span>
                    <span className="ui-bars__value">{number(count)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Top dealers" titleId="top-dealers-title" meta="Submissions, last 30 days" flush>
            {isLoading && <LoadingState>Loading…</LoadingState>}
            {!isLoading && !error && topDealers.length === 0 && <EmptyState title="No dealer submissions in the last 30 days" />}
            {!isLoading && !error && topDealers.length > 0 && (
              <ul className="ui-bars">
                {topDealers.map(([dealerId, count]) => (
                  <li key={dealerId}>
                    <Link className="ui-bars__label" to={`/admin/dealers/${dealerId}`}>{dealerNames.get(dealerId) ?? 'Dealer'}</Link>
                    <span className="ui-bars__track" aria-hidden="true"><span style={{ width: `${Math.max(6, (count / topDealerMax) * 100)}%` }} /></span>
                    <span className="ui-bars__value">{number(count)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </div>
    </div>
  )
}
