import {
  DEALER_LOGO_FIELDS,
  buildMediaCatalog,
  visibleAssets,
  type BannerReferenceInput,
  type LibraryRowInput,
  type LogoReferenceInput,
  type MediaAsset,
  type MediaCategory,
  type MediaLibraryScope,
  type StorageFileInput,
} from './catalog.ts'

export type MediaLoadResult = {
  assets: MediaAsset[]
  metadataAvailable: boolean
  notice: string | null
}

type QueryError = { code?: string; message?: string } | null

function missingRelation(error: QueryError): boolean {
  const code = error?.code ?? ''
  const message = error?.message ?? ''
  return code === '42P01' || code === 'PGRST205' || code === 'PGRST204' || code === '42703' || /schema cache|relation|column|not found/i.test(message)
}

async function client() {
  const { supabase } = await import('../../lib/supabase')
  return supabase
}

function logoReferences(rows: Array<Record<string, unknown>>, ownerKind: 'dealer' | 'hgi', ownerId: (row: Record<string, unknown>) => string, ownerName: (row: Record<string, unknown>) => string): LogoReferenceInput[] {
  const references: LogoReferenceInput[] = []
  for (const row of rows) {
    for (const field of DEALER_LOGO_FIELDS) {
      const url = row[field.field]
      if (typeof url !== 'string' || !url.trim()) continue
      references.push({
        ownerKind,
        ownerId: ownerId(row),
        ownerName: ownerName(row),
        field: field.field,
        label: field.label,
        url,
      })
    }
  }
  return references
}

async function selectDealers(scope: MediaLibraryScope): Promise<{ rows: Array<Record<string, unknown>>; names: Array<{ id: string; name: string }> }> {
  const supabase = await client()
  const base = 'id, company_name, created_at, logo_url, logo_light_url, logo_generated_light_url'
  let query = supabase.from('dealers').select(base)
  if (scope.kind === 'dealer') query = query.eq('id', scope.dealerId)
  if (scope.kind === 'main-hgi') return { rows: [], names: [] }
  const first = await query
  if (first.error || !first.data) return { rows: [], names: [] }
  const rows = first.data as unknown as Array<Record<string, unknown>>
  const ids = rows.map((row) => String(row.id))
  const extraSelects = [
    () => supabase.from('dealers').select('id, logo_source_url, logo_black_url, logo_generated_black_url'),
    () => supabase.from('dealers').select('id, logo_secondary_url, logo_secondary_source_url, logo_secondary_light_url, logo_secondary_black_url, logo_secondary_generated_light_url, logo_secondary_generated_black_url'),
  ]
  for (const select of extraSelects) {
    let extraQuery = select()
    if (scope.kind === 'dealer') extraQuery = extraQuery.eq('id', scope.dealerId)
    const extra = await extraQuery
    if (extra.error || !extra.data) continue
    const byId = new Map((extra.data as unknown as Array<Record<string, unknown>>).map((row) => [String(row.id), row]))
    for (const row of rows) Object.assign(row, byId.get(String(row.id)) ?? {})
  }
  return {
    rows,
    names: rows.map((row) => ({ id: String(row.id), name: typeof row.company_name === 'string' ? row.company_name : 'Dealership' })).filter((dealer) => ids.includes(dealer.id)),
  }
}

async function selectMainHgi(): Promise<LogoReferenceInput[]> {
  const supabase = await client()
  const result = await supabase.from('home_guard_settings').select('*').limit(1).maybeSingle()
  if (result.error || !result.data) return []
  return logoReferences([result.data as Record<string, unknown>], 'hgi', () => 'main-hgi', () => 'Home Guard Industries')
}

async function selectBanners(): Promise<BannerReferenceInput[]> {
  const supabase = await client()
  const result = await supabase.from('marketing_banner_templates').select('slot, headline, image_path, image_width, image_height')
  if (result.error || !result.data) return []
  const library = await supabase.from('marketing_banner_templates').select('slot, library_image_url')
  const libraryBySlot = new Map<number, string>()
  if (!library.error && library.data) {
    for (const row of library.data as Array<{ slot: number; library_image_url: string | null }>) {
      if (row.library_image_url) libraryBySlot.set(row.slot, row.library_image_url)
    }
  }
  const banners: BannerReferenceInput[] = []
  for (const row of result.data as Array<{ slot: number; headline: string | null; image_path: string | null; image_width: number | null; image_height: number | null }>) {
    let imageUrl: string | null = null
    if (row.image_path) {
      const signed = await supabase.storage.from('marketing-banner-templates').createSignedUrl(row.image_path, 60 * 30)
      imageUrl = signed.data?.signedUrl ?? null
    }
    banners.push({
      slot: row.slot,
      headline: row.headline?.trim() || `Banner ${row.slot}`,
      imagePath: row.image_path,
      imageUrl,
      width: row.image_width,
      height: row.image_height,
      libraryImageUrl: libraryBySlot.get(row.slot) ?? null,
    })
  }
  return banners
}

