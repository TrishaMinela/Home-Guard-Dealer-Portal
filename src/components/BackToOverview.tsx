import { Link } from 'react-router-dom'
import { dealerSectionHref } from './dealerDetailSections'

/** Returns to this dealer's Overview tab and the setup checklist. */
export function BackToOverview({ dealerId }: { dealerId: string }) {
  return (
    <Link className="back-to-overview" to={`${dealerSectionHref(dealerId, '')}#setup-checklist`}>
      <span className="back-to-overview__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M19 12H5" />
          <path d="M11 6 5 12l6 6" />
        </svg>
      </span>
      <span className="back-to-overview__copy">
        <strong>Back to Overview</strong>
        <small>Return to the dealer setup checklist.</small>
      </span>
    </Link>
  )
}
