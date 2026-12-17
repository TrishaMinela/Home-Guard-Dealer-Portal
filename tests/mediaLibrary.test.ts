import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveMarketingBanners } from '../src/features/marketing-banners/catalog.ts'
import {
  assignmentAllowed,
  buildMediaCatalog,
  deletionDecision,
  filterMedia,
  formatBytes,
  formatUploaded,
  libraryImageUrlAllowed,
  logoAssignmentPlan,
  replacementDecision,
  selectableFor,
  uploadFolderFor,
  validateMediaFile,
  visibleAssets,
  type MediaAsset,
} from '../src/features/media-library/catalog.ts'

const DEALER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const DEALER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const FILE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const host = 'https://example.supabase.co/storage/v1/object/public/dealer-logos'

function catalog() {
  return buildMediaCatalog({
    dealerNames: [
      { id: DEALER_A, name: 'Northwind Doors' },
      { id: DEALER_B, name: 'Harbor Homes' },
    ],
    logos: [
      { ownerKind: 'dealer', ownerId: DEALER_A, ownerName: 'Northwind Doors', field: 'logo_url', label: 'Logo 1', url: `${host}/${DEALER_A}/logo.png?v=9` },
      { ownerKind: 'dealer', ownerId: DEALER_A, ownerName: 'Northwind Doors', field: 'logo_source_url', label: 'Logo 1 original file', url: `${host}/${DEALER_A}/logo.png?v=3` },
      { ownerKind: 'dealer', ownerId: DEALER_A, ownerName: 'Northwind Doors', field: 'logo_secondary_url', label: 'Logo 2', url: `${host}/${DEALER_A}/logo-secondary.webp` },
      { ownerKind: 'dealer', ownerId: DEALER_B, ownerName: 'Harbor Homes', field: 'logo_url', label: 'Logo 1', url: `${host}/${DEALER_B}/logo.jpg` },
      { ownerKind: 'dealer', ownerId: DEALER_A, ownerName: 'Northwind Doors', field: 'logo_light_url', label: 'Logo 1 white', url: 'https://cdn.example.test/northwind.svg' },
      { ownerKind: 'hgi', ownerId: 'main-hgi', ownerName: 'Home Guard Industries', field: 'logo_url', label: 'Logo 1', url: `${host}/main-hgi/logo.png` },
    ],
    banners: [
      { slot: 2, headline: 'Your Home. Your Style. Your Door.', imagePath: '2/template.png', imageUrl: 'https://signed.example/banner', width: 851, height: 315 },
      { slot: 3, headline: 'A New Look Starts at Your Door', imagePath: null, imageUrl: null, width: 400, height: 400, libraryImageUrl: `${host}/${DEALER_A}/library/${FILE}.png` },
    ],
    libraryRows: [
      {
        id: 'row-1', bucket: 'dealer-logos', objectPath: `${DEALER_A}/library/${FILE}.png`, publicUrl: `${host}/${DEALER_A}/library/${FILE}.png`,
        displayName: 'Spring promo', filename: 'spring-promo.png', category: 'other', mimeType: 'image/png', byteSize: 4096, width: 400, height: 400,
        ownerKind: 'dealer', dealerId: DEALER_A, dealerName: 'Northwind Doors', createdAt: '2026-04-04T18:30:00.000Z',
      },
    ],
    storageFiles: [
      { path: `${DEALER_A}/library/${FILE}.png`, name: 'spring-promo.png', createdAt: '2026-04-04T18:30:00.000Z', bytes: 4096, publicUrl: `${host}/${DEALER_A}/library/${FILE}.png` },
      { path: `${DEALER_B}/logo.png`, name: 'logo.png', createdAt: null, bytes: 10, publicUrl: `${host}/${DEALER_B}/logo.png` },
    ],
  })
}

