import type { ReactNode } from 'react'

export type KpiItem = {
  label: string
  value: ReactNode
  detail?: ReactNode
  /** Draws attention (accent rule) when the number needs action. */
  tone?: 'default' | 'attention'
}

/** One compact strip of key numbers instead of a grid of large cards. */
export function KpiStrip({ items, label, itemClassName = '' }: { items: KpiItem[]; label: string; itemClassName?: string }) {
  return (
    <section className="ui-kpis" aria-label={label}>
      {items.map((item) => (
        <article className={`ui-kpi ${itemClassName} ${item.tone === 'attention' ? 'ui-kpi--attention' : ''}`.replace(/\s+/g, ' ').trim()} key={item.label}>
          <p className="ui-kpi__label">{item.label}</p>
          <strong className="ui-kpi__value">{item.value}</strong>
          {item.detail && <small className="ui-kpi__detail">{item.detail}</small>}
        </article>
      ))}
    </section>
  )
}
