import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeHgiAdmin } from './authorizeHgiAdmin.js'

export const EUROTECH = 'f465dcd5-018b-4f48-a814-aa6072893144'
/** Confirmed by Pedro at Eurotech. Euro-Tech only; other dealers never use this id. */
export const EUROTECH_SRS_ID = 710

export type LpBody = {
  action?: string
  confirm?: unknown
  srs_id?: unknown
  utm_content?: unknown
  utm_term?: unknown
  revision?: unknown
  page?: unknown
  filter?: unknown
}

const UTM_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const
type UtmField = typeof UTM_FIELDS[number]

export type LeadTracking = Partial<Record<UtmField, string | null | undefined>>

/**
 * Door Builder draft #68 forwards only these two visit fields, and only when the
 * URL actually had them. The Portal lead row can also hold utm_source, utm_medium,
 * and utm_campaign. utm_term is not a column on leads. Empty values are omitted.
 */
export const DOOR_BUILDER_UTM_FIELDS = ['utm_content', 'utm_term'] as const

export type LpAttribution = {
  srs_id: number
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  utm_content?: string
  utm_term?: string
}

/** Blank and missing become null. A non-string or an over-long value is invalid (undefined). */
function presentText(value: unknown, limit = 1000): string | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length > limit) return undefined
  return trimmed
}

/**
 * Euro-Tech fields for an LP Post body. Returns null for every other dealer.
 * A tracking key is included only when that visit has a real value. Empty
 * values are left out. They are never sent as null, "", or a stand-in.
 * Settings campaign columns are not read here. Marketing opt-in is not sent.
 */
export function eurotechLpAttribution(dealerId: string, tracking: LeadTracking = {}): LpAttribution | null {
  if (dealerId !== EUROTECH) return null
  const payload: LpAttribution = { srs_id: EUROTECH_SRS_ID }
  for (const key of UTM_FIELDS) {
    const value = presentText(tracking[key])
    if (value === undefined) throw Error('Invalid tracking')
    if (value) payload[key] = value
  }
  return payload
}

export async function lpSettings(admin: SupabaseClient, authorization: string | undefined, dealerId: string,
  body: LpBody, authorize = authorizeHgiAdmin) {
  const actor = await authorize(authorization)
  if (!actor.authorized) return { status: actor.status }
  if (dealerId !== EUROTECH) return { status: 403 }
  // Mirror useAccountAccess: authorizeHgiAdmin plus the membership tested by
  // is_billing_access_manager(). A service-role client has no caller auth.uid().
  const manager = await admin.from('billing_access_managers').select('user_id').eq('user_id', actor.userId).maybeSingle()
  if (manager.error || !manager.data) return { status: 403 }
  const dealer = await admin.from('dealers').select('id').eq('id', EUROTECH).eq('slug', 'euro-tech').eq('is_active', true).maybeSingle()
  if (dealer.error || !dealer.data) return { status: 403 }
  if (body.action === 'history') {
    const { page, filter } = body
    if (typeof page !== 'number' || !Number.isInteger(page) || page < 0 || page > 1000000 ||
      typeof filter !== 'string' || !['all', 'missing', 'pending', 'review', 'failed', 'invalid', 'succeeded'].includes(filter)) return { status: 400 }
    let query = admin.from('lp_reconciliation').select('submission_id,status,saved_at,claimed_at,updated_at,lead_id')
    if (filter !== 'all') query = query.eq('status', filter)
    const result = await query.order('saved_at', { ascending: false }).order('submission_id')
      .range(page * 25, page * 25 + 25)
    if (result.error || !result.data) return { status: 503 }
    return { status: 200, rows: result.data.slice(0, 25), more: result.data.length > 25 }
  }
  const audit = { updated_by: actor.userId, updated_at: new Date().toISOString() }
  const store = admin.from('lp_settings')
  if (body.action === 'save') {
    if (body.srs_id !== undefined && body.srs_id !== EUROTECH_SRS_ID) return { status: 400 }
    const utm_content = presentText(body.utm_content)
    const utm_term = presentText(body.utm_term)
    if (utm_content === undefined || utm_term === undefined) return { status: 400 }
    const result = await store.upsert({ dealer_id: EUROTECH, enabled: false, srs_id: EUROTECH_SRS_ID,
      utm_content, utm_term, ...audit })
    if (result.error) return { status: 503 }
  } else if (body.action === 'enable') {
    // Delivery stays off. This screen and this API cannot turn it on.
    return { status: 400 }
  } else if (body.action === 'disable') {
    const update = store.update({ enabled: false, ...audit }).eq('dealer_id', EUROTECH)
    const result = await update.select('dealer_id').single()
    if (result.error || !result.data) return { status: 409 }
  } else if (body.action !== 'read') return { status: 400 }
  const settings = await store.select('enabled,srs_id,utm_content,utm_term,updated_at').eq('dealer_id', EUROTECH).maybeSingle()
  if (settings.error) return { status: 503 }
  return { status: 200, settings: settings.data }
}