test('existing logos and banners are indexed once, without copying, and a shared URL keeps every use', () => {
  const assets = catalog()
  const logo = assets.find((asset) => asset.path === `${DEALER_A}/logo.png`)
  assert.ok(logo)
  assert.equal(assets.filter((asset) => asset.path === `${DEALER_A}/logo.png`).length, 1)
  assert.deepEqual(logo.usages.map((usage) => usage.label).sort(), ['Logo 1', 'Logo 1 original file'])
  assert.equal(logo.publicUrl?.includes('?v=9') || logo.publicUrl?.includes('logo.png'), true)
  assert.equal(logo.libraryOwned, false)
  const promo = assets.find((asset) => asset.displayName === 'Spring promo')
  assert.equal(promo?.usages[0]?.label, 'Banner 3 · A New Look Starts at Your Door')
  assert.equal(promo?.metadataId, 'row-1')
  assert.equal(promo?.bytes, 4096)
  const banner = assets.find((asset) => asset.bucket === 'marketing-banner-templates')
  assert.equal(banner?.urlExpires, true)
  assert.equal(banner?.publicUrl, null)
  assert.equal(assets.some((asset) => asset.path === `${DEALER_B}/logo.png` && asset.libraryOwned), false, 'a root logo file from a folder listing is not treated as a library upload')
})

test('a dealer sees only that dealership, and a Super Admin can filter HGI, a dealer, logos, and banners', () => {
  const assets = catalog()
  const dealer = visibleAssets(assets, { kind: 'dealer', dealerId: DEALER_A, dealerName: 'Northwind Doors' })
  assert.ok(dealer.length > 0)
  assert.ok(dealer.every((asset) => asset.ownerId === DEALER_A || asset.usages.every((usage) => usage.ownerId === DEALER_A)))
  assert.equal(dealer.some((asset) => asset.ownerId === DEALER_B), false)
  assert.equal(dealer.some((asset) => asset.bucket === 'marketing-banner-templates'), false)
  assert.equal(dealer.some((asset) => asset.ownerId === 'main-hgi'), false)
  const external = dealer.find((asset) => asset.external)
  assert.equal(external?.svg, true)
  assert.equal(selectableFor(external as MediaAsset, 'logo'), false)
  const hgi = filterMedia(assets, '', 'logo', 'hgi')
  assert.ok(hgi.some((asset) => asset.ownerId === 'main-hgi'))
  assert.equal(hgi.some((asset) => asset.ownerId === DEALER_B), false)
  const banners = filterMedia(assets, 'template', 'banner', 'all')
  assert.equal(banners.length, 1)
  assert.equal(filterMedia(assets, 'spring-promo', 'all', DEALER_A)[0]?.displayName, 'Spring promo')
  assert.equal(filterMedia(assets, 'does-not-exist', 'all', 'all').length, 0)
})

test('in-use files cannot be deleted or replaced, and an unused library file can', () => {
  const assets = catalog()
  const logo = assets.find((asset) => asset.path === `${DEALER_A}/logo.png`) as MediaAsset
  const promo = assets.find((asset) => asset.displayName === 'Spring promo') as MediaAsset
  const banner = assets.find((asset) => asset.bucket === 'marketing-banner-templates') as MediaAsset
  assert.equal(deletionDecision(logo).allowed, false)
  assert.match(deletionDecision(logo).reason, /Logo 1/)
  assert.equal(replacementDecision(logo).allowed, false)
  assert.match(replacementDecision(logo).reason, /published website/)
  assert.equal(deletionDecision(banner).allowed, false)
  assert.equal(deletionDecision(promo).allowed, true, 'a library upload can be deleted even when a banner uses it')
  assert.equal(replacementDecision(promo).allowed, false, 'replacing an in-use file would change every placement')
  const unused = { ...promo, usages: [], displayName: 'Unused' }
  assert.equal(deletionDecision(unused).allowed, true)
  assert.equal(replacementDecision(unused).allowed, true)
  assert.equal(selectableFor(promo, 'banner'), true)
  assert.equal(selectableFor(banner, 'logo'), false)
})

test('uploads accept PNG, JPEG, and WebP up to 5 MB and refuse SVG', () => {
  assert.equal(validateMediaFile({ type: 'image/png', size: 100, name: 'a.png' }).ok, true)
  assert.equal(validateMediaFile({ type: 'image/jpeg', size: 100, name: 'a.jpg' }).ok, true)
  assert.equal(validateMediaFile({ type: 'image/webp', size: MEDIA_LIMIT, name: 'a.webp' }).ok, true)
  const svg = validateMediaFile({ type: 'image/svg+xml', size: 100, name: 'logo.svg' })
  assert.equal(svg.ok, false)
  if (!svg.ok) assert.match(svg.message, /sanitize/)
  const huge = validateMediaFile({ type: 'image/png', size: MEDIA_LIMIT + 1, name: 'big.png' })
  assert.equal(huge.ok, false)
  assert.equal(libraryImageUrlAllowed(`${host}/${DEALER_A}/library/${FILE}.png?v=4`), true)
  assert.equal(libraryImageUrlAllowed(`${host}/main-hgi/logo.png`), true)
  assert.equal(libraryImageUrlAllowed(`${host}/${DEALER_A}/logo.svg`), false)
  assert.equal(libraryImageUrlAllowed('https://cdn.example.test/logo.png'), false)
  assert.equal(libraryImageUrlAllowed(`${host}/${DEALER_A}/../${DEALER_B}/logo.png`), false)
})

