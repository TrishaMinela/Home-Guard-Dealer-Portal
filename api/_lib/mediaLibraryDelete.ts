/**
 * Server-side Media Library delete.
 *
 * prepare_media_library_delete clears image references and marks the row storage_pending.
 * The stored file is removed only after that succeeds. finish_media_library_delete drops
 * the library row only after the file is gone. A storage failure leaves the tombstone so
 * the same delete can be retried, and published pages are not left pointing at the file.
 */

export type PrepareSuccess = {
  ok: true
  phase: 'storage_pending'
  bucket: string
  objectPath: string
  places: string[]
}

export type DeleteFailure = { ok: false; status: number; message: string; retry?: boolean }

export type DeleteSuccess = { ok: true; message: string }

export const STORAGE_RETRY_MESSAGE = 'This image was removed from every placement, but the file could not be deleted from storage. It is not shown on the website. Try deleting it again.'
export const FINISH_RETRY_MESSAGE = 'This image was removed from the website and from storage, but the library record could not be closed. Try deleting it again. Published pages are not left pointing at it.'

const ASSET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function deletionSuccessMessage(places: readonly string[]): string {
  if (places.length === 0) return 'Deleted this image.'
  return `Deleted this image. It was also removed from ${places.join('; ')}.`
}

export function classifyDeleteError(message: string, code?: string): DeleteFailure {
  if (code === 'PGRST202' || /could not find the function|schema cache/i.test(message)) {
    return { ok: false, status: 503, message: 'Deleting an in-use image is available after the media library delete update is applied. Nothing was changed.' }
  }
  if (/not found/i.test(message)) return { ok: false, status: 404, message }
  if (/authentication|permission|super admin|dealer member|dealership|only a media library|built-in artwork|does not match/i.test(message)) {
    return { ok: false, status: 403, message }
  }
  if (/cannot change|cannot update safely|nothing was changed|still there|not waiting/i.test(message)) {
    return { ok: false, status: 409, message }
  }
  return { ok: false, status: 500, message: 'The image could not be deleted. Nothing was changed.' }
}

export function readPreparePayload(value: unknown): PrepareSuccess | DeleteFailure {
  if (!value || typeof value !== 'object') return { ok: false, status: 500, message: 'The image could not be deleted. Nothing was changed.' }
  const row = value as { ok?: unknown; phase?: unknown; bucket?: unknown; object_path?: unknown; places?: unknown }
  if (row.ok !== true || row.phase !== 'storage_pending' || row.bucket !== 'dealer-logos' || typeof row.object_path !== 'string') {
    return { ok: false, status: 500, message: 'The image could not be deleted. Nothing was changed.' }
  }
  const places = Array.isArray(row.places) ? row.places.filter((place): place is string => typeof place === 'string' && place.trim().length > 0) : []
  return { ok: true, phase: 'storage_pending', bucket: 'dealer-logos', objectPath: row.object_path, places }
}

export type MediaDeleteDeps = {
  prepare: (assetId: string) => Promise<PrepareSuccess | DeleteFailure>
  /** Missing object is success: a previous attempt may already have removed the file. */
  removeStorage: (objectPath: string) => Promise<{ ok: true } | { ok: false; missing?: boolean }>
  finish: (assetId: string) => Promise<{ ok: true } | DeleteFailure>
}

export async function deleteLibraryImage(assetId: string, deps: MediaDeleteDeps): Promise<DeleteSuccess | DeleteFailure> {
  if (!ASSET_ID.test(assetId)) return { ok: false, status: 400, message: 'A library image is required. Nothing was changed.' }
  const prepared = await deps.prepare(assetId)
  if (!prepared.ok) return prepared
  const removed = await deps.removeStorage(prepared.objectPath)
  if (!removed.ok) return { ok: false, status: 503, retry: true, message: STORAGE_RETRY_MESSAGE }
  const finished = await deps.finish(assetId)
  if (!finished.ok) return { ...finished, retry: true, message: finished.message || FINISH_RETRY_MESSAGE }
  return { ok: true, message: deletionSuccessMessage(prepared.places) }
}
