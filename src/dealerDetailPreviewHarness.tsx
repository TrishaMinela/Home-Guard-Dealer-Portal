import type { ComponentProps } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AdminDealerMarketingTools } from './components/AdminDealerMarketingTools'
import { DealerCrmIntegrations } from './components/DealerCrmIntegrations'
import { DealerUserAccess } from './components/DealerUserAccess'
import { DoorBuilderLeadWebhook, type WebhookTestResult } from './components/DoorBuilderLeadWebhook'
import { buildSampleZapierLead, DEFAULT_SAMPLE_CONTACT, doorBuilderLeadSource, ZAPIER_TEST_ACCEPTED_NOTE } from './utils/doorBuilderZapierPayload'
import { AdminMarketingBannersPage } from './pages/AdminMarketingBannersPage'
import { AdminDealersPage } from './pages/AdminDealersPage'
import { AdminLeadsPage } from './pages/AdminLeadsPage'
import { DealerDetailPage } from './pages/DealerDetailPage'
import type { ManagedEmbedOrigin } from './features/visualizer-install/EmbedOriginManager'
import type { EmbedAvailabilityState } from './features/visualizer-install/embedAvailability'
import type { AdminDealer } from './types/admin'
import type { Lead } from './types/lead'
import './App.css'
import './styles/dealerDetail.css'

const dealer = {
  id: '6f2c1a40-8b1e-4d3a-9c77-1a2b3c4d5e6f',
  company_name: 'Harbor & Pine Windows',
  slug: 'harbor-pine',
  primary_contact_name: 'Avery Lane',
  email: 'avery@harborpine.example',
  phone: '555-0148',
  logo_url: 'https://example.com/original.png',
  logo_light_url: 'https://example.com/white.png',
  logo_black_url: null,
  logo_header_variant: 'original',
  logo_pages_variant: 'white',
  website: 'https://harborpine.example',
  address: '18 Harbor Street',
  city: 'Portland',
  state: 'ME',
  zip: '04101',
  primary_color: '#0F6E6E',
  secondary_color: '#111827',
  heading_font_family: 'Inter',
  body_font_family: null,
  is_active: true,
  created_at: '2023-03-12T15:00:00.000Z',
  requested_slug: null,
  slug_request_status: null,
  slug_requested_at: null,
} satisfies AdminDealer

// Synthetic dealers for the directory preview. Nothing here is a real dealer.
const otherDealers: AdminDealer[] = [
  {
    ...dealer,
    id: '7a3d2b51-9c2f-4e4b-8d88-2b3c4d5e6f70',
    company_name: 'Lakeview Entry Doors',
    slug: 'lakeview-entry',
    primary_contact_name: 'Morgan Ellis',
    email: 'morgan@lakeview.example',
    phone: '555-0192',
    website: 'https://lakeview.example',
    created_at: '2023-06-02T15:00:00.000Z',
    slug_request_status: 'pending',
    requested_slug: 'lakeview-doors',
    slug_requested_at: '2026-11-20T15:00:00.000Z',
  },
  {
    ...dealer,
    id: '8b4e3c62-0d3a-4f5c-9e99-3c4d5e6f7081',
    company_name: 'Summit Glass & Door',
    slug: 'summit-glass',
    primary_contact_name: null,
    email: null,
    phone: null,
    logo_url: null,
    logo_light_url: null,
    created_at: '2024-01-18T15:00:00.000Z',
  },
  {
    ...dealer,
    id: '9c5f4d73-1e4b-4a6d-8faa-4d5e6f708192',
    company_name: 'Cedar Ridge Windows',
    slug: 'cedar-ridge',
    primary_contact_name: 'Sam Rivera',
    email: 'sam@cedarridge.example',
    phone: '555-0117',
    is_active: false,
    created_at: '2022-09-30T15:00:00.000Z',
  },
]
const harnessDealers: AdminDealer[] = [dealer, ...otherDealers]

function syntheticLead(index: number, dealerId: string, first: string, last: string): Lead {
  const stamp = new Date(Date.UTC(2026, 10, 20 - index, 15)).toISOString()
  return {
    id: `00000000-0000-4000-8000-00000000010${index}`, submission_id: null, dealer_id: dealerId,
    first_name: first, last_name: last, email: `${first.toLowerCase()}.${last.toLowerCase()}@example.test`, phone: `555-010${index}`,
    address: null, city: 'Springfield', state: 'IN', zip: `4600${index}`, preferred_contact_method: 'email', project_timeline: null,
    comments: null, status: 'new', source: 'visualizer', visualizer_url: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null,
    door_configuration: null, created_at: stamp, updated_at: stamp,
  }
}
const harnessLeads: Lead[] = [
  syntheticLead(1, dealer.id, 'Pat', 'Harbor'),
  syntheticLead(2, dealer.id, 'Dana', 'Pine'),
  syntheticLead(3, otherDealers[0].id, 'Lee', 'Lakeview'),
]

const samplePayload = buildSampleZapierLead({
  contact: { ...DEFAULT_SAMPLE_CONTACT, note: '' },
  dealer: {
    slug: dealer.slug,
    companyName: dealer.company_name,
    leadSource: doorBuilderLeadSource(dealer.slug),
  },
  submittedAt: '2026-11-30T16:14:00.000Z',
})

