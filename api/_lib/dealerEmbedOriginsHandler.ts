import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { authorizeBillingAccessManager } from './authorizeBillingAccessManager.js'
import { embedOriginAccess } from './dealerEmbedOrigins.js'
import {
  EmbedOriginDuplicate,
  EmbedOriginLimit,
  EmbedStorageMissing,
  executeDealerEmbedOriginRequest,
  type EmbedOriginRecord,
  type EmbedOriginStore,
} from './dealerEmbedOrigins.js'

type JsonResponse = ServerResponse<IncomingMessage> & { json?: (value: unknown) => void }
type RequestBody = { action?: string; dealerId?: string; origin?: unknown; originId?: unknown }

const MAX_BODY_BYTES = 8 * 1024

function send(response: JsonResponse, status: number, value: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'private, no-store, max-age=0')
  if (response.json) response.json(value)
  else response.end(JSON.stringify(value))
}

async function readBody(request: IncomingMessage): Promise<RequestBody> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > MAX_BODY_BYTES) throw new Error('REQUEST_TOO_LARGE')
    chunks.push(buffer)
  }
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as RequestBody
  } catch {
    throw new Error('INVALID_JSON')
  }
}

type DbError = { code?: string; message?: string } | null

function storageMissing(error: DbError) {
  if (!error) return false
  const message = `${error.code ?? ''} ${error.message ?? ''}`
  return error.code === '42P01' || error.code === 'PGRST205' || /dealer_embed_origins/i.test(message) && /does not exist|schema cache|could not find/i.test(message)
}

type OriginRow = { id: string; dealer_id: string; origin: string; status: string; created_at: string }

function mapRow(row: OriginRow): EmbedOriginRecord {
  return {
    id: row.id,
    dealerId: row.dealer_id,
    origin: row.origin,
    status: 'pending_release',
    createdAt: row.created_at,
  }
}

type UserClient = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        maybeSingle: () => Promise<{ data: { id?: string } | null; error: DbError }>
        order: (column: string, options: { ascending: boolean }) => Promise<{ data: OriginRow[] | null; error: DbError }>
      }
    }
    insert: (value: { dealer_id: string; origin: string }) => {
      select: (columns: string) => { single: () => Promise<{ data: OriginRow | null; error: DbError }> }
    }
    delete: () => {
      eq: (column: string, value: string) => {
        eq: (column: string, value: string) => Promise<{ error: DbError }>
      }
    }
  }
}

function createUserStore(client: UserClient): EmbedOriginStore {
  return {
    storageReady: true,
    async dealerExists(dealerId) {
      const { data, error } = await client.from('dealers').select('id').eq('id', dealerId).maybeSingle()
      if (error) throw new Error('DEALER_LOOKUP_FAILED')
      return Boolean(data?.id)
    },
    async list(dealerId) {
      const { data, error } = await client.from('dealer_embed_origins').select('id, dealer_id, origin, status, created_at').eq('dealer_id', dealerId).order('created_at', { ascending: true })
      if (storageMissing(error)) throw new EmbedStorageMissing()
      if (error) throw new Error('EMBED_ORIGIN_LIST_FAILED')
      return (data ?? []).map(mapRow)
    },
    async insert(dealerId, origin) {
      const { data, error } = await client.from('dealer_embed_origins').insert({ dealer_id: dealerId, origin }).select('id, dealer_id, origin, status, created_at').single()
      if (storageMissing(error)) throw new EmbedStorageMissing()
      if (error?.code === '23505') throw new EmbedOriginDuplicate()
      if (error?.message?.includes('EMBED_ORIGIN_LIMIT') || error?.code === '23514' && /32|EMBED_ORIGIN_LIMIT/.test(error.message ?? '')) throw new EmbedOriginLimit()
      if (error || !data) throw new Error('EMBED_ORIGIN_SAVE_FAILED')
      return mapRow(data)
    },
    async remove(dealerId, originId) {
      const { error } = await client.from('dealer_embed_origins').delete().eq('dealer_id', dealerId).eq('id', originId)
      if (storageMissing(error)) throw new EmbedStorageMissing()
      if (error) throw new Error('EMBED_ORIGIN_REMOVE_FAILED')
      return true
    },
  }
}

export async function handleDealerEmbedOrigins(request: IncomingMessage, response: JsonResponse) {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return send(response, 405, { error: 'Method not allowed.', storageReady: false, portalSyncsToDoorBuilder: false })
  }
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const supabasePublishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!supabaseUrl || !supabasePublishableKey) {
    return send(response, 500, { error: 'Embed domain management is not configured.', storageReady: false, portalSyncsToDoorBuilder: false })
  }
  let body: RequestBody = {}
  if (request.method === 'POST') {
    try {
      body = await readBody(request)
    } catch (error) {
      const tooLarge = error instanceof Error && error.message === 'REQUEST_TOO_LARGE'
      return send(response, tooLarge ? 413 : 400, { error: tooLarge ? 'The request is too large.' : 'The request could not be read.', storageReady: false, portalSyncsToDoorBuilder: false })
    }
  }
  const parsed = new URL(request.url ?? '/', 'https://portal.local')
  const dealerId = body.dealerId ?? parsed.searchParams.get('dealerId') ?? ''
  const authorization = Array.isArray(request.headers.authorization) ? request.headers.authorization[0] : request.headers.authorization
  const client = createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: authorization ? { Authorization: authorization } : {} },
  }) as unknown as UserClient
  const result = await executeDealerEmbedOriginRequest({
    method: request.method,
    dealerId,
    action: body.action,
    origin: body.origin,
    originId: body.originId,
    authorize: async () => {
      // Same two facts as the table policy and the dealer screen: a Home Guard
      // admin who is also a billing access manager (the Portal's Super Admin).
      const access = await authorizeBillingAccessManager(authorization)
      if (!access.authorized) return access
      const admin = await client.from('home_guard_admins').select('id').eq('user_id', access.userId).maybeSingle()
      if (admin.error) return { authorized: false as const, status: 500 as const, message: 'Unable to verify Super Admin access.' }
      const decision = embedOriginAccess({ isHomeGuardAdmin: Boolean(admin.data?.id), isBillingAccessManager: true })
      if (!decision.allowed) return { authorized: false as const, status: decision.status, message: decision.message }
      return { authorized: true as const, userId: access.userId }
    },
    store: createUserStore(client),
  })
  return send(response, result.status, result.body)
}
