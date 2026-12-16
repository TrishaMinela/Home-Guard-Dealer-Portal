/**
 * Media Library catalog. Existing logos and banners are indexed from the records that already point at them.
 * Nothing here copies, moves, or deletes a stored file. Library-only uploads live beside those files under
 * dealer-logos/{owner}/library/{id}.{ext} and are the only files this screen will delete.
 */

export const MEDIA_MAX_BYTES = 5 * 1024 * 1024

export type MediaCategory = 'logo' | 'banner' | 'other'
export type MediaOwnerKind = 'hgi' | 'dealer' | 'external'
export type MediaUsageKind = 'logo' | 'banner'

export type MediaUsage = {
  kind: MediaUsageKind
  label: string
  ownerId: string
  ownerName: string
}

export type MediaAsset = {
  id: string
  filename: string
  displayName: string
  category: MediaCategory
  mime: string | null
  width: number | null
  height: number | null
  bytes: number | null
  uploadedAt: string | null
  /** What the thumbnail uses. May be a local preview or a short-lived signed URL. */
  url: string
  /** Stable public dealer-logos URL, when this file has one. Null for private banner templates and external files. */
  publicUrl: string | null
  urlExpires: boolean
  bucket: 'dealer-logos' | 'marketing-banner-templates' | null
  path: string | null
  ownerKind: MediaOwnerKind
  ownerId: string | null
  ownerName: string
  external: boolean
  svg: boolean
  /** True only for files stored under dealer-logos/{owner}/library/. Those are the files this screen can delete. */
  libraryOwned: boolean
  metadataId: string | null
  /** active can be assigned. storage_pending means placements are already cleared and the file removal can be retried. */
  status?: 'active' | 'deleting' | 'storage_pending'
  usages: MediaUsage[]
}

export type MediaLibraryScope =
  | { kind: 'super' }
  | { kind: 'dealer'; dealerId: string; dealerName: string }
  | { kind: 'main-hgi' }

export type MediaKindFilter = 'all' | MediaCategory
export type MediaOwnerFilter = 'all' | 'hgi' | string

export const DEALER_LOGO_FIELDS: ReadonlyArray<{ field: string; label: string }> = [
  { field: 'logo_url', label: 'Logo 1' },
  { field: 'logo_source_url', label: 'Logo 1 original file' },
  { field: 'logo_light_url', label: 'Logo 1 white' },
  { field: 'logo_black_url', label: 'Logo 1 black' },
  { field: 'logo_generated_light_url', label: 'Logo 1 generated white' },
  { field: 'logo_generated_black_url', label: 'Logo 1 generated black' },
  { field: 'logo_secondary_url', label: 'Logo 2' },
  { field: 'logo_secondary_source_url', label: 'Logo 2 original file' },
  { field: 'logo_secondary_light_url', label: 'Logo 2 white' },
  { field: 'logo_secondary_black_url', label: 'Logo 2 black' },
  { field: 'logo_secondary_generated_light_url', label: 'Logo 2 generated white' },
  { field: 'logo_secondary_generated_black_url', label: 'Logo 2 generated black' },
]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LIBRARY_FILE = /^library\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp)$/i

export type LogoReferenceInput = {
  ownerKind: 'dealer' | 'hgi'
  ownerId: string
  ownerName: string
  field: string
  label: string
  url: string | null | undefined
}

export type BannerReferenceInput = {
  slot: number
  headline: string
  imagePath: string | null
  imageUrl: string | null
  width: number | null
  height: number | null
  /** Public dealer-logos URL when this banner points at a library file instead of its private template. */
  libraryImageUrl?: string | null
}

export type LibraryRowInput = {
  id: string
  bucket: string
  objectPath: string
  publicUrl: string | null
  displayName: string
  filename: string
  category: MediaCategory
  mimeType: string | null
  byteSize: number | null
  width: number | null
  height: number | null
  ownerKind: 'hgi' | 'dealer'
  dealerId: string | null
  dealerName: string | null
  createdAt: string | null
  status?: 'active' | 'deleting' | 'storage_pending'
}

export type StorageFileInput = {
  path: string
  name: string
  createdAt: string | null
  bytes: number | null
  publicUrl: string
}

type Draft = MediaAsset

