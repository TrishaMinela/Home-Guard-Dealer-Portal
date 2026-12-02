import { Link } from 'react-router-dom'

/** Shown instead of a Dealer Admin page when a Dealer Member opens its URL. The page itself is never mounted, so none of its data is requested. */
export function DealerAccessDenied() {
  return (
    <div className="page-content">
      <section className="content-card access-denied" role="alert" aria-labelledby="access-denied-title">
        <p className="eyebrow">Access denied</p>
        <h1 id="access-denied-title">This page is for Dealer Admins</h1>
        <p>Your Dealer Member account can use the Dashboard, Leads and Marketing Tools. Ask a Dealer Admin at your dealership if something here needs to change.</p>
        <Link className="button button--primary" to="/dashboard">Go to Dashboard</Link>
      </section>
    </div>
  )
}
