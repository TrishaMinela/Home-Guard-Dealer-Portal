import type { ReactNode } from 'react'

export function EmptyState({ title, children, icon, action }: { title: ReactNode; children?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ui-state ui-state--empty">
      {icon && <span className="ui-state__icon" aria-hidden="true">{icon}</span>}
      <p className="ui-state__title">{title}</p>
      {children && <p className="ui-state__body">{children}</p>}
      {action}
    </div>
  )
}

export function LoadingState({ children = 'Loading…' }: { children?: ReactNode }) {
  return (
    <div className="ui-state ui-state--loading" role="status" aria-live="polite">
      <span className="ui-spinner" aria-hidden="true" />
      <p className="ui-state__body">{children}</p>
    </div>
  )
}

export function ErrorState({ children }: { children: ReactNode }) {
  return (
    <div className="ui-state ui-state--error" role="alert">
      <p className="ui-state__body">{children}</p>
    </div>
  )
}
