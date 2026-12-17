import { Link, useLocation } from 'react-router-dom'
import { mobileBackTarget } from '../utils/mobileBackTarget'

export function MobileBackLink({ canViewBilling = false }: { canViewBilling?: boolean }) {
  const target = mobileBackTarget(useLocation().pathname, canViewBilling)
  if (!target) return null
  return (
    <Link to={target} className="mobile-back" aria-label="Back">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 12H4m7-7-7 7 7 7" />
      </svg>
    </Link>
  )
}
