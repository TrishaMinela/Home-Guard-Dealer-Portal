import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { PortalLayout } from './components/PortalLayout'
import type { DealerAccount } from './types/account'
import './App.css'

// Dev-only preview of the real dealer portal shell with synthetic data. Nothing here reaches a real dealer.
const logo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120"><rect width="320" height="120" fill="none"/><rect x="6" y="14" width="92" height="92" rx="18" fill="#0F6E6E"/><text x="52" y="72" text-anchor="middle" fill="#fff" font-size="34" font-family="Arial" font-weight="700">SD</text><text x="112" y="72" fill="#102418" font-size="30" font-family="Arial" font-weight="700">Sample Doors</text></svg>')}`

const sampleDealer = {
  id: '99999999-0000-4000-8000-000000000057',
  company_name: 'Sample Doors & Windows (TEST ONLY)',
  slug: 'sample-doors-test',
  primary_contact_name: 'Avery Sample',
  email: 'avery@sampledoors.example',
  phone: '555-0100',
  logo_url: logo,
  logo_light_url: null,
  logo_display: 'single',
  logo_placement: 'header',
  logo_header_variant: 'original',
  logo_pages_variant: 'original',
  logo_website_url: 'https://sampledoors.example/',
  website: 'https://sampledoors.example/',
  address: '100 Example Avenue',
  city: 'Springfield',
  state: 'IN',
  zip: '46000',
  primary_color: '#0F6E6E',
  secondary_color: '#111827',
  is_active: true,
  created_at: '2026-01-01T00:00:00.000Z',
  requested_slug: null,
  slug_request_status: null,
  slug_requested_at: null,
} satisfies DealerAccount

export function DealerPortalHarness() {
  const params = new URLSearchParams(window.location.search)
  const role = params.get('role') === 'member' ? 'member' : 'dealer_admin'
  const path = params.get('path') ?? '/company'
  const [dealer, setDealer] = useState<DealerAccount>(sampleDealer)
  return (
    <MemoryRouter initialEntries={[path]}>
      <PortalLayout
        dealer={dealer}
        dealerRole={role}
        userId={`harness-${role}`}
        email={role === 'member' ? 'member@sampledoors.example' : 'admin@sampledoors.example'}
        signOutError=""
        onSignOut={async () => undefined}
        onDealerUpdated={setDealer}
      />
    </MemoryRouter>
  )
}
