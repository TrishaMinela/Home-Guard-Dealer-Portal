// Shared ordering and paging for the notification drawer and the admin dashboard list.
// Unread notifications come first; read ones stay listed underneath as history. Newest
// first within each group. Only a page at a time is shown, with "Show older" for more.

export const NOTIFICATION_PAGE_SIZE = 25

type Orderable = { isRead?: boolean; occurredAt?: string }

function timeOf(value?: string): number {
  if (!value) return Number.POSITIVE_INFINITY
  const time = Date.parse(value)
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time
}

export function orderNotifications<T extends Orderable>(notifications: readonly T[]): T[] {
  return notifications
    .map((notification, index) => ({ notification, index }))
    .sort((left, right) =>
      Number(Boolean(left.notification.isRead)) - Number(Boolean(right.notification.isRead))
      || timeOf(right.notification.occurredAt) - timeOf(left.notification.occurredAt)
      || left.index - right.index)
    .map(({ notification }) => notification)
}

export function unreadNotificationCount(notifications: readonly Orderable[]): number {
  return notifications.filter((notification) => !notification.isRead).length
}