function filenameFromPath(path: string): string {
  const name = path.split('/').pop() || 'image'
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

export function dealerLogoObjectPath(url: string): string | null {
  const match = /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/dealer-logos\/([^?#]+)/i.exec(url.trim())
  if (!match?.[1]) return null
  let path = match[1]
  try {
    path = decodeURIComponent(path)
  } catch {
    return null
  }
  if (path.startsWith('/') || path.includes('\\') || path.includes('//')) return null
  const parts = path.split('/')
  if (parts.some((part) => part.length === 0 || part === '.' || part === '..')) return null
  return path
}

export function isRasterPath(path: string): boolean {
  return /\.(png|jpe?g|webp)$/i.test(path)
}

export function isSvgPath(path: string): boolean {
  return /\.svg$/i.test(path)
}

function mimeForPath(path: string): string | null {
  const lower = path.toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  return null
}

function folderOf(path: string): string {
  return path.split('/')[0] ?? ''
}

function ownerFromFolder(folder: string, names: Map<string, string>): { ownerKind: MediaOwnerKind; ownerId: string | null; ownerName: string } {
  if (folder === 'main-hgi') return { ownerKind: 'hgi', ownerId: 'main-hgi', ownerName: 'Home Guard Industries' }
  if (UUID.test(folder)) return { ownerKind: 'dealer', ownerId: folder, ownerName: names.get(folder) ?? 'Dealership' }
  return { ownerKind: 'external', ownerId: null, ownerName: 'External' }
}

export function libraryImageUrlAllowed(url: string): boolean {
  const path = dealerLogoObjectPath(url)
  if (!path || !isRasterPath(path)) return false
  const folder = folderOf(path)
  return folder === 'main-hgi' || UUID.test(folder)
}

export function validateMediaFile(file: { type: string; size: number; name: string }): { ok: true; extension: 'png' | 'jpg' | 'webp' } | { ok: false; message: string } {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
    return { ok: false, message: 'SVG files are not accepted. The logo bucket only allows PNG, JPEG, and WebP, and this Portal does not sanitize SVG.' }
  }
  const extension = file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : null
  if (!extension) return { ok: false, message: 'Upload a PNG, JPEG, or WebP image.' }
  if (file.size <= 0 || file.size > MEDIA_MAX_BYTES) return { ok: false, message: 'Images must be 5 MB or smaller, the same limit as dealer logos.' }
  return { ok: true, extension }
}

export function formatBytes(bytes: number | null): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return 'Not recorded'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatUploaded(iso: string | null): string {
  if (!iso) return 'Not recorded'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Not recorded'
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

function emptyDraft(id: string, url: string): Draft {
  const filename = filenameFromPath(url.split('?')[0] ?? url)
  return {
    id,
    filename,
    displayName: filename,
    category: 'other',
    mime: null,
    width: null,
    height: null,
    bytes: null,
    uploadedAt: null,
    url,
    publicUrl: null,
    urlExpires: false,
    bucket: null,
    path: null,
    ownerKind: 'external',
    ownerId: null,
    ownerName: 'External',
    external: true,
    svg: isSvgPath(filename),
    libraryOwned: false,
    metadataId: null,
    status: 'active',
    usages: [],
  }
}

function applyPath(draft: Draft, bucket: Draft['bucket'], path: string, names: Map<string, string>) {
  draft.bucket = bucket
  draft.path = path
  draft.filename = filenameFromPath(path)
  draft.mime = draft.mime ?? mimeForPath(path)
  draft.svg = isSvgPath(path)
  draft.external = false
  if (bucket === 'dealer-logos') {
    const owner = ownerFromFolder(folderOf(path), names)
    draft.ownerKind = owner.ownerKind
    draft.ownerId = owner.ownerId
    draft.ownerName = owner.ownerName
    draft.libraryOwned = LIBRARY_FILE.test(path.slice(path.indexOf('/') + 1)) && (owner.ownerKind === 'dealer' || owner.ownerKind === 'hgi')
  }
  if (bucket === 'marketing-banner-templates') {
    draft.ownerKind = 'hgi'
    draft.ownerId = 'hgi'
    draft.ownerName = 'Home Guard Industries'
    draft.libraryOwned = false
    draft.urlExpires = true
  }
}

function addUsage(draft: Draft, usage: MediaUsage) {
  const key = `${usage.kind}|${usage.ownerId}|${usage.label}`
  if (draft.usages.some((item) => `${item.kind}|${item.ownerId}|${item.label}` === key)) return
  draft.usages.push(usage)
}

function preferCategory(draft: Draft, category: MediaCategory) {
  if (draft.category === 'logo') return
  if (category === 'logo' || draft.category === 'other') draft.category = category
}

export function buildMediaCatalog(input: {
  logos?: LogoReferenceInput[]
  banners?: BannerReferenceInput[]
  libraryRows?: LibraryRowInput[]
  storageFiles?: StorageFileInput[]
  dealerNames?: Array<{ id: string; name: string }>
}): MediaAsset[] {
  const names = new Map((input.dealerNames ?? []).map((dealer) => [dealer.id, dealer.name]))
  for (const logo of input.logos ?? []) if (logo.ownerKind === 'dealer') names.set(logo.ownerId, logo.ownerName)
  const byId = new Map<string, Draft>()

  const ensure = (id: string, url: string) => {
    const existing = byId.get(id)
    if (existing) return existing
    const created = emptyDraft(id, url)
    byId.set(id, created)
    return created
  }

  for (const logo of input.logos ?? []) {
    const raw = logo.url?.trim()
    if (!raw) continue
    const path = dealerLogoObjectPath(raw)
    const id = path ? `dealer-logos:${path.toLowerCase()}` : `url:${raw.split('?')[0]?.toLowerCase()}`
    const draft = ensure(id, raw)
    if (path) {
      applyPath(draft, 'dealer-logos', path, names)
      draft.publicUrl = raw
      draft.url = raw
    }
    addUsage(draft, {
      kind: 'logo',
      label: logo.label,
      ownerId: logo.ownerKind === 'hgi' ? 'main-hgi' : logo.ownerId,
      ownerName: logo.ownerName,
    })
    preferCategory(draft, 'logo')
    if (!draft.displayName || draft.displayName === draft.filename) draft.displayName = draft.filename
  }

  for (const banner of input.banners ?? []) {
    const libraryUrl = banner.libraryImageUrl?.trim() || ''
    const libraryPath = libraryUrl ? dealerLogoObjectPath(libraryUrl) : null
    if (libraryPath) {
      const id = `dealer-logos:${libraryPath.toLowerCase()}`
      const draft = ensure(id, libraryUrl)
      applyPath(draft, 'dealer-logos', libraryPath, names)
      draft.publicUrl = libraryUrl
      draft.url = libraryUrl
      if (banner.width) draft.width = draft.width ?? banner.width
      if (banner.height) draft.height = draft.height ?? banner.height
      addUsage(draft, { kind: 'banner', label: `Banner ${banner.slot} · ${banner.headline}`, ownerId: 'hgi', ownerName: 'Home Guard Industries' })
      preferCategory(draft, 'banner')
    }
    if (banner.imagePath) {
      const id = `marketing-banner-templates:${banner.imagePath}`
      const draft = ensure(id, banner.imageUrl || banner.imagePath)
      applyPath(draft, 'marketing-banner-templates', banner.imagePath, names)
      if (banner.imageUrl) draft.url = banner.imageUrl
      if (banner.width) draft.width = banner.width
      if (banner.height) draft.height = banner.height
      addUsage(draft, { kind: 'banner', label: `Banner ${banner.slot} · ${banner.headline}`, ownerId: 'hgi', ownerName: 'Home Guard Industries' })
      preferCategory(draft, 'banner')
      draft.displayName = draft.displayName === draft.filename ? `Banner ${banner.slot}` : draft.displayName
    }
  }

  for (const row of input.libraryRows ?? []) {
    if (row.bucket !== 'dealer-logos') continue
    const path = row.objectPath.replace(/^\/+/, '')
    const id = `dealer-logos:${path.toLowerCase()}`
    const url = row.publicUrl?.trim() || id
    const draft = ensure(id, url)
    applyPath(draft, 'dealer-logos', path, names)
    if (row.publicUrl) {
      draft.publicUrl = row.publicUrl
      draft.url = row.publicUrl
    }
    draft.metadataId = row.id
    draft.displayName = row.displayName.trim() || draft.filename
    draft.filename = row.filename.trim() || draft.filename
    if (draft.usages.length === 0) draft.category = row.category
    else preferCategory(draft, row.category)
    draft.mime = row.mimeType ?? draft.mime
    draft.bytes = row.byteSize ?? draft.bytes
    draft.width = row.width ?? draft.width
    draft.height = row.height ?? draft.height
    draft.uploadedAt = row.createdAt ?? draft.uploadedAt
    draft.status = row.status ?? draft.status ?? 'active'
    if (row.ownerKind === 'dealer' && row.dealerId) {
      draft.ownerKind = 'dealer'
      draft.ownerId = row.dealerId
      draft.ownerName = row.dealerName || names.get(row.dealerId) || draft.ownerName
    }
    if (row.ownerKind === 'hgi') {
      draft.ownerKind = 'hgi'
      draft.ownerId = 'main-hgi'
      draft.ownerName = 'Home Guard Industries'
    }
  }

  for (const file of input.storageFiles ?? []) {
    const path = file.path.replace(/^\/+/, '')
    if (!LIBRARY_FILE.test(path.slice(path.indexOf('/') + 1))) continue
    const id = `dealer-logos:${path.toLowerCase()}`
    const draft = ensure(id, file.publicUrl)
    const knownName = draft.metadataId ? draft.filename : null
    const knownTitle = draft.metadataId ? draft.displayName : null
    applyPath(draft, 'dealer-logos', path, names)
    if (knownName) draft.filename = knownName
    if (knownTitle) draft.displayName = knownTitle
    draft.publicUrl = file.publicUrl
    draft.url = draft.url || file.publicUrl
    draft.bytes = draft.bytes ?? file.bytes
    draft.uploadedAt = draft.uploadedAt ?? file.createdAt
    if (!knownTitle && draft.displayName === draft.filename) draft.displayName = file.name
  }

  return [...byId.values()].sort((a, b) => a.displayName.localeCompare(b.displayName) || a.filename.localeCompare(b.filename))
}

export function visibleAssets(assets: readonly MediaAsset[], scope: MediaLibraryScope): MediaAsset[] {
  if (scope.kind === 'super') return [...assets]
  if (scope.kind === 'main-hgi') {
    return assets.filter((asset) => asset.ownerId === 'main-hgi' || (asset.ownerKind === 'hgi' && asset.bucket !== 'marketing-banner-templates'))
  }
  return assets.filter((asset) => {
    if (asset.bucket === 'marketing-banner-templates') return false
    if (asset.ownerKind === 'hgi' || asset.ownerId === 'main-hgi' || asset.ownerId === 'hgi') return false
    if (asset.ownerId && asset.ownerId !== scope.dealerId) return false
    if (asset.path && folderOf(asset.path) !== scope.dealerId) return false
    if (asset.ownerId === scope.dealerId) return true
    return asset.usages.some((usage) => usage.ownerId === scope.dealerId) && asset.usages.every((usage) => usage.ownerId === scope.dealerId)
  })
}

export function matchesKind(asset: MediaAsset, kind: MediaKindFilter): boolean {
  if (kind === 'all') return true
  if (kind === 'logo') return asset.category === 'logo' || asset.usages.some((usage) => usage.kind === 'logo')
  if (kind === 'banner') return asset.category === 'banner' || asset.usages.some((usage) => usage.kind === 'banner')
  return asset.category === 'other' && asset.usages.every((usage) => usage.kind !== 'logo' && usage.kind !== 'banner')
}

export function matchesOwner(asset: MediaAsset, owner: MediaOwnerFilter): boolean {
  if (owner === 'all') return true
  if (owner === 'hgi') return asset.ownerId === 'main-hgi' || asset.ownerId === 'hgi' || asset.ownerKind === 'hgi'
  return asset.ownerId === owner || asset.usages.some((usage) => usage.ownerId === owner)
}

export function filterMedia(assets: readonly MediaAsset[], query: string, kind: MediaKindFilter, owner: MediaOwnerFilter): MediaAsset[] {
  const needle = query.trim().toLowerCase()
  return assets.filter((asset) => {
    if (!matchesKind(asset, kind) || !matchesOwner(asset, owner)) return false
    if (!needle) return true
    return `${asset.filename} ${asset.displayName}`.toLowerCase().includes(needle)
  })
}

export function usageLocation(usage: MediaUsage): string {
  const headerHero = usage.label === 'Logo 1' || usage.label === 'Logo 2' ? `${usage.label} (header and hero)` : usage.label
  if (usage.ownerId === 'main-hgi') return `Main HGI Branding Studio · ${headerHero}`
  if (usage.kind === 'banner') return `${usage.label} · ${usage.ownerName}`
  return `${headerHero} · ${usage.ownerName}`
}

/** Copy for the delete confirmation. Nothing is deleted until the person confirms. */
export function deleteConfirmationCopy(asset: MediaAsset): { message: string; details: string[] } {
  const details = asset.usages.map((usage) => usageLocation(usage))
  if (asset.status === 'storage_pending' && details.length === 0) {
    return {
      message: 'This image was already removed from the website, but the file is still stored. Deleting it again removes the stored file. This action cannot be undone.',
      details: [],
    }
  }
  if (details.length === 0) {
    return {
      message: 'This removes the unused library file. Logos, banners, and published pages that use a different file are left as they are. This action cannot be undone.',
      details: [],
    }
  }
  const places = details.length === 1 ? '1 place' : `${details.length} places`
  return {
    message: `This image is currently used in ${places}. Deleting it will also remove it from those locations. This action cannot be undone.`,
    details,
  }
}

export function selectableFor(asset: MediaAsset, purpose: 'logo' | 'banner'): boolean {
  if (asset.svg || (asset.status && asset.status !== 'active')) return false
  const url = asset.publicUrl
  if (!url) return false
  if (purpose === 'logo' || purpose === 'banner') return libraryImageUrlAllowed(url)
  return false
}

function libraryUpload(asset: MediaAsset): boolean {
  return Boolean(asset.metadataId) && asset.libraryOwned && !asset.external && !asset.svg && asset.bucket === 'dealer-logos' && Boolean(asset.path)
}

export function deletionDecision(asset: MediaAsset): { allowed: boolean; reason: string } {
  if (libraryUpload(asset)) return { allowed: true, reason: '' }
  if (asset.usages.length > 0) {
    const where = asset.usages.map((usage) => usageLocation(usage)).join('; ')
    return { allowed: false, reason: `This image is in use by ${where}. It is not a Media Library upload, so deleting it here would risk the published website.` }
  }
  if (asset.svg) return { allowed: false, reason: 'SVG files are listed for reference only. This Portal does not delete them.' }
  return { allowed: false, reason: 'This file is a live logo, a banner template, or hosted outside Portal storage. Remove it from Branding Studio or Marketing Banners. Deleting it here would risk the published website.' }
}

export function replacementDecision(asset: MediaAsset): { allowed: boolean; reason: string } {
  if (!libraryUpload(asset)) {
    if (asset.usages.length > 0) {
      return { allowed: false, reason: 'Replace is turned off while this file is in use. Replacing the stored file would change every placement that shares its URL, including the published website. Upload a new image, or choose a different one in that placement.' }
    }
    return { allowed: false, reason: deletionDecision(asset).reason }
  }
  if (asset.status === 'deleting' || asset.status === 'storage_pending') {
    return { allowed: false, reason: 'Replace is turned off while this file is being deleted.' }
  }
  if (asset.usages.length > 0) {
    return { allowed: false, reason: 'Replace is turned off while this file is in use. Replacing the stored file would change every placement that shares its URL, including the published website. Upload a new image, or choose a different one in that placement.' }
  }
  return { allowed: true, reason: 'This file is not used by a logo or banner. Replacing it uploads a new file and removes this unused one. Existing website URLs are not changed.' }
}

export type LogoAssignmentPlan =
  | { ok: false; message: string }
  | { ok: true; mode: 'main'; changes: { logo_url: string } }
  | { ok: true; mode: 'admin'; column: 'logo_url' | 'logo_secondary_url'; url: string }
  | { ok: true; mode: 'dealer'; rpc: 'update_my_dealer_logo_assets' | 'update_my_dealer_secondary_logo_assets'; args: Record<string, string> }

/** How a library selection is saved. The URL already stored is written through; no second upload is described here. */
export function logoAssignmentPlan(input: {
  mode: 'admin' | 'dealer' | 'main'
  dealerId: string
  slot: 'primary' | 'secondary'
  url: string
  current: {
    logo_url?: string | null
    logo_source_url?: string | null
    logo_light_url?: string | null
    logo_black_url?: string | null
    logo_secondary_url?: string | null
    logo_secondary_source_url?: string | null
    logo_secondary_light_url?: string | null
    logo_secondary_black_url?: string | null
  }
}): LogoAssignmentPlan {
  if (input.mode === 'main' && input.slot === 'secondary') {
    return { ok: false, message: 'The main Door Builder uses one logo.' }
  }
  const allowed = assignmentAllowed({ ...input, slot: input.slot })
  if (!allowed.ok) return allowed
  const url = input.url.trim()
  if (input.mode === 'main') return { ok: true, mode: 'main', changes: { logo_url: url } }
  if (input.mode === 'admin') {
    return { ok: true, mode: 'admin', column: input.slot === 'primary' ? 'logo_url' : 'logo_secondary_url', url }
  }
  if (input.slot === 'primary') {
    return {
      ok: true,
      mode: 'dealer',
      rpc: 'update_my_dealer_logo_assets',
      args: {
        p_dealer_id: input.dealerId,
        p_logo_url: url,
        p_logo_source_url: input.current.logo_source_url ?? '',
        p_logo_light_url: input.current.logo_light_url ?? '',
        p_logo_black_url: input.current.logo_black_url ?? '',
      },
    }
  }
  return {
    ok: true,
    mode: 'dealer',
    rpc: 'update_my_dealer_secondary_logo_assets',
    args: {
      p_dealer_id: input.dealerId,
      p_logo_secondary_url: url,
      p_logo_secondary_source_url: input.current.logo_secondary_source_url ?? '',
      p_logo_secondary_light_url: input.current.logo_secondary_light_url ?? '',
      p_logo_secondary_black_url: input.current.logo_secondary_black_url ?? '',
    },
  }
}

const PRIMARY_LOGO_FILE = /^logo(-light|-black|-source)?\.(png|jpe?g|webp)$/i
const SECONDARY_LOGO_FILE = /^logo-secondary(-light|-black|-source)?\.(png|jpe?g|webp)$/i

/** Same names the live dealer save functions accept, plus a library upload in that folder. */
export function dealerSlotFileAllowed(slot: 'primary' | 'secondary', relativePath: string): boolean {
  if (LIBRARY_FILE.test(relativePath)) return true
  return slot === 'primary' ? PRIMARY_LOGO_FILE.test(relativePath) : SECONDARY_LOGO_FILE.test(relativePath)
}

export function assignmentAllowed(input: { mode: 'admin' | 'dealer' | 'main'; dealerId: string; slot?: 'primary' | 'secondary'; url: string }): { ok: true } | { ok: false; message: string } {
  const path = dealerLogoObjectPath(input.url)
  if (!path || !isRasterPath(path)) {
    return { ok: false, message: 'Choose a PNG, JPEG, or WebP that is already stored in the Portal logo library.' }
  }
  const folder = folderOf(path)
  if (input.mode === 'main') {
    if (folder !== 'main-hgi') return { ok: false, message: 'The main Door Builder can only use a Home Guard file.' }
    return { ok: true }
  }
  if (input.mode === 'dealer') {
    if (folder !== input.dealerId) return { ok: false, message: 'Choose a file from your own dealership.' }
    const relative = path.slice(folder.length + 1)
    const slot = input.slot ?? 'primary'
    if (!dealerSlotFileAllowed(slot, relative)) {
      return {
        ok: false,
        message: slot === 'primary'
          ? 'Logo 1 can use this dealership\'s Logo 1 files or a Media Library upload. Logo 2 files stay on Logo 2.'
          : 'Logo 2 can use this dealership\'s Logo 2 files or a Media Library upload. Logo 1 files stay on Logo 1.',
      }
    }
    return { ok: true }
  }
  if (folder !== 'main-hgi' && !UUID.test(folder)) return { ok: false, message: 'Choose a file from Portal storage.' }
  return { ok: true }
}

export function uploadFolderFor(scope: MediaLibraryScope, ownerFilter: MediaOwnerFilter): string {
  if (scope.kind === 'dealer') return scope.dealerId
  if (scope.kind === 'main-hgi') return 'main-hgi'
  if (ownerFilter !== 'all' && ownerFilter !== 'hgi') return ownerFilter
  return 'main-hgi'
}

export function displayNameAllowed(value: string): { ok: true; name: string } | { ok: false; message: string } {
  const name = value.trim()
  if (!name) return { ok: false, message: 'Enter a display name.' }
  if (name.length > 160) return { ok: false, message: 'Use a display name of 160 characters or fewer.' }
  return { ok: true, name }
}
