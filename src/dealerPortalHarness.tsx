import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { PortalLayout } from './components/PortalLayout'
import type { TutorialPersistence } from './components/WelcomeTutorial'
import { tutorialMetadata, tutorialStatusFromMetadata, tutorialStepFromMetadata, type TutorialStepId } from './features/welcome-tutorial/tutorial'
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

// Synthetic shapes for logo width checks. Large files, so the location limits decide the automatic size.
const shaped = (width: number, height: number, label: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="none"/><rect x="${width * 0.02}" y="${height * 0.08}" width="${Math.min(width, height) * 0.84}" height="${height * 0.84}" rx="${height * 0.12}" fill="#1D4E89"/><text x="${width * 0.02 + Math.min(width, height) * 0.42}" y="${height * 0.62}" text-anchor="middle" fill="#fff" font-size="${height * 0.36}" font-family="Arial" font-weight="700">PS</text>${width > height * 1.4 ? `<text x="${Math.min(width, height) * 0.95}" y="${height * 0.62}" fill="#12233d" font-size="${height * 0.34}" font-family="Arial" font-weight="700" textLength="${width - Math.min(width, height) * 0.95 - width * 0.03}" lengthAdjust="spacingAndGlyphs">${label}</text>` : ''}</svg>`)}`
const shapes: Record<string, string> = {
  wide: shaped(1600, 400, 'Prairie Sample'),
  square: shaped(800, 800, ''),
  tall: shaped(400, 900, ''),
  small: shaped(120, 40, 'PS'),
  large: shaped(2400, 760, 'Prairie Sample'),
}
// PSW-like hero layout with synthetic branding only: one large wide logo above the headline, nothing chosen yet.
const pswLike = shaped(1500, 470, 'Prairie Sample')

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
  logo_widths_supported: true,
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
  'psw-like': {
    company_name: 'Prairie Sample Windows (TEST ONLY)',
    logo_url: pswLike,
    logo_placement: 'hero',
    logo_header_variant: null,
    logo_pages_variant: null,
    logo_website_url: null,
    primary_color: '#1D4E89',
    secondary_color: '#12233D',
  },
  'psw-like-saved': {
    company_name: 'Prairie Sample Windows (TEST ONLY)',
    logo_url: pswLike,
    logo_placement: 'hero',
    logo_header_variant: null,
    logo_pages_variant: null,
    logo_website_url: null,
    primary_color: '#1D4E89',
    secondary_color: '#12233D',
    logo_hero_width: 300,
    logo_header_width: 200,
  },
  // Header/Hero logo picker (TEST ONLY). Two logos, nothing chosen yet: the same look as psw-like.
  'psw-like-two': {
    company_name: 'Prairie Sample Windows (TEST ONLY)',
    logo_url: pswLike,
    logo_placement: 'hero',
    logo_header_variant: null,
    logo_pages_variant: null,
    logo_website_url: null,
    primary_color: '#1D4E89',
    secondary_color: '#12233D',
    logo_secondary_url: partner,
    logo_secondary_generated_light_url: partnerWhite,
    logo_secondary_generated_light_usable: true,
  },
  // Header shows Logo 2 (White, 150 px); Hero shows Logo 1 (Original, 300 px).
  split: {
    company_name: 'Prairie Sample Windows (TEST ONLY)',
    logo_url: pswLike,
    logo_placement: 'hero',
    logo_display: 'dual',
    logo_header_variant: 'original',
    logo_pages_variant: null,
    logo_website_url: null,
    primary_color: '#1D4E89',
    secondary_color: '#12233D',
    logo_secondary_url: partner,
    logo_secondary_generated_light_url: partnerWhite,
    logo_secondary_generated_light_usable: true,
    logo_secondary_pages_variant: 'white',
    logo_header_choice: 'secondary',
    logo_hero_choice: 'primary',
    logo_secondary_header_width: 150,
    logo_hero_width: 300,
  },
  // Banner logo placement checks (TEST ONLY): three logo files with different shapes (wide, square, tall), so switching
  // the logo version after positioning has to cope with a changed aspect ratio.
  'banner-shapes': {
    logo_url: shapes.wide,
    logo_light_url: shapes.square,
    logo_black_url: shapes.tall,
    logo_generated_light_url: null,
    logo_generated_black_url: null,
  },
  // Banner Library with a custom Accent Color (Branding Studio > Colors, Match Button Color off) and a white logo.
  'banner-accent': {
    logo_url: shapes.wide,
    logo_light_url: whiteLogo,
    logo_black_url: shapes.tall,
    logo_generated_light_url: null,
    logo_generated_black_url: null,
    door_builder_appearance: { accentColor: '#6d28d9' },
  },
  // A second, different dealer (own slug) for the open-site link checks.
  'other-dealer': {
    company_name: 'Other Dealer (TEST ONLY)',
    slug: 'other-dealer-test',
  },
  'euro-install': {
    company_name: 'Eurotech (TEST ONLY)',
    slug: 'euro-tech',
    primary_color: '#0B3A5B',
    secondary_color: '#C4A35A',
  },
  'euro-tech': {
    company_name: 'Euro-Tech Door & Window (TEST ONLY)',
    slug: 'euro-tech',
    primary_color: '#0B3A5B',
    secondary_color: '#111111',
    logo_url: 'https://udbcnpjtwhmjzpjjhoph.supabase.co/storage/v1/object/public/dealer-logos/f465dcd5-018b-4f48-a814-aa6072893144/logo.webp?v=1797010189418',
    logo_source_url: 'https://udbcnpjtwhmjzpjjhoph.supabase.co/storage/v1/object/public/dealer-logos/f465dcd5-018b-4f48-a814-aa6072893144/logo-source.png?v=1797010164081',
    logo_generated_light_url: 'https://udbcnpjtwhmjzpjjhoph.supabase.co/storage/v1/object/public/dealer-logos/f465dcd5-018b-4f48-a814-aa6072893144/logo-generated-light.png?v=1797010193722',
    logo_generated_light_usable: true,
    logo_placement: 'header',
    logo_header_variant: 'original',
    logo_pages_variant: 'original',
    logo_placement_extensions_supported: true,
    door_builder_appearance: { headerBackground: '#111111', footerBackground: '#111111' },
  },
  'tag-exteriors': {
    company_name: 'TAG Exteriors (TEST ONLY)',
    slug: 'tag-exteriors',
    phone: '(260) 555-0148',
    website: 'https://tagexteriors.example/',
    logo_website_url: 'https://tagexteriors.example/',
    primary_color: '#1f4d3a',
    secondary_color: '#102418',
    logo_url: 'https://udbcnpjtwhmjzpjjhoph.supabase.co/storage/v1/object/public/dealer-logos/63a30db7-9ac6-4d73-87bb-ed2e1906467b/logo.jpg?v=1797519939815',
    logo_generated_light_url: 'https://udbcnpjtwhmjzpjjhoph.supabase.co/storage/v1/object/public/dealer-logos/63a30db7-9ac6-4d73-87bb-ed2e1906467b/logo-generated-light.png?v=1797519946384',
    logo_generated_light_usable: true,
    logo_placement: 'header',
    logo_header_variant: 'original',
    logo_pages_variant: 'original',
    logo_placement_extensions_supported: true,
    door_builder_appearance: { headerBackground: '#102418', footerBackground: '#102418' },
  },
  'psw-install': {
    company_name: 'Prairie Home Alliance (TEST ONLY)',
    slug: 'psw',
    logo_url: pswLike,
    primary_color: '#1D4E89',
    secondary_color: '#12233D',
  },
  // Saved before the two-option Studio: the same logo in the Header AND the Hero ("Both"). Shown as Header until saved.
  both: {
    logo_header_choice: 'primary',
    logo_hero_choice: 'primary',
  },
  // Saved Hero placement (the logo in the hero, none in the header).
  'hero-only': {
    logo_placement: 'hero',
    logo_header_choice: 'none',
    logo_hero_choice: 'primary',
  },
  // Synthetic stand-in for a dealer that already saved a footer logo. The studio leaves those columns alone.
  'tag-like': {
    company_name: 'TAG Exteriors (TEST ONLY)',
    slug: 'tag-exteriors-test',
    phone: '(260) 555-0148',
    website: 'https://tagexteriors.example/',
    logo_website_url: 'https://tagexteriors.example/',
    primary_color: '#1f4d3a',
    secondary_color: '#102418',
    logo_footer_variant: 'original',
    logo_footer_width: 220,
    logo_placement_extensions_supported: true,
    door_builder_appearance: { footerBackground: '#102418', headerBackground: '#102418' },
  },
  // No logo in the Header or the Hero.
  none: {
    company_name: 'Prairie Sample Windows (TEST ONLY)',
    logo_url: pswLike,
    logo_placement: 'header',
    logo_header_variant: null,
    logo_pages_variant: null,
    logo_website_url: null,
    primary_color: '#1D4E89',
    secondary_color: '#12233D',
    logo_secondary_url: partner,
    logo_secondary_generated_light_url: partnerWhite,
    logo_secondary_generated_light_usable: true,
    logo_header_choice: 'none',
    logo_hero_choice: 'none',
  },
}

