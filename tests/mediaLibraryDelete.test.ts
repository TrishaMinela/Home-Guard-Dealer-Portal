import assert from 'node:assert/strict'
import test from 'node:test'
import {
  STORAGE_RETRY_MESSAGE,
  classifyDeleteError,
  deleteLibraryImage,
  deletionSuccessMessage,
  readPreparePayload,
  type MediaDeleteDeps,
  type PrepareSuccess,
} from '../api/_lib/mediaLibraryDelete.ts'
import { resolveMarketingBanners } from '../src/features/marketing-banners/catalog.ts'
import { deleteConfirmationCopy, deletionDecision, type MediaAsset } from '../src/features/media-library/catalog.ts'
import { MAIN_HGI_DEFAULT_LOGOS, mainHgiDealer, mainHgiPreviewDealer } from '../src/features/main-hgi-branding/mainHgiBranding.ts'

const FILE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const HOST = 'https://example.supabase.co/storage/v1/object/public/dealer-logos'
const DELETED = `${HOST}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/library/${FILE}.png`

function asset(usages: MediaAsset['usages'], status: MediaAsset['status'] = 'active'): MediaAsset {
  return {
    id: 'showroom',
    filename: 'showroom.png',
    displayName: 'Showroom mark',
    category: 'logo',
    mime: 'image/png',
    width: 10,
    height: 10,
    bytes: 10,
    uploadedAt: null,
    url: DELETED,
    publicUrl: DELETED,
    urlExpires: false,
    bucket: 'dealer-logos',
    path: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/library/${FILE}.png`,
    ownerKind: 'dealer',
    ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    ownerName: 'Northwind Doors',
    external: false,
    svg: false,
    libraryOwned: true,
    metadataId: 'row-1',
    status,
    usages,
  }
}

test('the confirmation names every placement and does not delete before it is confirmed', () => {
  const unused = deleteConfirmationCopy(asset([]))
  assert.match(unused.message, /unused library file/)
  assert.match(unused.message, /cannot be undone/i)
  assert.deepEqual(unused.details, [])
  const used = deleteConfirmationCopy(asset([
    { kind: 'logo', label: 'Logo 1', ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ownerName: 'Northwind Doors' },
    { kind: 'logo', label: 'Logo 2', ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ownerName: 'Northwind Doors' },
    { kind: 'banner', label: 'Banner 4 · See Your Vision Come to Life', ownerId: 'hgi', ownerName: 'Home Guard Industries' },
  ]))
  assert.match(used.message, /currently used in 3 places/)
  assert.match(used.message, /cannot be undone/i)
  assert.deepEqual(used.details, [
    'Logo 1 (header and hero) · Northwind Doors',
    'Logo 2 (header and hero) · Northwind Doors',
    'Banner 4 · See Your Vision Come to Life · Home Guard Industries',
  ])
  const pending = deleteConfirmationCopy(asset([], 'storage_pending'))
  assert.match(pending.message, /already removed from the website/)
  assert.equal(deletionDecision(asset([{ kind: 'logo', label: 'Logo 1', ownerId: 'x', ownerName: 'Northwind' }])).allowed, true)
})

function prepared(places: string[], objectPath = `folder/library/${FILE}.png`): PrepareSuccess {
  return { ok: true, phase: 'storage_pending', bucket: 'dealer-logos', objectPath, places }
}

function deps(partial: Partial<MediaDeleteDeps> & Pick<MediaDeleteDeps, 'prepare'>): { deps: MediaDeleteDeps; calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    deps: {
      prepare: partial.prepare,
      removeStorage: partial.removeStorage ?? (async (path) => { calls.push(`storage:${path}`); return { ok: true } }),
      finish: partial.finish ?? (async (id) => { calls.push(`finish:${id}`); return { ok: true } }),
    },
  }
}

test('unused, logo, branding, and banner deletes clear references before storage, and failures do not leave a broken URL', async () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const cases: Array<[string, string[]]> = [
    ['unused', []],
    ['logo 1', ['Logo 1 (header and hero) · Northwind Doors']],
    ['logo 2', ['Logo 2 (header and hero) · Northwind Doors']],
    ['main hgi', ['Main HGI Branding Studio · Logo 1 (header and hero)']],
    ['banners', ['Banner 3 · A New Look · Home Guard Industries', 'Banner 6 · Your Home · Home Guard Industries']],
    ['several', ['Logo 1 (header and hero) · Northwind Doors', 'Logo 2 (header and hero) · Northwind Doors', 'Main HGI Branding Studio · Logo 1 (header and hero)', 'Banner 4 · See Your Vision Come to Life · Home Guard Industries']],
  ]
  for (const [label, places] of cases) {
    const harness = deps({ prepare: async () => prepared(places, `folder/library/${label}.png`) })
    const result = await deleteLibraryImage(id, harness.deps)
    assert.equal(result.ok, true, label)
    if (result.ok) {
      assert.equal(result.message, deletionSuccessMessage(places))
      assert.doesNotMatch(result.message, /https?:|library\//, `${label} success text is not a leftover URL`)
    }
    assert.deepEqual(harness.calls, [`storage:folder/library/${label}.png`, `finish:${id}`])
  }

  const denied = deps({
    prepare: async () => ({ ok: false, status: 403, message: 'You can delete only your dealership\'s library images. Nothing was changed.' }),
  })
  const cross = await deleteLibraryImage(id, denied.deps)
  assert.equal(cross.ok, false)
  if (!cross.ok) assert.equal(cross.status, 403)
  assert.deepEqual(denied.calls, [], 'an unauthorized delete does not touch storage')

  const member = deps({
    prepare: async () => ({ ok: false, status: 403, message: 'Dealer Members cannot delete library images. Nothing was changed.' }),
  })
  const memberResult = await deleteLibraryImage(id, member.deps)
  assert.equal(memberResult.ok, false)
  assert.deepEqual(member.calls, [])

  const stored = deps({
    prepare: async () => prepared(['Logo 1 (header and hero) · Northwind Doors']),
    removeStorage: async () => ({ ok: false }),
  })
  const storageFailure = await deleteLibraryImage(id, stored.deps)
  assert.equal(storageFailure.ok, false)
  if (!storageFailure.ok) {
    assert.equal(storageFailure.retry, true)
    assert.equal(storageFailure.message, STORAGE_RETRY_MESSAGE)
    assert.doesNotMatch(storageFailure.message, new RegExp(FILE))
  }
  assert.deepEqual(stored.calls, [], 'a storage failure does not close the library row')

  const database = deps({
    prepare: async () => ({ ok: false, status: 409, message: 'This image is saved inside branding settings this delete cannot change safely. Nothing was changed.' }),
  })
  const databaseFailure = await deleteLibraryImage(id, database.deps)
  assert.equal(databaseFailure.ok, false)
  if (!databaseFailure.ok) assert.match(databaseFailure.message, /Nothing was changed/)
  assert.deepEqual(database.calls, [], 'a database failure does not remove the stored file')

  const missing = deps({
    prepare: async () => prepared([]),
    removeStorage: async () => ({ ok: true }),
  })
  assert.equal((await deleteLibraryImage(id, missing.deps)).ok, true)

  assert.equal((await deleteLibraryImage('not-an-id', deps({ prepare: async () => prepared([]) }).deps)).ok, false)
  const missingFunction = classifyDeleteError('Could not find the function public.prepare_media_library_delete', 'PGRST202')
  assert.equal(missingFunction.status, 503)
  assert.match(missingFunction.message, /Nothing was changed/)
  const payload = readPreparePayload({ ok: true, phase: 'storage_pending', bucket: 'dealer-logos', object_path: 'a/library/b.png', places: ['Logo 1'] })
  assert.equal(payload.ok, true)
})

test('clearing a library reference falls back to the built-in logo or original banner artwork', () => {
  const row = mainHgiDealer({
    id: 'settings',
    logo_url: DELETED,
    logo_light_url: DELETED,
    logo_black_url: null,
    primary_color: '#112233',
    door_builder_appearance: { headerBackground: '#0f172a' },
  })
  const cleared = mainHgiPreviewDealer({ ...row, logo_url: null, logo_light_url: null })
  assert.equal(cleared.logo_url, MAIN_HGI_DEFAULT_LOGOS.original)
  assert.equal(cleared.primary_color, '#112233')
  assert.equal(cleared.door_builder_appearance?.headerBackground, '#0f172a')
  assert.doesNotMatch(String(cleared.logo_url), /library/)

  const banners = resolveMarketingBanners([
    { slot: 3, libraryImageUrl: null, headline: 'A New Look Starts at Your Door', imageUrl: null },
    { slot: 4, libraryImageUrl: null, headline: 'See Your Vision Come to Life', imageUrl: null },
    { slot: 1, libraryImageUrl: DELETED, imageUrl: 'https://signed.example/one' },
  ])
  const slot3 = banners.templates.find((item) => item.slot === 3)
  const slot4 = banners.templates.find((item) => item.slot === 4)
  const slot1 = banners.templates.find((item) => item.slot === 1)
  assert.match(slot3?.imageUrl ?? '', /banner-03-landscape/)
  assert.match(slot4?.imageUrl ?? '', /banner-04-landscape/)
  assert.equal(slot3?.headline, 'A New Look Starts at Your Door')
  assert.match(slot1?.imageUrl ?? '', /banner-01-landscape/)
  assert.equal(slot1?.imageSource, 'fixture')
  assert.equal([slot1, slot3, slot4].some((item) => item?.imageUrl === DELETED), false)
})
