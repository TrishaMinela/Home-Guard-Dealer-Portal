import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { MediaLibraryPicker } from './features/media-library/MediaLibraryPicker'
import { StudioLogoManager } from './components/StudioLogoManager'
import { MarketingBannerAdminEditor } from './components/marketing-banners/MarketingBannerAdminEditor'
import { resolveMarketingBanners } from './features/marketing-banners/catalog'
import type { MediaAsset } from './features/media-library/catalog'
import { MediaLibraryPage } from './pages/MediaLibraryPage'
import type { AdminDealer } from './types/admin'
import './styles/brandingStudio.css'
import './features/marketing-banners/marketing-banners.css'

const DEALER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const FILE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function asset(partial: MediaAsset): MediaAsset {
  return partial
}

const HARNESS_MEDIA: MediaAsset[] = [
  asset({
    id: 'northwind-logo',
    filename: 'logo.png',
    displayName: 'Northwind Logo',
    category: 'logo',
    mime: 'image/png',
    width: 640,
    height: 200,
    bytes: 18432,
    uploadedAt: '2026-03-02T15:04:00.000Z',
    url: '/marketing-banner-fixtures/samples/wide.png',
    publicUrl: `https://example.supabase.co/storage/v1/object/public/dealer-logos/${DEALER}/logo.png`,
    urlExpires: false,
    bucket: 'dealer-logos',
    path: `${DEALER}/logo.png`,
    ownerKind: 'dealer',
    ownerId: DEALER,
    ownerName: 'Northwind Doors',
    external: false,
    svg: false,
    libraryOwned: false,
    metadataId: null,
    usages: [{ kind: 'logo', label: 'Logo 1', ownerId: DEALER, ownerName: 'Northwind Doors' }],
  }),
  asset({
    id: 'hgi-logo',
    filename: 'logo.webp',
    displayName: 'HGI Logo',
    category: 'logo',
    mime: 'image/webp',
    width: 480,
    height: 120,
    bytes: 22016,
    uploadedAt: '2026-01-15T12:00:00.000Z',
    url: '/appearance-preview/hgi-logo-black.webp',
    publicUrl: 'https://example.supabase.co/storage/v1/object/public/dealer-logos/main-hgi/logo.webp',
    urlExpires: false,
    bucket: 'dealer-logos',
    path: 'main-hgi/logo.webp',
    ownerKind: 'hgi',
    ownerId: 'main-hgi',
    ownerName: 'Home Guard Industries',
    external: false,
    svg: false,
    libraryOwned: false,
    metadataId: null,
    usages: [{ kind: 'logo', label: 'Logo 1', ownerId: 'main-hgi', ownerName: 'Home Guard Industries' }],
  }),
  asset({
    id: 'banner-2',
    filename: 'template.png',
    displayName: 'Banner 2',
    category: 'banner',
    mime: 'image/png',
    width: 851,
    height: 315,
    bytes: 84000,
    uploadedAt: null,
    url: '/marketing-banner-fixtures/banner-02-landscape.png',
    publicUrl: null,
    urlExpires: true,
    bucket: 'marketing-banner-templates',
    path: '2/template.png',
    ownerKind: 'hgi',
    ownerId: 'hgi',
    ownerName: 'Home Guard Industries',
    external: false,
    svg: false,
    libraryOwned: false,
    metadataId: null,
    usages: [{ kind: 'banner', label: 'Banner 2 · Your Home. Your Style. Your Door.', ownerId: 'hgi', ownerName: 'Home Guard Industries' }],
  }),
  asset({
    id: 'library-spring',
    filename: 'spring-promo.png',
    displayName: 'Spring promo',
    category: 'other',
    mime: 'image/png',
    width: 400,
    height: 400,
    bytes: 4096,
    uploadedAt: '2026-04-04T18:30:00.000Z',
    url: '/marketing-banner-fixtures/samples/square.png',
    publicUrl: `https://example.supabase.co/storage/v1/object/public/dealer-logos/${DEALER}/library/${FILE}.png`,
    urlExpires: false,
    bucket: 'dealer-logos',
    path: `${DEALER}/library/${FILE}.png`,
    ownerKind: 'dealer',
    ownerId: DEALER,
    ownerName: 'Northwind Doors',
    external: false,
    svg: false,
    libraryOwned: true,
    metadataId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    status: 'active',
    usages: [],
  }),
  asset({
    id: 'library-showroom',
    filename: 'showroom.png',
    displayName: 'Showroom mark',
    category: 'logo',
    mime: 'image/png',
    width: 640,
    height: 200,
    bytes: 12000,
    uploadedAt: '2026-05-01T12:00:00.000Z',
    url: '/marketing-banner-fixtures/samples/wide.png',
    publicUrl: `https://example.supabase.co/storage/v1/object/public/dealer-logos/${DEALER}/library/dddddddd-dddd-4ddd-8ddd-dddddddddddd.png`,
    urlExpires: false,
    bucket: 'dealer-logos',
    path: `${DEALER}/library/dddddddd-dddd-4ddd-8ddd-dddddddddddd.png`,
    ownerKind: 'dealer',
    ownerId: DEALER,
    ownerName: 'Northwind Doors',
    external: false,
    svg: false,
    libraryOwned: true,
    metadataId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    status: 'active',
    usages: [
      { kind: 'logo', label: 'Logo 1', ownerId: DEALER, ownerName: 'Northwind Doors' },
      { kind: 'logo', label: 'Logo 2', ownerId: DEALER, ownerName: 'Northwind Doors' },
      { kind: 'banner', label: 'Banner 4 · See Your Vision Come to Life', ownerId: 'hgi', ownerName: 'Home Guard Industries' },
    ],
  }),
]