// ?tutorial=pending stands in for a newly invited user (the welcome tutorial opens by itself); no value = an existing
// account. Finish/Skip "saves to the account" in harness-only browser storage, so a reload acts like signing in again.
function harnessTutorial(userId: string, requested: string | null, requestedStep: string | null): TutorialPersistence {
  const accountKey = `harness-account-metadata:${userId}`
  let stored: unknown = null
  try { stored = JSON.parse(window.localStorage.getItem(accountKey) ?? 'null') } catch { stored = null }
  const fromParam = requested === 'pending' || requested === 'in_progress' || requested === 'completed' || requested === 'skipped' ? requested : null
  return {
    status: tutorialStatusFromMetadata(stored) ?? fromParam,
    step: tutorialStatusFromMetadata(stored) ? tutorialStepFromMetadata(stored) : (requestedStep as TutorialStepId | null),
    save: async ({ status, step }) => {
      if (new URLSearchParams(window.location.search).get('tutorialSave') === 'fail') throw new Error('Synthetic save failure')
      window.localStorage.setItem(accountKey, JSON.stringify(tutorialMetadata(status, step)))
    },
  }
}

export function DealerPortalHarness() {
  const params = new URLSearchParams(window.location.search)
  const role = params.get('role') === 'member' ? 'member' : 'dealer_admin'
  const [tutorial] = useState(() => harnessTutorial(`harness-${role}`, params.get('tutorial'), params.get('tutorialStep')))
  const path = params.get('path') ?? '/company'
  const fixture = fixtures[params.get('fixture') ?? ''] ?? {}
  // ?logo=wide|square|tall|small|large swaps Logo 1 for a synthetic shape. ?widths=off: width columns not installed yet.
  const shape = shapes[params.get('logo') ?? '']
  const widthsOff = params.get('widths') === 'off'
  // ?persist=1 stands in for the database: a saved dealer survives a page reload (harness-only browser storage).
  const persistKey = params.get('persist') === '1' ? `harness-dealer:${params.get('fixture') ?? 'default'}` : null
  let persisted: Partial<DealerAccount> = {}
  if (persistKey) {
    try { persisted = JSON.parse(window.sessionStorage.getItem(persistKey) ?? '{}') as Partial<DealerAccount> } catch { persisted = {} }
  }
  const [dealer, setDealerState] = useState<DealerAccount>({
    ...sampleDealer,
    ...fixture,
    ...(shape ? { logo_url: shape, logo_generated_light_url: null, logo_generated_black_url: null } : {}),
    ...(widthsOff ? { logo_widths_supported: false, logo_header_width: null, logo_hero_width: null, logo_secondary_header_width: null, logo_secondary_hero_width: null, logo_header_choice: null, logo_hero_choice: null } : {}),
    ...(params.get('extensions') === '1' ? { logo_placement_extensions_supported: true } : {}),
    ...persisted,
  })
  const setDealer = (next: DealerAccount) => {
    if (persistKey) window.sessionStorage.setItem(persistKey, JSON.stringify(next))
    setDealerState(next)
  }
  return (
    <MemoryRouter initialEntries={[path]}>
      <PortalLayout
        dealer={dealer}
        dealerRole={role}
        userId={`harness-${role}`}
        tutorial={tutorial}
        email={role === 'member' ? 'member@sampledoors.example' : 'admin@sampledoors.example'}
        signOutError=""
        onSignOut={async () => undefined}
        onDealerUpdated={setDealer}
      />
    </MemoryRouter>
  )
}
