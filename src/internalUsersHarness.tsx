import { BrowserRouter } from 'react-router-dom'
import { AdminLayout } from './components/AdminLayout'
import './App.css'
import './styles/dealerDetail.css'

// Dev-only preview of the real Super Admin shell with synthetic data. The browser test script
// supplies a fake session and a fake /api/internal-users, so nothing real is read or sent.
// ?role=super (default) | billing | rep chooses which admin the shell pretends to be.
export function InternalUsersHarness() {
  const role = new URLSearchParams(window.location.search).get('role') ?? 'super'
  return (
    <BrowserRouter>
      <AdminLayout
        email="preview.admin@example.test"
        displayName="Preview Admin"
        isInternalBillingAdmin={role !== 'rep'}
        isBillingAccessManager={role === 'super'}
        signOutError=""
        onSignOut={async () => undefined}
      />
    </BrowserRouter>
  )
}
