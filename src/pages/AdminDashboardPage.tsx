import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LeadRowLimitNote } from '../components/LeadRowLimitNote'
import type { PersistedAdminNotification } from '../hooks/useAdminNotifications'
import type { AdminDataState } from '../types/admin'
import type { AiAdminIssue } from '../types/aiAdminIssue'
import { groupLeadsByContact, leadContactMetrics } from '../utils/leadContacts'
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
  const metrics: Array<{ label: string; value: number; detail?: string }> = [
    { label: 'Total Dealers', value: dealers.length },
    {
      label: 'Active Dealers',
      value: dealers.filter((dealer) => dealer.is_active).length,
    },
    {
      label: 'Pending URL Requests',
      value: dealers.filter((dealer) => dealer.slug_request_status === 'pending').length,
    },
    {
      label: 'Total Contacts',
      value: counts.totalContacts,
      detail: 'Unique people per dealership, including HGI direct',
    },
    {
      label: 'New Contacts Last 30 Days',
      value: counts.newContactsLast30Days,
      detail: `First submission in the last 30 days · ${number(counts.newContactsThisMonth)} this month`,
    },
    {
      label: 'Total Submissions',
      value: counts.totalSubmissions,
      detail: `Every Door Builder submission · ${number(counts.submissionsMarkedNew)} with status New`,
    },
  ]
  const [visibleNotifications, setVisibleNotifications] = useState(NOTIFICATION_PAGE_SIZE)
  const orderedNotifications = orderNotifications(notifications)
  const shownNotifications = orderedNotifications.slice(0, visibleNotifications)
  const olderNotifications = orderedNotifications.length - shownNotifications.length
  const unreadNotifications = unreadNotificationCount(notifications)
  const hasNotifications = notifications.length > 0
  const criticalIssues = aiIssues.filter((issue) => issue.severity === 'critical')

  function openNotification(notification: PersistedAdminNotification) {
    onNotificationOpen(notification)
    navigate(notification.path)
  }

  return (
    <div className="page-content">
      <header className="page-header admin-page-header page-header--with-help">
        <p className="eyebrow">Home Guard</p>
        <h1>Home Guard Admin Dashboard</h1>
        <p>Overview of dealers and leads across the portal.</p>
        <TutorialHelpButton />
      </header>

      {error && <div className="portal-alert" role="alert">{error}</div>}

      {!aiIssuesLoading && criticalIssues.length > 0 && (
        <section className="ai-critical-alert" role="alert">
          <div><strong>AI Visualizer needs attention</strong><span>{criticalIssues.length} unresolved critical {criticalIssues.length === 1 ? 'issue' : 'issues'}</span></div>
          <button className="button button--secondary" type="button" onClick={() => navigate(`/admin/ai-usage?issue=${criticalIssues[0].id}`)}>View issue</button>
        </section>
      )}

      <section className="metric-grid metric-grid--admin lead-metric-grid--admin" aria-label="Home Guard summary">
        {metrics.map((metric) => (
          <article className="metric-card metric-card--admin lead-metric" key={metric.label}>
            <p>{metric.label}</p>
            <strong>{isLoading ? '—' : error ? 'Unavailable' : metric.value}</strong>
            {metric.detail && !isLoading && !error && <small>{metric.detail}</small>}
          </article>
        ))}
      </section>
      {!isLoading && !error && <LeadRowLimitNote incomplete={leadsIncomplete} />}

      <section className="content-card admin-notifications" aria-labelledby="notifications-title">
        <div className="content-card__header">
          <p className="eyebrow">Activity</p>
          <h2 id="notifications-title">Notifications</h2>
        </div>

        {notificationError && <div className="notification-inline-error" role="alert">{notificationError}</div>}
        {(isLoading || notificationsLoading) && <div className="data-state data-state--compact">Loading notifications...</div>}
        {!isLoading && !notificationsLoading && !hasNotifications && (
          <div className="data-state data-state--compact">No new notifications.</div>
        )}
        {!isLoading && !notificationsLoading && hasNotifications && (
          <div className="notification-list">
            <p className="notification-summary">{unreadNotifications === 0 ? 'No unread notifications' : `${unreadNotifications} unread`}</p>
            {shownNotifications.map((notification) => (
              <article
                className={`notification-item notification-item--clickable notification-entry--${notification.isRead ? 'read' : 'unread'}`}
                key={notification.id}
                role="link"
                tabIndex={0}
                onClick={() => openNotification(notification)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    openNotification(notification)
                  }
                }}
              >
                <div className={`notification-icon notification-icon--${notification.type}`} aria-hidden="true">
                  {notification.type === 'request' ? 'URL' : notification.type === 'ai_issue' ? 'AI' : 'Lead'}
                </div>
                <div className="notification-copy">
                  <p>{!notification.isRead && <span className="notification-unread-dot" aria-hidden="true" />}{notification.title}{notification.isRead && <span className="notification-read-tag">Read</span>}</p>
                  <strong>{notification.message}</strong>
                  {notification.occurredAt && <small><time dateTime={notification.occurredAt}>{new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(notification.occurredAt))}</time></small>}
                </div>
                <button className="button button--outline" type="button" onClick={(event) => {
                  event.stopPropagation()
                  openNotification(notification)
                }}>
                  {notification.actionLabel}
                </button>
              </article>
            ))}
            {olderNotifications > 0 && (
              <button className="notification-show-older" type="button" onClick={() => setVisibleNotifications((current) => current + NOTIFICATION_PAGE_SIZE)}>
                Show older notifications ({olderNotifications} more)
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
