import { Link } from 'react-router-dom'
import { dealerSectionHref } from './dealerDetailSections'

/** Returns to this dealer's Overview tab and the setup checklist. */
export function BackToOverview({ dealerId }: { dealerId: string }) {
  return (
    <div className="back-to-overview">
      <Link className="button button--outline" to={`${dealerSectionHref(dealerId, '')}#setup-checklist`}>
        ← Back to Overview
      </Link>
    </div>
  )
}
