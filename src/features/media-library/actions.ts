import {
  displayNameAllowed,
  deletionDecision,
  replacementDecision,
  validateMediaFile,
  type MediaAsset,
  type MediaCategory,
} from './catalog.ts'
import { readImageSize } from './loadCatalog.ts'

export type MediaActionResult = { ok: true; message: string } | { ok: false; message: string }

function unavailable(error: { code?: string; message?: string } | null): boolean {
  const code = error?.code ?? ''
  const message = error?.message ?? ''
  return code === '42P01' || code === 'PGRST205' || code === 'PGRST204' || code === '42703' || /schema cache|relation|column|row-level security|not authorized|403/i.test(message)
}

async function client() {
  const { supabase } = await import('../../lib/supabase')
  return supabase
}

function publicUrl(base: string, path: string): string {
  return `${base.replace(/\/$/, '')}/storage/v1/object/public/dealer-logos/${path}`
}

export async function uploadMediaFiles(input: {
  files: File[]
  folder: string
  category: MediaCategory
}): Promise<{ results: Array<{ file: string; ok: boolean; message: string }> }> {
  const supabase = await client()
  const base = import.meta.env.VITE_SUPABASE_URL ?? ''
  const ownerKind = input.folder === 'main-hgi' ? 'hgi' : 'dealer'
  const results: Array<{ file: string; ok: boolean; message: string }> = []
  for (const file of input.files) {
    const valid = validateMediaFile(file)
    if (!valid.ok) {
      results.push({ file: file.name, ok: false, message: valid.message })
      continue
    }
    const path = `${input.folder}/library/${crypto.randomUUID()}.${valid.extension}`
    const uploaded = await supabase.storage.from('dealer-logos').upload(path, file, { contentType: file.type, upsert: false })
    if (uploaded.error) {
      const denied = /row-level security|not authorized|403|unauthorized/i.test(uploaded.error.message)
      results.push({
        file: file.name,
        ok: false,
        message: denied
          ? 'This upload was refused. Dealer Admins can add library files after the media library storage policy is applied. Home Guard admins can upload with the existing logo policy.'
          : 'This file could not be uploaded. Nothing else was changed.',
      })
      continue
    }
    const size = await readImageSize(file)
    const url = `${publicUrl(base, path)}?v=${Date.now()}`
    const saved = await supabase.from('media_assets').insert({
      bucket: 'dealer-logos',
      object_path: path,
      public_url: url,
      display_name: file.name.replace(/\.[^.]+$/, '') || file.name,
      filename: file.name,
      category: input.category,
      mime_type: file.type,
      byte_size: file.size,
      width: size?.width ?? null,
      height: size?.height ?? null,
      owner_kind: ownerKind,
      dealer_id: ownerKind === 'dealer' ? input.folder : null,
    })
    if (saved.error && !unavailable(saved.error)) {
      results.push({ file: file.name, ok: true, message: 'Uploaded. The display name could not be saved, so the filename is used.' })
      continue
    }
    results.push({
      file: file.name,
      ok: true,
      message: saved.error ? 'Uploaded to the existing logo bucket. The display name is saved after the media library table is applied.' : 'Uploaded.',
    })
  }
  return { results }
}

export async function renameMediaAsset(asset: MediaAsset, displayName: string): Promise<MediaActionResult> {
  const name = displayNameAllowed(displayName)
  if (!name.ok) return name
  if (!asset.metadataId) {
    return { ok: false, message: 'This file keeps the name it was uploaded with. A display name can be saved for library uploads after the media library table is applied.' }
  }
  const supabase = await client()
  const { error } = await supabase.from('media_assets').update({ display_name: name.name }).eq('id', asset.metadataId)
  if (error) {
    if (unavailable(error)) return { ok: false, message: 'Display names are saved after the media library table is applied.' }
    return { ok: false, message: 'The display name could not be saved.' }
  }
  return { ok: true, message: 'Display name saved.' }
}

export async function deleteMediaAsset(asset: MediaAsset): Promise<MediaActionResult> {
  const decision = deletionDecision(asset)
  if (!decision.allowed || !asset.metadataId) return { ok: false, message: decision.reason || 'This image cannot be deleted.' }
  const supabase = await client()
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, message: 'Sign in again to delete this image. Nothing was changed.' }
  let response: Response
  try {
    response = await fetch('/api/media-library', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId: asset.metadataId }),
    })
  } catch {
    return { ok: false, message: 'The image could not be deleted. Nothing was changed.' }
  }
  const contentType = response.headers.get('content-type') ?? ''
  const payload = contentType.includes('application/json')
    ? await response.json() as { ok?: boolean; message?: string; error?: string }
    : {}
  const message = payload.message || payload.error || 'The image could not be deleted. Nothing was changed.'
  if (!response.ok || payload.ok !== true) return { ok: false, message }
  return { ok: true, message }
}

export async function replaceMediaAsset(asset: MediaAsset, file: File): Promise<MediaActionResult> {
  const decision = replacementDecision(asset)
  if (!decision.allowed || !asset.path) return { ok: false, message: decision.reason }
  const valid = validateMediaFile(file)
  if (!valid.ok) return valid
  const folder = asset.path.split('/').slice(0, -1).join('/')
  const nextPath = `${folder}/${crypto.randomUUID()}.${valid.extension}`
  const supabase = await client()
  const base = import.meta.env.VITE_SUPABASE_URL ?? ''
  const uploaded = await supabase.storage.from('dealer-logos').upload(nextPath, file, { contentType: file.type, upsert: false })
  if (uploaded.error) return { ok: false, message: 'The replacement could not be uploaded. The current file is unchanged.' }
  const size = await readImageSize(file)
  const url = `${publicUrl(base, nextPath)}?v=${Date.now()}`
  if (asset.metadataId) {
    const saved = await supabase.from('media_assets').update({
      object_path: nextPath,
      public_url: url,
      filename: file.name,
      mime_type: file.type,
      byte_size: file.size,
      width: size?.width ?? null,
      height: size?.height ?? null,
    }).eq('id', asset.metadataId)
    if (saved.error) {
      await supabase.storage.from('dealer-logos').remove([nextPath])
      return { ok: false, message: 'The replacement was not kept because the library record could not be updated. The current file is unchanged.' }
    }
  }
  const removed = await supabase.storage.from('dealer-logos').remove([asset.path])
  if (removed.error) {
    if (asset.metadataId) {
      await supabase.from('media_assets').update({
        object_path: asset.path,
        public_url: asset.publicUrl,
        filename: asset.filename,
        mime_type: asset.mime,
        byte_size: asset.bytes,
        width: asset.width,
        height: asset.height,
      }).eq('id', asset.metadataId)
    }
    await supabase.storage.from('dealer-logos').remove([nextPath])
    return {
      ok: false,
      message: /in use/i.test(removed.error.message)
        ? 'This image is in use and cannot be replaced. The current file is unchanged.'
        : 'The current file could not be replaced. It is unchanged.',
    }
  }
  return { ok: true, message: 'Replaced the unused library file. Placements that already use another URL are unchanged.' }
}
