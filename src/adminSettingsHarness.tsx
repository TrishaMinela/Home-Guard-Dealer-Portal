import { MemoryRouter } from 'react-router-dom'
import { AdminLayout } from './components/AdminLayout'
import './App.css'

// Dev-only preview of the real Super Admin shell on Settings, with every Supabase request answered by the test.
export function AdminSettingsHarness() {
  return (
    <MemoryRouter initialEntries={['/admin/settings']}>
      <AdminLayout
        email="admin@example.test"
        displayName="Sample Admin"
        isInternalBillingAdmin
        isBillingAccessManager={false}
        signOutError=""
        onSignOut={async () => {}}
      />
    </MemoryRouter>
  )
}
