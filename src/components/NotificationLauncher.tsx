import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { NOTIFICATION_PAGE_SIZE, orderNotifications, unreadNotificationCount } from '../utils/notificationList'

export type PortalNotification = {
  id: string
  type: 'request' | 'lead' | 'ai_issue'
  title: string
  message: string
  actionLabel: string
  path: string
  severity?: 'critical' | 'warning'
  occurredAt?: string
  occurrenceCount?: number
  // Read notifications stay listed as history. Unset means unread.
  isRead?: boolean
}

type NotificationLauncherProps = {
  notifications: PortalNotification[]
  error?: string
  onNotificationOpen?: (notification: PortalNotification) => void
}

function BellIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>
  )
}

export function NotificationLauncher({ notifications, error = '', onNotificationOpen }: NotificationLauncherProps) {
  const navigate = useNavigate()
  const [isOpen, setIsOpen] = useState(false)
  const [visibleCount, setVisibleCount] = useState(NOTIFICATION_PAGE_SIZE)
  const bell = useRef<HTMLButtonElement>(null)
  const ordered = orderNotifications(notifications)
  const visible = ordered.slice(0, visibleCount)
  const olderCount = ordered.length - visible.length
  const count = unreadNotificationCount(notifications)
  const badgeLabel = count > 99 ? '99+' : String(count)

  // Escape closes the drawer and puts focus back on the bell, like every other Portal popup.
  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog:modal')) return
      setIsOpen(false)
      bell.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isOpen])

  function openNotification(notification: PortalNotification) {
    onNotificationOpen?.(notification)
    setIsOpen(false)
    navigate(notification.path)
  }

  return (
    <div className="notification-launcher">
      {isOpen && (
        <aside className="notification-drawer" aria-labelledby="notification-drawer-title">
          <div className="notification-drawer__header">
            <h2 id="notification-drawer-title">Notifications</h2>
            <button
              className="notification-drawer__close"
              type="button"
              aria-label="Close notifications"
              onClick={() => setIsOpen(false)}
            >
              ×
            </button>
          </div>

          {error && <div className="notification-drawer__error" role="alert">{error}</div>}

          {ordered.length === 0 ? (
            <div className="notification-drawer__empty">No new notifications.</div>
          ) : (
            <div className="notification-drawer__list">
              <p className="notification-summary">{count === 0 ? 'No unread notifications' : `${count} unread`}</p>
              {visible.map((notification) => (
                <article
                  className={`notification-drawer__item notification-entry--${notification.isRead ? 'read' : 'unread'}`}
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
                    <p>{!notification.isRead && <span className="notification-unread-dot" aria-hidden="true" />}{notification.title}{notification.isRead && <span className="notification-read-tag">Read</span>}{notification.severity && <span className={`issue-severity issue-severity--${notification.severity}`}>{notification.severity}</span>}</p>
                    <strong>{notification.message}</strong>
                    {notification.occurrenceCount && notification.occurrenceCount > 1 ? <small>Occurred {notification.occurrenceCount} times</small> : null}
                    {notification.occurredAt && <small>{new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(notification.occurredAt))}</small>}
                    <button className="notification-action" type="button" onClick={(event) => {
                      event.stopPropagation()
                      openNotification(notification)
                    }}>
                      {notification.actionLabel}
                    </button>
                  </div>
                </article>
              ))}
              {olderCount > 0 && (
                <button className="notification-show-older" type="button" onClick={() => setVisibleCount((current) => current + NOTIFICATION_PAGE_SIZE)}>
                  Show older notifications ({olderCount} more)
                </button>
              )}
            </div>
          )}
        </aside>
      )}

      <button
        ref={bell}
        className="notification-bell"
        type="button"
        aria-label={isOpen ? 'Close notifications' : `Open notifications${count ? `, ${count} new` : ''}`}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((current) => !current)}
      >
        <BellIcon />
        {count > 0 && <span className="notification-badge">{badgeLabel}</span>}
      </button>
    </div>
  )
}
