import type { ReactNode } from 'react'

/** Slim row above a table: search and filters on the left, actions on the right. */
export function Toolbar({ children, actions, label }: { children: ReactNode; actions?: ReactNode; label?: string }) {
  return (
    <div className="ui-toolbar" role="group" aria-label={label}>
      <div className="ui-toolbar__filters">{children}</div>
      {actions && <div className="ui-toolbar__actions">{actions}</div>}
    </div>
  )
}

type SearchFieldProps = {
  id: string
  label: string
  value: string
  placeholder?: string
  onChange: (value: string) => void
}

export function SearchField({ id, label, value, placeholder, onChange }: SearchFieldProps) {
  return (
    <div className="ui-search">
      <label className="ui-visually-hidden" htmlFor={id}>{label}</label>
      <svg className="ui-search__icon" viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.3 3.3" /></svg>
      <input id={id} type="search" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </div>
  )
}
