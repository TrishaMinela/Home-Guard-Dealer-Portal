import type { ReactNode } from 'react'

type PageHeaderProps = {
  title: ReactNode
  /** One short line under the title. */
  description?: ReactNode
  /** Small context above the title, e.g. a breadcrumb. */
  context?: ReactNode
  /** Status chips shown next to the title. */
  status?: ReactNode
  /** Buttons and links on the right. */
  actions?: ReactNode
  titleId?: string
  /** A help control (e.g. the tutorial ⓘ button), shown inline right after the title. */
  help?: ReactNode
}

/** Compact Close-style page header: title, optional status chips, contextual actions on the right. */
export function PageHeader({ title, description, context, status, actions, titleId, help }: PageHeaderProps) {
  return (
    <header className={help ? 'ui-page-header page-header' : 'ui-page-header'}>
      <div className="ui-page-header__main">
        {context && <div className="ui-page-header__context">{context}</div>}
        <div className="ui-page-header__title-row">
          <h1 id={titleId}>{title}</h1>
          {help}
          {status && <div className="ui-page-header__status">{status}</div>}
        </div>
        {description && <p className="ui-page-header__description">{description}</p>}
      </div>
      {actions && <div className="ui-page-header__actions">{actions}</div>}
    </header>
  )
}
