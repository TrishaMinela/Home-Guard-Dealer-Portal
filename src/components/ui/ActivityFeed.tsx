import type { KeyboardEvent, ReactNode } from 'react'

export type ActivityItem = {
  id: string
  /** Short icon text or glyph, shown in a tinted circle on the timeline rail. */
  icon: ReactNode
  tone?: 'brand' | 'warning' | 'danger' | 'info' | 'neutral'
  title: ReactNode
  body?: ReactNode
  meta?: ReactNode
  time?: string
  unread?: boolean
  action?: { label: string; onSelect: () => void }
}

const timeFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Close-style activity timeline. Each item can carry one existing action. */
export function ActivityFeed({ items, label, itemClassName = '' }: { items: ActivityItem[]; label: string; itemClassName?: string }) {
  function onKey(event: KeyboardEvent<HTMLLIElement>, item: ActivityItem) {
    if (!item.action) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      item.action.onSelect()
    }
  }
  return (
    <ol className="ui-feed" aria-label={label}>
      {items.map((item) => (
        <li
          className={`ui-feed__item ${itemClassName} ${item.unread ? 'is-unread' : 'is-read'} ${item.action ? 'is-clickable' : ''}`.replace(/\s+/g, ' ').trim()}
          key={item.id}
          role={item.action ? 'link' : undefined}
          tabIndex={item.action ? 0 : undefined}
          onClick={item.action?.onSelect}
          onKeyDown={(event) => onKey(event, item)}
        >
          <span className={`ui-feed__icon ui-feed__icon--${item.tone ?? 'neutral'}`} aria-hidden="true">{item.icon}</span>
          <div className="ui-feed__content">
            <div className="ui-feed__title-row">
              <p className="ui-feed__title">
                {item.unread && <span className="ui-feed__unread" aria-label="Unread" />}
                {item.title}
              </p>
              {item.time && <time className="ui-feed__time" dateTime={item.time}>{timeFormat.format(new Date(item.time))}</time>}
            </div>
            {item.body && <p className="ui-feed__body">{item.body}</p>}
            {(item.meta || item.action) && (
              <div className="ui-feed__footer">
                {item.meta && <span className="ui-feed__meta">{item.meta}</span>}
                {item.action && (
                  <button
                    className="ui-link-button"
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      item.action?.onSelect()
                    }}
                  >
                    {item.action.label}
                  </button>
                )}
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}
