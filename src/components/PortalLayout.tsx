import { useEffect, useState } from 'react'
import { Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { useLeads } from '../hooks/useLeads'
import { DashboardPage } from '../pages/DashboardPage'
import { LeadsPage } from '../pages/LeadsPage'
import { MarketingToolsPage } from '../pages/MarketingToolsPage'
import { DealerCompanyProfilePage } from '../pages/DealerCompanyProfilePage'
import { BrandingStudioPage } from '../pages/BrandingStudioPage'
import { DealerSettingsPage } from '../pages/DealerSettingsPage'
import { DealerTeamPage } from '../pages/DealerTeamPage'
import { MediaLibraryPage } from '../pages/MediaLibraryPage'
import type { DealerAccount } from '../types/account'
import { MobileBackLink } from './MobileBackLink'
import { NavIcon } from './NavIcon'
import { WelcomeTutorialProvider, type TutorialPersistence } from './WelcomeTutorial'
import { NotificationLauncher, type PortalNotification } from './NotificationLauncher'
import { dealerInitials } from '../utils/dealerBrand'
import { sameDealer } from '../utils/dealerResourceAccess'
import { dealerNavigation, isDealerAdmin } from '../utils/dealerPortalNavigation'
import { DealerAccessDenied } from './DealerAccessDenied'
import { useInviteLinkRequests } from '../features/invite-requests/useInviteLinkRequests'


type PortalLayoutProps = {
  dealer: DealerAccount
  dealerRole: 'dealer_admin' | 'member'
  userId?: string
  /** Welcome tutorial state saved on the signed-in user. Omitted = never opens by itself. */
  tutorial?: TutorialPersistence
  email: string
  signOutError: string
  onSignOut: () => Promise<void>
  onDealerUpdated: (dealer: DealerAccount) => void
}

export function PortalLayout({
  dealer,
  dealerRole,
  userId,
  tutorial,
  email,
  signOutError,
  onSignOut,
  onDealerUpdated,
}: PortalLayoutProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  // Escape closes the phone navigation drawer.
  useEffect(() => {
    if (!isMenuOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog:modal')) setIsMenuOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isMenuOpen])
  const initials = dealerInitials(dealer.company_name)
  const isAdmin = isDealerAdmin(dealerRole)
  const navigation = dealerNavigation(dealerRole)
  const leadData = useLeads(dealer.id)
  // Only this dealership's leads, even if a response ever contained another dealer's row (RLS already scopes it).
  // Invitation link requests for this dealership: Dealer Admins only (row-level security enforces the same rule).
  const inviteRequests = useInviteLinkRequests(isAdmin ? 'dealer' : null, dealer.id)
  const leadNotifications: PortalNotification[] = leadData.leads
    .filter((lead) => sameDealer(lead.dealer_id, dealer.id) && lead.status.trim().toLowerCase() === 'new')
    .map((lead) => ({
      id: `lead-${lead.id}`,
      type: 'lead',
      title: 'New Lead',
      message: `${lead.first_name} ${lead.last_name} submitted a request`,
      actionLabel: 'View Lead',
      path: `/leads/${lead.id}`,
      occurredAt: lead.created_at,
    }))
  const notifications = [...leadNotifications, ...inviteRequests.notifications]

  return (
    <WelcomeTutorialProvider role={dealerRole} userId={userId} persistence={tutorial}>
    <div className="portal-shell">
      <header className="mobile-header mobile-header--admin">
        <button
          className="menu-button"
          type="button"
          aria-label="Open navigation"
          aria-expanded={isMenuOpen}
          onClick={() => setIsMenuOpen(true)}
        >
          <span />
          <span />
          <span />
        </button>
        <MobileBackLink />
        <div className="brand-lockup brand-lockup--compact">
          <div className="brand-mark brand-mark--admin" aria-hidden="true">HG</div>
          <span className="brand-name">Home Guard Dealer Portal</span>
        </div>
      </header>

      <button
        className={`sidebar-overlay ${isMenuOpen ? 'is-visible' : ''}`}
        type="button"
        aria-label="Close navigation"
        onClick={() => setIsMenuOpen(false)}
      />

      <aside className={`sidebar ${isMenuOpen ? 'is-open' : ''}`}>
        <div className="sidebar__brand">
          <div className="brand-lockup">
            <div className="brand-mark brand-mark--admin" aria-hidden="true">HG</div>
            <div>
              <span className="brand-name">Home Guard</span>
              <span className="brand-subtitle">Dealer Portal</span>
            </div>
          </div>
          <button
            className="sidebar-close"
            type="button"
            aria-label="Close navigation"
            onClick={() => setIsMenuOpen(false)}
          >
            ×
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Portal navigation">
          <span className="sidebar-nav__label">Menu</span>
          {navigation.map((item) => (
            <NavLink
              className={({ isActive }) =>
                `sidebar-nav__link ${isActive ? 'is-active' : ''}`
              }
              key={item.path}
              to={item.path}
              onClick={() => setIsMenuOpen(false)}
            >
              <NavIcon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-account">
          <div className="dealer-avatar" aria-hidden="true">
            {initials}
          </div>
          <div className="sidebar-account__details">
            <strong>{dealer.company_name}</strong>
            <span title={email}>{email}</span>
          </div>
          {signOutError && (
            <p className="message message--error">{signOutError}</p>
          )}
          <button
            className="button button--secondary button--full"
            type="button"
            onClick={() => void onSignOut()}
          >
            Sign Out
          </button>
        </div>
      </aside>

      <main className="portal-main">
        <Routes>
          <Route
            path="/dashboard"
            element={<DashboardPage dealerId={dealer.id} dealerName={dealer.company_name} {...leadData} />}
          />
          <Route path="/leads/:leadId?" element={<LeadsPage {...leadData} dealerId={dealer.id} dealerSlug={dealer.slug} dealerName={dealer.company_name} />} />
          <Route
            path="/marketing"
            element={isAdmin
              ? <MarketingToolsPage dealer={dealer} />
              : <MarketingToolsPage dealer={dealer} logoManagementHref="" logoManagementLabel="Ask a Dealer Admin at your dealership to add a logo." />}
          />
          {/* Dealer Admin pages. A Dealer Member gets Access Denied and the page is never mounted, so its data is never fetched. */}
          <Route
            path="/company"
            element={isAdmin ? (
              <DealerCompanyProfilePage
                dealer={dealer}
                canEditAppearance={isAdmin}
                canEditProfile={isAdmin}
                onDealerUpdated={onDealerUpdated}
              />
            ) : <DealerAccessDenied />}
          />
          <Route
            path="/company/branding"
            element={isAdmin ? (
              <BrandingStudioPage
                mode="dealer"
                dealer={dealer}
                canEditAppearance={isAdmin}
                backTo="/company"
                onDealerUpdated={onDealerUpdated}
              />
            ) : <DealerAccessDenied />}
          />
          {/* Team Management: Dealer Admins only. The server and database enforce the same rule and pick the dealership themselves. */}
          <Route path="/company/team" element={isAdmin ? <DealerTeamPage dealerName={dealer.company_name} /> : <DealerAccessDenied />} />
          <Route path="/media" element={isAdmin ? <MediaLibraryPage scope={{ kind: 'dealer', dealerId: dealer.id, dealerName: dealer.company_name }} /> : <DealerAccessDenied />} />
          <Route path="/settings" element={isAdmin ? <DealerSettingsPage email={email} /> : <DealerAccessDenied />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </main>
      <NotificationLauncher notifications={notifications} error={inviteRequests.error} onNotificationOpen={inviteRequests.markAsRead} />
    </div>
    </WelcomeTutorialProvider>
  )
}
