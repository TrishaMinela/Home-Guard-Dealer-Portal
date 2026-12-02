import type { ReactNode } from 'react'

type PanelProps = {
  title?: ReactNode
  titleId?: string
  /** Short count or meta next to the title. */
  meta?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  /** Remove body padding, for tables and lists that run edge to edge. */
  flush?: boolean
  as?: 'section' | 'div' | 'aside'
  label?: string
}

/** Flat white workspace panel with a slim header row. */
export function Panel({ title, titleId, meta, actions, children, className = '', flush = false, as: Tag = 'section', label }: PanelProps) {
  return (
    <Tag className={`ui-panel ${className}`.trim()} aria-labelledby={title && titleId ? titleId : undefined} aria-label={!title ? label : undefined}>
      {(title || actions) && (
        <div className="ui-panel__header">
          <div className="ui-panel__heading">
            {title && <h2 id={titleId}>{title}</h2>}
            {meta !== undefined && meta !== null && meta !== '' && <span className="ui-panel__meta">{meta}</span>}
          </div>
          {actions && <div className="ui-panel__actions">{actions}</div>}
        </div>
      )}
      <div className={`ui-panel__body ${flush ? 'ui-panel__body--flush' : ''}`.trim()}>{children}</div>
    </Tag>
  )
}
