import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { PortalNotification } from '../components/NotificationLauncher'
import { loadAllPages, ROW_PAGE_SIZE } from '../utils/rowPages'

export type PersistedAdminNotification = PortalNotification & {
  receipt?: {
    notificationType: 'lead' | 'slug_request'
    sourceId: string
    sourceVersion: string
  }
}

type NotificationRead = {
  id: string
  notification_type: string
  source_id: string
  source_version: string
}

function receiptKey(receipt: NonNullable<PersistedAdminNotification['receipt']>) {
  return `${receipt.notificationType}:${receipt.sourceId}:${receipt.sourceVersion}`
}

function rowKey(row: NotificationRead) {
  return `${row.notification_type}:${row.source_id}:${row.source_version}`
}

// Read receipts only record that this admin opened a notification. They never change a
// lead's status; the lead record is not written at all.
export function useAdminNotifications(allNotifications: PersistedAdminNotification[]) {
  const [readKeys, setReadKeys] = useState<Set<string>>(new Set())
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let isCurrent = true

    async function loadReadReceipts() {
      // Row-level security returns only this admin's own receipts. They are read page by
      // page (by id) so a long history is never cut at the per-request row limit.
      const result = await loadAllPages<NotificationRead, string>((afterId) => {
        const query = supabase.from('notification_reads').select('id, notification_type, source_id, source_version')
        return (afterId ? query.gt('id', afterId) : query).order('id', { ascending: true }).limit(ROW_PAGE_SIZE)
      }, (row) => row.id, (row) => row.id)

      if (!isCurrent) return

      if (result.error) {
        console.error('Failed to load notification read receipts.', result.error)
        setError('We could not load your notification history. Please refresh and try again.')
        setReadKeys(new Set())
      } else {
        setError('')
        setReadKeys(new Set(result.rows.map(rowKey)))
      }

      setIsLoading(false)
    }

    void loadReadReceipts()
    return () => { isCurrent = false }
  }, [])

  // Every notification stays in the list; opened ones are marked read instead of removed.
  const notifications = useMemo(
    () => allNotifications.map((notification) => ({
      ...notification,
      isRead: Boolean(notification.receipt && readKeys.has(receiptKey(notification.receipt))),
    })),
    [allNotifications, readKeys],
  )

  const markAsRead = useCallback((notification: PersistedAdminNotification) => {
    if (!notification.receipt) return
    const key = receiptKey(notification.receipt)
    if (readKeys.has(key)) return

    setError('')
    setReadKeys((current) => new Set(current).add(key))

    void supabase
      .from('notification_reads')
      .upsert({
        notification_type: notification.receipt.notificationType,
        source_id: notification.receipt.sourceId,
        source_version: notification.receipt.sourceVersion,
      }, {
        onConflict: 'user_id,notification_type,source_id,source_version',
        ignoreDuplicates: true,
      })
      .then(({ error: mutationError }) => {
        if (!mutationError) return

        console.error('Failed to mark notification as read.', mutationError)
        setError('We could not save that notification as read. It may appear again after refresh.')
        setReadKeys((current) => {
          const next = new Set(current)
          next.delete(key)
          return next
        })
      })
  }, [readKeys])

  return { notifications, markAsRead, isLoading, error }
}