function mockTestResult(accepted: boolean): WebhookTestResult {
  return accepted
    ? {
      accepted: true,
      httpStatus: 200,
      testedAt: '2026-11-30T16:14:00.000Z',
      message: ZAPIER_TEST_ACCEPTED_NOTE,
      zapierStatus: 'success',
      zapierId: '019a1b2c-sample-test',
      payload: samplePayload,
    }
    : {
      accepted: false,
      httpStatus: 500,
      testedAt: '2026-11-30T16:14:00.000Z',
      message: 'Zapier did not accept the test (HTTP 500). No lead was saved, and no other systems were contacted.',
      zapierStatus: null,
      zapierId: null,
      payload: samplePayload,
    }
}

function webhookPreview(outcome: 'success' | 'failure' | null): ComponentProps<typeof DoorBuilderLeadWebhook>['preview'] {
  const result = mockTestResult(outcome !== 'failure')
  return {
    encryptionConfigured: true,
    webhook: {
      status: 'configured',
      maskedUrl: 'https://hooks.zapier.com/hooks/catch/••••/••••',
      updatedAt: '2025-01-16T15:00:00.000Z',
      lastSuccessAt: '2025-11-20T18:04:00.000Z',
      lastSuccessHttpStatus: 200,
      lastFailureAt: null,
      lastFailureHttpStatus: null,
      lastTestAt: '2025-11-18T12:00:00.000Z',
      lastTestHttpStatus: 200,
    },
    audit: [
      {
        id: 'audit-1',
        action: 'tested',
        maskedUrl: 'https://hooks.zapier.com/hooks/catch/••••/••••',
        httpStatus: outcome === 'failure' ? 500 : 200,
        createdAt: '2025-11-18T12:00:00.000Z',
      },
    ],
    samplePayload,
    initialTestResult: outcome ? result : undefined,
    runMockTest: () => ({ encryptionConfigured: true, test: result, samplePayload }),
  }
}

const crmPreview: ComponentProps<typeof DealerCrmIntegrations>['preview'] = {
  encryptionConfigured: true,
  optaDeliveryAvailable: false,
  integrations: [
    {
      id: 'crm-opta',
      dealerId: dealer.id,
      provider: 'opta',
      state: 'test',
      fieldMapping: { email: 'customer.email' },
      hasCredentials: true,
      createdAt: '2024-06-01T00:00:00.000Z',
      updatedAt: '2025-01-16T00:00:00.000Z',
    },
  ],
}

const userPreview: ComponentProps<typeof DealerUserAccess>['previewUsers'] = [
  {
    name: 'Avery Lane',
    email: 'avery@harborpine.example',
    status: 'active',
    role: 'dealer_admin',
    accessGrantedAt: '2024-04-02T15:00:00.000Z',
    invitedAt: null,
    lastSignInAt: '2025-11-02T14:10:00.000Z',
  },
  {
    name: 'Jordan Blake',
    email: 'jordan@harborpine.example',
    status: 'active',
    role: 'member',
    accessGrantedAt: '2024-08-19T15:00:00.000Z',
    invitedAt: null,
    lastSignInAt: '2025-10-28T09:40:00.000Z',
  },
]

