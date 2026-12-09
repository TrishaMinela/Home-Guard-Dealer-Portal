import { MemoryRouter } from 'react-router-dom'
import { AdminLayout } from './components/AdminLayout'
import './App.css'

/**
 * Dev-only preview of the real Home Guard admin shell (sidebar and routes) for a chosen internal role.
 * ?role=super (Super Admin), billing (Billing Admin) or rep (HGI Representative); ?path= the starting page.
 * Data requests go to the configured Supabase URL; browser tests answer them locally with synthetic data.
 */
export function AdminShellHarness() {
  const params = new URLSearchParams(window.location.search)
  const role = params.get('role')
  const path = params.get('path') ?? '/admin'
  return (
    <MemoryRouter initialEntries={[path]}>
      <AdminLayout
        email={`${role ?? 'rep'}@harness.example`}
        isBillingAccessManager={role === 'super'}
        isInternalBillingAdmin={role === 'billing'}
        signOutError=""
        onSignOut={async () => undefined}
      />
    </MemoryRouter>
  )
}