async function selectLibraryRows(): Promise<{ rows: LibraryRowInput[]; available: boolean }> {
  const supabase = await client()
  const columns = 'id, bucket, object_path, public_url, display_name, filename, category, mime_type, byte_size, width, height, owner_kind, dealer_id, created_at'
  let result = await supabase.from('media_assets').select(`${columns}, status`)
  const statusMissing = result.error && (result.error.code === '42703' || result.error.code === 'PGRST204' || /status/i.test(result.error.message ?? ''))
  if (statusMissing) result = await supabase.from('media_assets').select(columns)
  if (result.error) return { rows: [], available: !missingRelation(result.error) }
  const rows = (result.data ?? []) as Array<Record<string, unknown>>
  return {
    available: true,
    rows: rows.flatMap((row) => {
      const category = row.category === 'logo' || row.category === 'banner' || row.category === 'other' ? row.category : 'other'
      const ownerKind = row.owner_kind === 'hgi' || row.owner_kind === 'dealer' ? row.owner_kind : null
      if (!ownerKind || typeof row.object_path !== 'string' || typeof row.id !== 'string') return []
      return [{
        id: row.id,
        bucket: typeof row.bucket === 'string' ? row.bucket : '',
        objectPath: row.object_path,
        publicUrl: typeof row.public_url === 'string' ? row.public_url : null,
        displayName: typeof row.display_name === 'string' ? row.display_name : '',
        filename: typeof row.filename === 'string' ? row.filename : '',
        category: category as MediaCategory,
        mimeType: typeof row.mime_type === 'string' ? row.mime_type : null,
        byteSize: typeof row.byte_size === 'number' ? row.byte_size : null,
        width: typeof row.width === 'number' ? row.width : null,
        height: typeof row.height === 'number' ? row.height : null,
        ownerKind,
        dealerId: typeof row.dealer_id === 'string' ? row.dealer_id : null,
        dealerName: null,
        createdAt: typeof row.created_at === 'string' ? row.created_at : null,
        status: row.status === 'deleting' || row.status === 'storage_pending' || row.status === 'active' ? row.status : 'active',
      }]
    }),
  }
}

async function listLibraryFolder(folder: string): Promise<StorageFileInput[]> {
  const supabase = await client()
  const listed = await supabase.storage.from('dealer-logos').list(`${folder}/library`, { limit: 100 })
  if (listed.error || !listed.data) return []
  const base = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '') ?? ''
  return listed.data.flatMap((file) => {
    if (!file.name || file.name === '.emptyFolderPlaceholder') return []
    const path = `${folder}/library/${file.name}`
    const metadata = file.metadata as { size?: number } | null
    return [{
      path,
      name: file.name,
      createdAt: file.created_at ?? null,
      bytes: typeof metadata?.size === 'number' ? metadata.size : null,
      publicUrl: `${base}/storage/v1/object/public/dealer-logos/${path}`,
    }]
  })
}

export async function loadMediaCatalog(scope: MediaLibraryScope): Promise<MediaLoadResult> {
  const dealers = await selectDealers(scope)
  const includeHgi = scope.kind !== 'dealer'
  const includeBanners = scope.kind === 'super'
  const [hgi, banners, library] = await Promise.all([
    includeHgi ? selectMainHgi() : Promise.resolve([]),
    includeBanners ? selectBanners() : Promise.resolve([]),
    selectLibraryRows(),
  ])
  const folders = new Set<string>()
  if (scope.kind === 'dealer') folders.add(scope.dealerId)
  if (scope.kind === 'main-hgi' || scope.kind === 'super') folders.add('main-hgi')
  if (scope.kind === 'super') for (const dealer of dealers.names) folders.add(dealer.id)
  const storageGroups = await Promise.all([...folders].map((folder) => listLibraryFolder(folder)))
  const assets = visibleAssets(buildMediaCatalog({
    logos: [...logoReferences(dealers.rows, 'dealer', (row) => String(row.id), (row) => (typeof row.company_name === 'string' ? row.company_name : 'Dealership')), ...hgi],
    banners,
    libraryRows: library.rows,
    storageFiles: storageGroups.flat(),
    dealerNames: dealers.names,
  }), scope)
  const notice = library.available
    ? null
    : 'Existing logos and banners are listed from their current records. New library uploads still go into the logo bucket. Display names are saved after the media library table is applied.'
  return { assets, metadataAvailable: library.available, notice }
}

export async function readImageSize(file: File): Promise<{ width: number; height: number } | null> {
  const url = URL.createObjectURL(file)
  try {
    const size = await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
      image.onerror = () => reject(new Error('unreadable'))
      image.src = url
    })
    if (size.width < 1 || size.height < 1) return null
    return size
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