const MEDIA_LIMIT = 5 * 1024 * 1024

test('choosing a library image writes the existing URL and does not describe an upload', () => {
  const url = `${host}/${DEALER_A}/library/${FILE}.png?v=4`
  const dealer = logoAssignmentPlan({ mode: 'dealer', dealerId: DEALER_A, slot: 'primary', url, current: { logo_light_url: `${host}/${DEALER_A}/logo-light.png` } })
  assert.equal(dealer.ok, true)
  if (dealer.ok && dealer.mode === 'dealer') {
    assert.equal(dealer.rpc, 'update_my_dealer_logo_assets')
    assert.equal(dealer.args.p_logo_url, url)
    assert.equal(dealer.args.p_logo_light_url, `${host}/${DEALER_A}/logo-light.png`)
    assert.equal(JSON.stringify(dealer).includes('upload'), false)
  }
  const other = assignmentAllowed({ mode: 'dealer', dealerId: DEALER_A, slot: 'primary', url: `${host}/${DEALER_B}/logo.png` })
  assert.equal(other.ok, false)
  const crossSlot = logoAssignmentPlan({ mode: 'dealer', dealerId: DEALER_A, slot: 'primary', url: `${host}/${DEALER_A}/logo-secondary.png`, current: {} })
  assert.equal(crossSlot.ok, false)
  const sameSlot = logoAssignmentPlan({ mode: 'dealer', dealerId: DEALER_A, slot: 'primary', url: `${host}/${DEALER_A}/logo-light.png`, current: {} })
  assert.equal(sameSlot.ok, true)
  const secondLibrary = logoAssignmentPlan({ mode: 'dealer', dealerId: DEALER_A, slot: 'secondary', url, current: {} })
  assert.equal(secondLibrary.ok, true)
  const secondRejectsPrimary = logoAssignmentPlan({ mode: 'dealer', dealerId: DEALER_A, slot: 'secondary', url: `${host}/${DEALER_A}/logo.png`, current: {} })
  assert.equal(secondRejectsPrimary.ok, false)
  const admin = logoAssignmentPlan({ mode: 'admin', dealerId: DEALER_A, slot: 'secondary', url: `${host}/${DEALER_B}/logo.jpg`, current: {} })
  assert.equal(admin.ok && admin.mode === 'admin' && admin.column === 'logo_secondary_url', true)
  const main = assignmentAllowed({ mode: 'main', dealerId: 'main-hgi', url: `${host}/${DEALER_A}/logo.png` })
  assert.equal(main.ok, false)
  assert.equal(uploadFolderFor({ kind: 'dealer', dealerId: DEALER_A, dealerName: 'Northwind' }, 'hgi'), DEALER_A)
  assert.equal(uploadFolderFor({ kind: 'super' }, DEALER_B), DEALER_B)
  assert.equal(uploadFolderFor({ kind: 'super' }, 'all'), 'main-hgi')
  assert.equal(formatBytes(4096), '4 KB')
  assert.equal(formatUploaded('2026-04-04T18:30:00.000Z'), 'Apr 4, 2026')
})

test('a banner library reference is used for slots that show stored artwork and ignored for the restored originals', () => {
  const url = `${host}/${DEALER_A}/library/${FILE}.png`
  const resolved = resolveMarketingBanners([
    { slot: 2, libraryImageUrl: url, imageWidth: 640, imageHeight: 200 },
    { slot: 1, libraryImageUrl: url, imageUrl: 'https://signed.example/one', imageWidth: 851, imageHeight: 315 },
  ])
  const slot2 = resolved.templates.find((item) => item.slot === 2)
  const slot1 = resolved.templates.find((item) => item.slot === 1)
  assert.equal(slot2?.imageUrl, url)
  assert.equal(slot2?.imageSource, 'storage')
  assert.equal(slot2?.width, 640)
  assert.match(slot1?.imageUrl ?? '', /banner-01-landscape/)
  assert.equal(slot1?.imageSource, 'fixture')
})