const dealer = {
  id: DEALER,
  company_name: 'Northwind Doors',
  slug: 'northwind',
  primary_contact_name: null,
  email: null,
  phone: null,
  logo_url: '/marketing-banner-fixtures/samples/wide.png',
  logo_light_url: null,
  website: null,
  address: null,
  city: null,
  state: null,
  zip: null,
  primary_color: '#0d666c',
  secondary_color: '#ffffff',
  is_active: true,
  created_at: '2026-01-01T00:00:00.000Z',
  requested_slug: null,
  slug_request_status: null,
  slug_requested_at: null,
} as AdminDealer

const choices = { header1: null, hero1: null, header2: null, hero2: null }
const widths = { header1: null, hero1: null, header2: null, hero2: null }

/** Dev-only preview of the Media Library and the image picker. Synthetic files only. */
export function MediaLibraryHarness() {
  const [studioChoice, setStudioChoice] = useState('No library image chosen')
  const [librarySlot, setLibrarySlot] = useState<'primary' | 'secondary' | null>(null)
  const [bannerChoice, setBannerChoice] = useState('No banner image chosen')
  const [showroomDeleted, setShowroomDeleted] = useState(false)
  const showroomUrl = '/marketing-banner-fixtures/samples/wide.png'
  return (
    <MemoryRouter>
    <div>
      <MediaLibraryPage
        scope={{ kind: 'super' }}
        dealers={[{ id: DEALER, name: 'Northwind Doors' }]}
        initialAssets={HARNESS_MEDIA}
        metadataAvailable
        initialNotice="Preview data only. These files are the existing logo, banner, and library records. Nothing here is uploaded."
        onPreviewDeleted={(item) => { if (item.id === 'library-showroom') setShowroomDeleted(true) }}
      />
      <section id="affected-logo-field" className="page-content" aria-label="Affected logo and banner">
        <h2>Affected placements</h2>
        <div id="affected-header">
          <h3>Header logo</h3>
          {showroomDeleted ? <strong>Northwind Doors</strong> : <img src={showroomUrl} alt="Northwind Doors logo" />}
          {showroomDeleted ? <p>No logo file is saved. The header shows the dealership name.</p> : null}
        </div>
        <div id="affected-banner">
          <h3>Banner 4</h3>
          <img src={showroomDeleted ? '/marketing-banner-fixtures/banner-04-landscape.png' : showroomUrl} alt="" />
          {showroomDeleted ? <p>Original banner artwork</p> : null}
        </div>
      </section>
      <section id="studio-library-shot" className="page-content" aria-label="Branding Studio logo field">
        <h2>Branding Studio</h2>
        <p id="studio-library-result">{studioChoice}</p>
        <StudioLogoManager
          dealer={dealer}
          draftDealer={dealer}
          choices={choices}
          widths={widths}
          widthsSupported
          placement="header"
          logoChoice="primary"
          fallback={null}
          primaryLink=""
          secondaryLink=""
          uploading={false}
          removalNotice=""
          extensionsSupported={false}
          placementVariants={{ inner1: null, inner2: null, footer1: null, footer2: null }}
          placementWidths={{ home1: null, home2: null, inner1: null, inner2: null, footer1: null, footer2: null }}
          onPlacementVariant={() => undefined}
          onPlacementWidth={() => undefined}
          actions={{
            uploadPrimary: () => undefined,
            uploadSecondary: () => undefined,
            uploadVariant: () => undefined,
            generateVariant: () => undefined,
            removeVariant: () => undefined,
            removePrimary: () => undefined,
            removeSecondary: () => undefined,
            restoreOriginal: () => undefined,
            chooseFromLibrary: (slot) => { setLibrarySlot(slot); setStudioChoice(`Choose from Media Library opened for ${slot === 'primary' ? 'Logo 1' : 'Logo 2'}`) },
          }}
          onPlacement={() => undefined}
          onChoice={() => undefined}
          onWidth={() => undefined}
          onLogoChoice={() => undefined}
          onPrimaryLink={() => undefined}
          onSecondaryLink={() => undefined}
        />
        <MediaLibraryPicker
          open={librarySlot != null}
          scope={{ kind: 'super' }}
          purpose="logo"
          assets={HARNESS_MEDIA}
          dealers={[{ id: DEALER, name: 'Northwind Doors' }]}
          onClose={() => setLibrarySlot(null)}
          onSelect={(item) => { setStudioChoice(`Selected ${item.displayName} without uploading`); setLibrarySlot(null) }}
        />
      </section>
      <section id="banner-library-shot" className="page-content" aria-label="Marketing banner image field">
        <h2>Marketing Banners</h2>
        <p id="banner-library-result">{bannerChoice}</p>
        <MarketingBannerAdminEditor
          loadBanners={async () => resolveMarketingBanners(null)}
          libraryAssets={HARNESS_MEDIA}
          assignLibraryImage={async (input) => {
            setBannerChoice(`Banner ${input.slot} uses ${input.url}`)
            return { ok: true }
          }}
          saveImage={async () => ({ ok: false, unavailable: false, message: 'Upload New is unchanged in this preview.' })}
        />
      </section>
    </div>
    </MemoryRouter>
  )
}
