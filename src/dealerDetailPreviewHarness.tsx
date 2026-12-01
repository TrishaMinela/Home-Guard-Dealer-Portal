import type { ComponentProps } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AdminDealerMarketingTools } from './components/AdminDealerMarketingTools'
import { DealerCrmIntegrations } from './components/DealerCrmIntegrations'
import { DealerUserAccess } from './components/DealerUserAccess'
import { DoorBuilderLeadWebhook, type WebhookTestResult } from './components/DoorBuilderLeadWebhook'
import { buildSampleZapierLead, DEFAULT_SAMPLE_CONTACT, doorBuilderLeadSource, ZAPIER_TEST_ACCEPTED_NOTE } from './utils/doorBuilderZapierPayload'
import { AdminMarketingBannersPage } from './pages/AdminMarketingBannersPage'
import { DealerDetailPage } from './pages/DealerDetailPage'
import type { AdminDealer } from './types/admin'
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

const marketingPreview: ComponentProps<typeof AdminDealerMarketingTools>['previewDealer'] = dealer

function previewStartsOnLeads() {
  const params = new URLSearchParams(window.location.search)
  const webhookTest = params.get('webhookTest')
  return params.get('section') === 'leads' || webhookTest === 'success' || webhookTest === 'failure'
}

export function DealerDetailPreviewHarness() {
  const requested = new URLSearchParams(window.location.search).get('webhookTest')
  const outcome = requested === 'failure' || requested === 'success' ? requested : null
  const detail = (
    <DealerDetailPage
      dealers={[dealer]}
      isLoading={false}
      error=""
      successMessage=""
      onDealerUpdated={() => {}}
      onClearSuccess={() => {}}
      canManageDealerUsers
      canManageDealerCredentials
      webhookPreview={webhookPreview(outcome)}
      crmPreview={crmPreview}
      marketingPreview={marketingPreview}
      userPreview={userPreview}
    />
  )
  return (
    <MemoryRouter initialEntries={[previewStartsOnLeads() ? `/admin/dealers/${dealer.id}/leads` : `/admin/dealers/${dealer.id}`]}>
      <div className="portal-shell dd-preview-shell">
        <main className="portal-main">
          <Routes>
            <Route path="/admin/dealers/:dealerId/*" element={detail} />
            <Route path="/admin/dealers/:dealerId" element={detail} />
            <Route path="/admin/dealers" element={<div className="page-content"><h1>Dealers</h1></div>} />
            <Route path="/admin/marketing-banners" element={<AdminMarketingBannersPage dealers={[dealer]} />} />
          </Routes>
        </main>
      </div>
    </MemoryRouter>
  )
}
