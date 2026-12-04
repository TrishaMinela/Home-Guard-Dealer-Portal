import { MemoryRouter } from 'react-router-dom'
import { AdminLayout } from './components/AdminLayout'
import './App.css'

// Dev-only preview of the real admin shell on Settings, with every Supabase request answered by the test.
// ?role=super opens it as a Super Admin; ?tab=main-hgi-branding starts on the Main HGI Branding Studio tab.
export function AdminSettingsHarness() {
  const params = new URLSearchParams(window.location.search)
  const superAdmin = params.get('role') === 'super'
  const start = params.get('tab') === 'main-hgi-branding' ? '/admin/settings/main-hgi-branding' : '/admin/settings'
  return (
    <MemoryRouter initialEntries={[start]}>
      <AdminLayout
        email="admin@example.test"
        displayName="Sample Admin"
        isInternalBillingAdmin
        isBillingAccessManager={superAdmin}
        signOutError=""
        onSignOut={async () => {}}
      />
    </MemoryRouter>
  )
}
