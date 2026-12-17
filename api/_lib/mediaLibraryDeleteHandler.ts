import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { classifyDeleteError, deleteLibraryImage, readPreparePayload } from './mediaLibraryDelete.js'

type JsonResponse = ServerResponse<IncomingMessage> & { json?: (value: unknown) => void }

function send(response: JsonResponse, status: number, value: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'private, no-store, max-age=0')
  if (response.json) response.json(value)
  else response.end(JSON.stringify(value))
}

async function readAssetId(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  if (chunks.reduce((total, chunk) => total + chunk.length, 0) > 8_192) throw new Error('Request is too large.')
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) as { assetId?: unknown } : {}
  return typeof body.assetId === 'string' ? body.assetId : ''
}

function bearer(authorization: string | undefined): string | null {
  return authorization?.match(/^Bearer\s+(\S+)/i)?.[1] ?? null
}

/** POST /api/media-library. Hosted inside the marketing banners function so the deployment stays within 12 functions. */
export async function handleMediaLibraryDelete(request: IncomingMessage, response: JsonResponse) {
  if (request.method !== 'POST') return send(response, 405, { ok: false, error: 'Method not allowed.' })
  const authorization = Array.isArray(request.headers.authorization) ? request.headers.authorization[0] : request.headers.authorization
  const token = bearer(authorization)
  if (!token) return send(response, 401, { ok: false, error: 'Authentication required.' })

  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const publishable = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !publishable || !serviceKey) {
    return send(response, 500, { ok: false, error: 'Media Library delete is not configured. Nothing was changed.' })
  }

  let assetId = ''
  try {
    assetId = await readAssetId(request)
  } catch {
    return send(response, 400, { ok: false, error: 'The delete request could not be read. Nothing was changed.' })
  }

  const user = createClient(url, publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const result = await deleteLibraryImage(assetId, {
    prepare: async (id) => {
      const { data: userData, error: userError } = await user.auth.getUser(token)
      if (userError || !userData.user) return { ok: false, status: 401, message: 'Authentication required.' }
      const { data, error } = await user.rpc('prepare_media_library_delete', { p_asset_id: id })
      if (error) return classifyDeleteError(error.message, error.code)
      return readPreparePayload(data)
    },
    removeStorage: async (objectPath) => {
      const removed = await admin.storage.from('dealer-logos').remove([objectPath])
      if (!removed.error) return { ok: true }
      if (/not found|does not exist/i.test(removed.error.message)) return { ok: true }
      return { ok: false }
    },
    finish: async (id) => {
      const { data, error } = await user.rpc('finish_media_library_delete', { p_asset_id: id })
      if (error) return classifyDeleteError(error.message, error.code)
      if (!data || typeof data !== 'object' || (data as { ok?: unknown }).ok !== true) {
        return { ok: false, status: 503, message: 'This image was removed from the website and from storage, but the library record could not be closed. Try deleting it again. Published pages are not left pointing at it.' }
      }
      return { ok: true }
    },
  })

  if (!result.ok) return send(response, result.status, { ok: false, error: result.message, retry: result.retry === true })
  return send(response, 200, { ok: true, message: result.message })
}
