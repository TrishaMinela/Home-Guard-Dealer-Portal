import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { PortalLayout } from './components/PortalLayout'
import type { DealerAccount } from './types/account'
import './App.css'

// Dev-only preview of the real dealer portal shell with synthetic data. Nothing here reaches a real dealer.
const logo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120"><rect width="320" height="120" fill="none"/><rect x="6" y="14" width="92" height="92" rx="18" fill="#0F6E6E"/><text x="52" y="72" text-anchor="middle" fill="#fff" font-size="34" font-family="Arial" font-weight="700">SD</text><text x="112" y="72" fill="#102418" font-size="30" font-family="Arial" font-weight="700">Sample Doors</text></svg>')}`

const svg = (body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120"><rect width="320" height="120" fill="none"/>${body}</svg>`)}`
const mark = (badge: string, text: string, ink: string) => svg(`<rect x="6" y="14" width="92" height="92" rx="18" fill="${badge}"/><text x="52" y="72" text-anchor="middle" fill="${badge === ink ? (ink === '#ffffff' ? '#111827' : '#ffffff') : '#ffffff'}" font-size="34" font-family="Arial" font-weight="700">SD</text><text x="112" y="72" fill="${ink}" font-size="30" font-family="Arial" font-weight="700">${text}</text>`)
const whiteLogo = mark('#ffffff', 'Sample Doors', '#ffffff')
const blackLogo = mark('#000000', 'Sample Doors', '#000000')
const partner = svg('<circle cx="52" cy="60" r="44" fill="#C2410C"/><text x="112" y="72" fill="#7C2D12" font-size="30" font-family="Arial" font-weight="700">Partner Co</text>')
const partnerWhite = svg('<circle cx="52" cy="60" r="44" fill="#ffffff"/><text x="112" y="72" fill="#ffffff" font-size="30" font-family="Arial" font-weight="700">Partner Co</text>')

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

// ?fixture=legacy mirrors a dealer saved before explicit logo choices existed (variants unset, header placement,
// dark header, readable generated white). ?fixture=dual: Logo 1 header White (logo_pages_variant), hero Black
// (logo_header_variant), spot Hero; a second logo with a white file and no black file.
const fixtures: Record<string, Partial<DealerAccount>> = {
  legacy: {
    logo_header_variant: null,
    logo_pages_variant: null,
    logo_generated_light_url: whiteLogo,
    logo_generated_light_usable: true,
  },
  dual: {
    logo_display: 'dual',
    logo_placement: 'hero',
    logo_header_variant: 'black',
    logo_pages_variant: 'white',
    logo_generated_light_url: whiteLogo,
    logo_generated_light_usable: true,
    logo_generated_black_url: blackLogo,
    logo_generated_black_usable: true,
    logo_secondary_url: partner,
    logo_secondary_generated_light_url: partnerWhite,
    logo_secondary_generated_light_usable: true,
    logo_secondary_header_variant: 'original',
    logo_secondary_pages_variant: null,
  },
  empty: {
    logo_url: null,
    logo_header_variant: null,
    logo_pages_variant: null,
  },
}

export function DealerPortalHarness() {
  const params = new URLSearchParams(window.location.search)
  const role = params.get('role') === 'member' ? 'member' : 'dealer_admin'
  const path = params.get('path') ?? '/company'
  const fixture = fixtures[params.get('fixture') ?? ''] ?? {}
  const [dealer, setDealer] = useState<DealerAccount>({ ...sampleDealer, ...fixture })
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
