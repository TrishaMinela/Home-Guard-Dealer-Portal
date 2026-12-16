import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { probeEmbedAvailability } from './embedAvailabilityProbe.js'
import { AVAILABILITY_COPY } from '../../src/features/visualizer-install/embedAvailability.ts'

type JsonResponse = ServerResponse<IncomingMessage> & { json?: (value: unknown) => void }

function send(response: JsonResponse, status: number, value: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'private, no-store, max-age=0')
  if (response.json) response.json(value)
  else response.end(JSON.stringify(value))
}

function bearer(authorization: string | undefined) {
  return authorization?.match(/^Bearer\s+([^\s]+)$/i)?.[1] ?? null
}

type DbError = { message?: string } | null

type Row = { id?: string; slug?: string; dealer_id?: string; role?: string }
type UserClient = {
  auth: { getUser: (token: string) => Promise<{ data: { user: { id: string } | null }; error: DbError }> }
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => Promise<{ data: Row[] | Row | null; error: DbError }> & {
        maybeSingle: () => Promise<{ data: Row | null; error: DbError }>
      }
    }
  }
}

/**
 * Home Guard staff may check any dealer. A Dealer Admin may check only their own slug.
 * The response is the public production headers and markers. No Door Builder secret is read.
 */
export async function handleEmbedAvailability(request: IncomingMessage, response: JsonResponse) {
  if (request.method !== 'GET') {
    return send(response, 405, { error: 'Method not allowed.', ...AVAILABILITY_COPY.not_verified, state: 'not_verified', framingOrigins: [] })
  }
  const slug = new URL(request.url ?? '/', 'https://portal.local').searchParams.get('dealerSlug')?.trim() ?? ''
  const authorization = Array.isArray(request.headers.authorization) ? request.headers.authorization[0] : request.headers.authorization
  const token = bearer(authorization)
  if (!token) return send(response, 401, { error: 'Authentication required.', state: 'not_verified', ...AVAILABILITY_COPY.not_verified, framingOrigins: [] })
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const supabaseKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!supabaseUrl || !supabaseKey) {
    return send(response, 200, { state: 'not_verified', ...AVAILABILITY_COPY.not_verified, framingOrigins: [] })
  }
  const client = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  }) as unknown as UserClient
  const user = await client.auth.getUser(token)
  if (user.error || !user.data.user) {
    return send(response, 401, { error: 'Authentication required.', state: 'not_verified', ...AVAILABILITY_COPY.not_verified, framingOrigins: [] })
  }
  const admin = await client.from('home_guard_admins').select('id').eq('user_id', user.data.user.id).maybeSingle()
  let allowed = Boolean(admin.data?.id)
  if (!allowed && !admin.error) {
    const memberships = await client.from('dealer_users').select('dealer_id, role').eq('user_id', user.data.user.id)
    const rows = Array.isArray(memberships.data) ? memberships.data : []
    const own = rows.find((row) => row.role === 'dealer_admin' && row.dealer_id)
    if (own?.dealer_id) {
      const dealer = await client.from('dealers').select('slug').eq('id', own.dealer_id).maybeSingle()
      allowed = dealer.data?.slug === slug
    }
  }
  if (admin.error) {
    return send(response, 200, { state: 'not_verified', ...AVAILABILITY_COPY.not_verified, framingOrigins: [] })
  }
  if (!allowed) {
    return send(response, 403, { error: 'You can check only your own dealership.', state: 'not_verified', ...AVAILABILITY_COPY.not_verified, framingOrigins: [] })
  }
  const report = await probeEmbedAvailability(slug)
  return send(response, 200, report)
}
