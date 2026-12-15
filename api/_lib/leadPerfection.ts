import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeHgiAdmin } from './authorizeHgiAdmin.js'

export const EUROTECH = 'f465dcd5-018b-4f48-a814-aa6072893144'
export type LpBody = { action?: string; confirm?: unknown; srs_id?: unknown; utm_content?: unknown; utm_term?: unknown; revision?: unknown }

export async function lpSettings(admin: SupabaseClient, authorization: string | undefined, dealerId: string,
  body: LpBody, authorize = authorizeHgiAdmin) {
  const actor = await authorize(authorization)
  if (!actor.authorized) return { status: actor.status }
  if (dealerId !== EUROTECH) return { status: 403 }
  for (const table of ['billing_internal_admins', 'billing_access_managers']) {
    const membership = await admin.from(table).select('user_id').eq('user_id', actor.userId).maybeSingle()
    if (membership.error || !membership.data) return { status: 403 }
  }
  const dealer = await admin.from('dealers').select('id').eq('id', EUROTECH).eq('slug', 'euro-tech').eq('is_active', true).maybeSingle()
  if (dealer.error || !dealer.data) return { status: 403 }
  const audit = { updated_by: actor.userId, updated_at: new Date().toISOString() }
  const store = admin.from('lp_settings')
  if (body.action === 'save') {
    const { srs_id, utm_content, utm_term } = body
    if (typeof srs_id !== 'number' || !Number.isInteger(srs_id) || srs_id < 1 || srs_id > 2147483647 ||
      typeof utm_content !== 'string' || !utm_content.trim() || utm_content.length > 1000 ||
      typeof utm_term !== 'string' || !utm_term.trim() || utm_term.length > 1000) return { status: 400 }
    const result = await store.upsert({ dealer_id: EUROTECH, enabled: false, srs_id,
      utm_content: utm_content.trim(), utm_term: utm_term.trim(), ...audit })
    if (result.error) return { status: 503 }
  } else if (body.action === 'enable' || body.action === 'disable') {
    const enabled = body.action === 'enable'
    if (enabled && (body.confirm !== 'ENABLE EUROTECH LP' || typeof body.revision !== 'string')) return { status: 400 }
    let update = store.update({ enabled, ...audit }).eq('dealer_id', EUROTECH)
    if (enabled) update = update.eq('updated_at', body.revision)
    const result = await update.select('dealer_id').single()
    if (result.error || !result.data) return { status: 409 }
  } else if (body.action !== 'read') return { status: 400 }
  const settings = await store.select('enabled,srs_id,utm_content,utm_term,updated_at').eq('dealer_id', EUROTECH).maybeSingle()
  if (settings.error) return { status: 503 }
  return { status: 200, settings: settings.data }
}
