import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getDealerVisualizerDisplayUrl } from '../config/visualizer'
import type { AdminDataState, AdminDealer } from '../types/admin'
import { dateStamp, exportCsv, type CsvColumn } from '../utils/csvExport'
import { dealerVisualizerStatus } from '../utils/dealerDirectory'
import { dealerInitials } from '../utils/dealerBrand'
import '../styles/dealersDirectory.css'
import { PageTitleRow } from '../components/ui'

const dealerExportColumns: CsvColumn<AdminDealer>[] = [
  { header: 'Company Name', value: (dealer) => dealer.company_name },
  { header: 'Slug', value: (dealer) => dealer.slug },
  { header: 'Primary Contact', value: (dealer) => dealer.primary_contact_name },
  { header: 'Email', value: (dealer) => dealer.email },
  { header: 'Phone', value: (dealer) => dealer.phone },
  { header: 'Website', value: (dealer) => dealer.website },
  { header: 'Address', value: (dealer) => dealer.address },
  { header: 'City', value: (dealer) => dealer.city },
  { header: 'State', value: (dealer) => dealer.state },
  { header: 'ZIP', value: (dealer) => dealer.zip },
  { header: 'Primary Brand Color', value: (dealer) => dealer.primary_color },
  { header: 'Secondary Brand Color', value: (dealer) => dealer.secondary_color },
  { header: 'Primary Logo URL', value: (dealer) => dealer.logo_url },
  { header: 'Light Logo URL', value: (dealer) => dealer.logo_light_url },
  { header: 'Status', value: (dealer) => dealer.is_active ? 'Active' : 'Disabled' },
  { header: 'Requested Slug', value: (dealer) => dealer.requested_slug },
  { header: 'Slug Request Status', value: (dealer) => dealer.slug_request_status },
  { header: 'Created Date', value: (dealer) => dealer.created_at.slice(0, 10) },
]

type AdminDealersPageProps = AdminDataState & {
  successMessage: string
  onClearSuccess: () => void
}

function ChevronRight() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m9 6 6 6-6 6" />
    </svg>
  )
}

function withoutProtocol(url: string) {
  return url.replace(/^https?:\/\//, '')
}

export function AdminDealersPage({
  dealers,
  isLoading,
  error,
  successMessage,
  onClearSuccess,
}: AdminDealersPageProps) {
  const [statusFilter, setStatusFilter] = useState('all')
  const filteredDealers = dealers.filter((dealer) => {
    if (statusFilter === 'active') return dealer.is_active
    if (statusFilter === 'disabled') return !dealer.is_active
    return true
  })
  const countText = filteredDealers.length === dealers.length
    ? `${dealers.length} ${dealers.length === 1 ? 'dealer' : 'dealers'}`
    : `${filteredDealers.length} of ${dealers.length} dealers`

  return (
    <div className="page-content dealer-directory-page">
      <header className="page-header admin-page-header page-header--with-action">
        <div>
          <PageTitleRow><h1>Dealers</h1></PageTitleRow>
          <p>Manage dealerships with their own branded Door Builder and Visualizer. Select a dealer to view its setup, branding, leads, and integrations.</p>
        </div>
        <Link
          className="button button--primary"
          to="/admin/dealers/new"
          onClick={onClearSuccess}
        >
          Add Dealer
        </Link>
      </header>

      {successMessage && (
        <div className="portal-alert portal-alert--success" role="status">
          {successMessage}
        </div>
      )}

      <section className="content-card leads-card" aria-label="Dealer list">
        <div className="dealer-list-toolbar">
          <button
            className="button button--outline"
            type="button"
            disabled={isLoading || Boolean(error) || filteredDealers.length === 0}
            onClick={() => exportCsv(`home-guard-dealers-${dateStamp()}.csv`, filteredDealers, dealerExportColumns)}
          >
            Export Dealers
          </button>
          <div className="filter-field">
            <label htmlFor="dealer-status-filter">Status</label>
            <select
              id="dealer-status-filter"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>
        </div>
        {isLoading && <div className="data-state">Loading dealers...</div>}
        {!isLoading && error && <div className="data-state data-state--error" role="alert">{error}</div>}
        {!isLoading && !error && dealers.length === 0 && <div className="data-state">No dealers yet.</div>}
        {!isLoading && !error && dealers.length > 0 && filteredDealers.length === 0 && (
          <div className="data-state">No dealers match this status.</div>
        )}
        {!isLoading && !error && filteredDealers.length > 0 && (
          <>
            <p className="dealer-directory__count" role="status">{countText}</p>
            <div className="dealer-directory__head" aria-hidden="true">
              <span>Dealer</span>
              <span>Primary contact</span>
              <span>Status</span>
            </div>
            <ul className="dealer-directory" aria-label="Dealers">
              {filteredDealers.map((dealer) => {
                const visualizer = dealerVisualizerStatus(dealer)
                const relationId = `dealer-relation-${dealer.id}`
                const contactLine = [dealer.email, dealer.phone].filter(Boolean).join(' · ')
                return (
                  <li className={`dealer-entry${dealer.is_active ? '' : ' dealer-entry--disabled'}`} key={dealer.id}>
                    <div className="dealer-entry__main">
                      <span className="dealer-entry__avatar" aria-hidden="true">{dealerInitials(dealer.company_name)}</span>
                      {/* One real link per entry. Its ::after stretches over the whole entry, so the row is one target. */}
                      <Link
                        className="dealer-entry__link"
                        to={`/admin/dealers/${dealer.id}`}
                        aria-describedby={relationId}
                        onClick={onClearSuccess}
                      >
                        {dealer.company_name}
                      </Link>
                      <p className="dealer-entry__relation" id={relationId}>
                        <span>{visualizer.label}</span>
                        {dealer.slug.trim() && <span className="dealer-entry__url">{withoutProtocol(getDealerVisualizerDisplayUrl(dealer.slug.trim()))}</span>}
                      </p>
                      {(visualizer.note || dealer.slug_request_status === 'pending') && (
                        <p className="dealer-entry__notes">
                          {visualizer.note && <span className="dealer-entry__note">{visualizer.note}</span>}
                          {dealer.slug_request_status === 'pending' && (
                            <span className="status-badge status-badge--pending-url">URL Request Pending</span>
                          )}
                        </p>
                      )}
                    </div>
                    <div className="dealer-entry__contact">
                      <span className="dealer-entry__contact-name">{dealer.primary_contact_name || '—'}</span>
                      {contactLine && <span className="dealer-entry__contact-line">{contactLine}</span>}
                    </div>
                    <div className="dealer-entry__status">
                      <span className={`status-badge ${dealer.is_active ? 'status-badge--active' : 'status-badge--inactive'}`}>
                        {dealer.is_active ? 'Active' : 'Disabled'}
                      </span>
                    </div>
                    <span className="dealer-entry__action" aria-hidden="true">
                      <span className="dealer-entry__action-text">View Dealer</span>
                      <ChevronRight />
                    </span>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
