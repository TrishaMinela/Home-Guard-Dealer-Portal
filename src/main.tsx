import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './App.css'
import { InviteLandingPage } from './components/InviteLandingPage'
import './styles/ui.css'

const root = document.getElementById('root')!
const devHarness = import.meta.env.DEV ? window.location.hash : ''
if (window.location.pathname === '/auth/invite/continue') {
  createRoot(root).render(<StrictMode><InviteLandingPage /></StrictMode>)
} else if (devHarness === '#appearance-harness' || devHarness === '#profile-nav-harness' || devHarness === '#admin-nav-harness' || devHarness === '#disable-dealer-harness' || devHarness === '#dealer-detail-preview' || devHarness === '#dealer-access-harness' || devHarness === '#dealer-portal-harness' || devHarness === '#admin-settings-harness' || devHarness === '#internal-users-harness' || devHarness === '#popup-harness' || devHarness === '#admin-shell-harness' || devHarness === '#media-library-harness') {
  const load = devHarness === '#media-library-harness'
    ? import('./mediaLibraryHarness.tsx').then(({ MediaLibraryHarness }) => <MediaLibraryHarness />)
    : devHarness === '#admin-shell-harness'
    ? import('./adminShellHarness.tsx').then(({ AdminShellHarness }) => <AdminShellHarness />)
    : devHarness === '#popup-harness'
    ? import('./popupHarness.tsx').then(({ PopupHarness }) => <PopupHarness />)
    : devHarness === '#internal-users-harness'
    ? import('./internalUsersHarness.tsx').then(({ InternalUsersHarness }) => <InternalUsersHarness />)
    : devHarness === '#admin-settings-harness'
    ? import('./adminSettingsHarness.tsx').then(({ AdminSettingsHarness }) => <AdminSettingsHarness />)
    : devHarness === '#dealer-portal-harness'
    ? import('./dealerPortalHarness.tsx').then(({ DealerPortalHarness }) => <DealerPortalHarness />)
    : devHarness === '#dealer-access-harness'
    ? import('./dealerAccessHarness.tsx').then(({ DealerAccessHarness }) => <DealerAccessHarness />)
    : devHarness === '#dealer-detail-preview'
    ? import('./dealerDetailPreviewHarness.tsx').then(({ DealerDetailPreviewHarness }) => <DealerDetailPreviewHarness />)
    : devHarness === '#disable-dealer-harness'
    ? import('./disableDealerHarness.tsx').then(({ DisableDealerHarness }) => <DisableDealerHarness />)
    : devHarness === '#admin-nav-harness'
    ? import('./appearanceAdminHarness.tsx').then(({ AdminNavHarness }) => <AdminNavHarness />)
    : import('./appearanceHarness.tsx').then(({ AppearanceHarness, ProfileNavHarness }) => (
      devHarness === '#profile-nav-harness'
        ? <ProfileNavHarness canEditAppearance={new URLSearchParams(window.location.search).get('role') === 'admin'} />
        : <AppearanceHarness />
    ))
  void load.then((page) => {
    createRoot(root).render(<StrictMode>{page}</StrictMode>)
  })
} else {
  void import('./App.tsx').then(({ default: App }) => {
    createRoot(root).render(<StrictMode><App /></StrictMode>)
  })
}