/** Marketing Tools preview data for the dealer in ?dealer= (the first synthetic dealer by default), so its banners and embed code use that dealer's slug. */
// Synthetic logos and colors for Marketing Banners > Customize for a Dealer. Nothing here is a real dealer.
const bannerLogo = (fill: string, ink: string, text: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="160" viewBox="0 0 600 160"><rect width="600" height="160" fill="none"/><rect x="8" y="16" width="128" height="128" rx="24" fill="${fill}"/><text x="72" y="98" text-anchor="middle" fill="${fill === '#ffffff' ? '#111827' : '#ffffff'}" font-size="48" font-family="Arial" font-weight="700">HP</text><text x="156" y="98" fill="${ink}" font-size="44" font-family="Arial" font-weight="700">${text}</text></svg>`)}`

async function harnessBannerDealer(dealerId: string): Promise<AdminDealer> {
  const found = harnessDealers.find((item) => item.id === dealerId)
  if (!found) throw new Error('Dealer not found.')
  const primaryOnly = found.id !== dealer.id
  return {
    ...found,
    logo_url: bannerLogo('#0F6E6E', '#102418', found.company_name.split(' ')[0] ?? 'Dealer'),
    logo_light_url: bannerLogo('#ffffff', '#ffffff', found.company_name.split(' ')[0] ?? 'Dealer'),
    logo_generated_light_url: null,
    // Harbor & Pine has a custom Accent Color; the others follow their Button color (Match Button Color).
    door_builder_appearance: primaryOnly ? null : { accentColor: '#c2410c' },
  }
}

function marketingPreview(): ComponentProps<typeof AdminDealerMarketingTools>['previewDealer'] {
  const id = new URLSearchParams(window.location.search).get('dealer')
  return harnessDealers.find((item) => item.id === id) ?? dealer
}

function previewStartsOnLeads() {
  const params = new URLSearchParams(window.location.search)
  const webhookTest = params.get('webhookTest')
  return params.get('section') === 'leads' || webhookTest === 'success' || webhookTest === 'failure'
}

function installDealers(dealers: AdminDealer[]) {
  const params = new URLSearchParams(window.location.search)
  const install = params.get('install')
  if (install !== 'euro-tech' && install !== 'psw') return dealers
  const id = params.get('dealer') ?? dealer.id
  return dealers.map((item) => item.id === id ? {
    ...item,
    slug: install,
    company_name: install === 'psw' ? 'Prairie Home Alliance (TEST ONLY)' : 'Eurotech (TEST ONLY)',
    primary_color: install === 'psw' ? '#1D4E89' : '#0B3A5B',
    secondary_color: install === 'psw' ? '#12233D' : '#C4A35A',
    logo_url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="140" height="36" viewBox="0 0 140 36"><rect width="140" height="36" rx="6" fill="${install === 'psw' ? '#1D4E89' : '#0B3A5B'}"/><text x="70" y="24" text-anchor="middle" fill="#ffffff" font-size="14" font-family="Arial" font-weight="700">${install === 'psw' ? 'PSW' : 'Eurotech'}</text></svg>`)}`,
  } : item)
}

function previewAvailability(): EmbedAvailabilityState {
  const value = new URLSearchParams(window.location.search).get('availability')
  if (value === 'not_deployed' || value === 'not_verified' || value === 'domain_approval_required' || value === 'available') return value
  return 'not_deployed'
}

function previewEmbedOrigins(): ManagedEmbedOrigin[] {
  const params = new URLSearchParams(window.location.search)
  if (params.get('domains') !== 'example') return []
  const install = params.get('install') === 'psw' ? 'psw' : 'euro-tech'
  const host = install === 'psw' ? 'https://psw.example' : 'https://eurotech.example'
  return [{
    id: '00000000-0000-4000-8000-0000000000aa',
    origin: host,
    status: 'pending_release',
    statusLabel: 'Recorded in Portal — not enforced',
    createdAt: '2026-12-16T13:00:00.000Z',
  }]
}

function startPath() {
  const params = new URLSearchParams(window.location.search)
  if (params.get('path') === 'dealers') return '/admin/dealers'
  if (params.get('path') === 'banners') {
    const query = new URLSearchParams()
    if (params.get('view')) query.set('view', params.get('view') ?? '')
    if (params.get('dealer')) query.set('dealer', params.get('dealer') ?? '')
    return `/admin/marketing-banners${query.size ? `?${query}` : ''}`
  }
  if (params.get('path') === 'leads') return params.get('filter') ? `/admin/leads?dealer=${params.get('filter')}` : '/admin/leads'
  const section = params.get('section')
  const known = ['company', 'branding', 'leads', 'marketing', 'crm', 'visualizer', 'access']
  const id = params.get('dealer') ?? dealer.id
  if (section && known.includes(section)) return `/admin/dealers/${id}/${section}`
  return previewStartsOnLeads() ? `/admin/dealers/${id}/leads` : `/admin/dealers/${id}`
}

export function DealerDetailPreviewHarness() {
  const requested = new URLSearchParams(window.location.search).get('webhookTest')
  const limitedAccess = new URLSearchParams(window.location.search).get('access') === 'limited'
  const outcome = requested === 'failure' || requested === 'success' ? requested : null
  const detail = (
    <DealerDetailPage
      dealers={installDealers(harnessDealers)}
      isLoading={false}
      error=""
      successMessage=""
      onDealerUpdated={() => {}}
      onClearSuccess={() => {}}
      canManageDealerUsers={!limitedAccess}
      canManageDealerCredentials={!limitedAccess}
      webhookPreview={webhookPreview(outcome)}
      crmPreview={crmPreview}
      marketingPreview={marketingPreview()}
      userPreview={userPreview}
      embedOriginsPreview={previewEmbedOrigins()}
      availabilityPreview={previewAvailability()}
    />
  )
  return (
    <MemoryRouter initialEntries={[startPath()]}>
      <div className="portal-shell dd-preview-shell">
        <main className="portal-main">
          <Routes>
            <Route path="/admin/dealers/:dealerId/*" element={detail} />
            <Route path="/admin/dealers/:dealerId" element={detail} />
            <Route path="/admin/dealers" element={<AdminDealersPage dealers={harnessDealers} leads={[]} leadsIncomplete={false} refresh={() => {}} replaceDealer={() => {}} isLoading={false} error="" successMessage="" onClearSuccess={() => {}} />} />
            <Route path="/admin/leads/:leadId?" element={<AdminLeadsPage dealers={harnessDealers} leads={harnessLeads} leadsIncomplete={false} refresh={() => {}} replaceDealer={() => {}} isLoading={false} error="" />} />
            <Route path="/admin/marketing-banners" element={<AdminMarketingBannersPage dealers={harnessDealers} loadDealer={harnessBannerDealer} />} />
          </Routes>
        </main>
      </div>
    </MemoryRouter>
  )
}
