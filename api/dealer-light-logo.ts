import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { dealerLogoRequestAccess } from './_lib/dealerPortalAccess.js'
import { generateWhiteLogo, validatePrimaryLogoUrl, validateSecondaryLogoUrl } from './_lib/dealerLightLogo.js'

type JsonResponse = ServerResponse<IncomingMessage> & { json?: (value: unknown) => void }
type Body = { dealerId?: string; tone?: string; target?: string; preview?: boolean }
/** Main HGI Branding Studio (Super Admin) logo folder. Not a UUID, so it can never be a dealer id. */
export const MAIN_HGI_LOGO_FOLDER = 'main-hgi'
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function send(response: JsonResponse, status: number, value: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'private, no-store, max-age=0')
  if (response.json) response.json(value); else response.end(JSON.stringify(value))
}

function preferredSourceUrl(sourceUrl: string | null | undefined, displayUrl: string | null | undefined) {
  const source = sourceUrl?.trim()
  if (source) return source
  return displayUrl?.trim() || null
}

async function derivedLogo(sourceUrl: URL, tone: 'white' | 'black') {
  const sourceResponse = await fetch(sourceUrl, { signal: AbortSignal.timeout(15_000) })
  if (!sourceResponse.ok) throw new Error(`Primary logo download failed (${sourceResponse.status}).`)
  const generated = await generateWhiteLogo(Buffer.from(await sourceResponse.arrayBuffer()), tone)
  return generated
}

async function readBody(request: IncomingMessage): Promise<Body> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  if (chunks.reduce((total, chunk) => total + chunk.length, 0) > 4096) throw new Error('Request is too large.')
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) as Body : {}
}

function bearerToken(request: IncomingMessage): string | null {
  const value = Array.isArray(request.headers.authorization) ? request.headers.authorization[0] : request.headers.authorization
  return value?.match(/^Bearer\s+([^\s]+)$/i)?.[1] ?? null
}

function previewPayload(generated: Awaited<ReturnType<typeof generateWhiteLogo>>, tone: 'white' | 'black') {
  return {
    preview: true,
    generatedLogoUsable: generated.usable,
    generatedLightUsable: tone === 'white' ? generated.usable : undefined,
    contentType: generated.contentType,
    format: generated.format,
    width: generated.width,
    height: generated.height,
    bytesBase64: generated.bytes.toString('base64'),
  }
}

export default async function handler(request: IncomingMessage, response: JsonResponse) {
  if (request.method !== 'POST') return send(response, 405, { error: 'Method not allowed.' })
  const token = bearerToken(request)
  if (!token) return send(response, 401, { error: 'Authentication required.' })
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return send(response, 500, { error: 'Dealer logo processing is not configured.' })

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  try {
    const body = await readBody(request)
    const previewOnly = body.preview === true
    const isMainHgi = body.dealerId === MAIN_HGI_LOGO_FOLDER
    if (!body.dealerId || (!isMainHgi && !uuidPattern.test(body.dealerId))) return send(response, 400, { error: 'A valid dealer is required.' })
    const { data: userData, error: userError } = await admin.auth.getUser(token)
    if (userError || !userData.user) return send(response, 401, { error: 'Authentication required.' })

    // Main HGI logo (root Door Builder): Super Admins only (HGI admin + billing access manager). Reads and writes the
    // single home_guard_settings row and main-hgi/ files only; never a dealer.
    if (isMainHgi) {
      const [homeGuardAdmin, superAdmin, settings] = await Promise.all([
        admin.from('home_guard_admins').select('id').eq('user_id', userData.user.id).maybeSingle(),
        admin.from('billing_access_managers').select('user_id').eq('user_id', userData.user.id).maybeSingle(),
        admin.from('home_guard_settings').select('id,logo_url,logo_source_url').limit(2),
      ])
      const mainLookupError = homeGuardAdmin.error ?? superAdmin.error
      if (mainLookupError) throw mainLookupError
      if (!homeGuardAdmin.data || !superAdmin.data) return send(response, 403, { error: 'Only a Super Admin can change the Main HGI logo.' })
      if (settings.error) return send(response, 409, { error: 'Main HGI branding is not available yet.' })
      if (body.target === 'secondary') return send(response, 400, { error: 'The Main HGI site uses one logo.' })
      const row = settings.data?.length === 1 ? settings.data[0] as { id: string; logo_url?: string | null; logo_source_url?: string | null } : null
      if (!row) return send(response, 409, { error: 'Main HGI branding is not available yet.' })
      const source = preferredSourceUrl(row.logo_source_url, row.logo_url)
      if (!source) return send(response, 409, { error: 'Upload a primary logo first.' })
      const tone = body.tone === 'black' ? 'black' : 'white'
      const generated = await derivedLogo(validatePrimaryLogoUrl(source, MAIN_HGI_LOGO_FOLDER, supabaseUrl), tone)
      if (previewOnly) return send(response, 200, previewPayload(generated, tone))
      const extension = generated.format === 'svg' ? 'svg' : 'png'
      const objectPath = `${MAIN_HGI_LOGO_FOLDER}/${tone === 'black' ? `logo-generated-black.${extension}` : `logo-generated-light.${extension}`}`
      const { error: uploadError } = await admin.storage.from('dealer-logos').upload(objectPath, generated.bytes, { contentType: generated.contentType, upsert: true })
      if (uploadError) throw uploadError
      const { data: publicUrl } = admin.storage.from('dealer-logos').getPublicUrl(objectPath)
      const generatedLogoUrl = `${publicUrl.publicUrl}?v=${Date.now()}`
      const update = tone === 'black'
        ? { logo_generated_black_url: generatedLogoUrl, logo_generated_black_usable: generated.usable }
        : { logo_generated_light_url: generatedLogoUrl, logo_generated_light_usable: generated.usable }
      const { error: updateError } = await admin.from('home_guard_settings').update(update).eq('id', row.id)
      if (updateError) throw updateError
      return send(response, 200, {
        generatedLogoUrl,
        generatedLogoUsable: generated.usable,
        generatedLightLogoUrl: tone === 'white' ? generatedLogoUrl : undefined,
        generatedLightUsable: tone === 'white' ? generated.usable : undefined,
        width: generated.width,
        height: generated.height,
      })
    }

    const [homeGuard, membership, dealerResult] = await Promise.all([
      admin.from('home_guard_admins').select('id').eq('user_id', userData.user.id).maybeSingle(),
      admin.from('dealer_users').select('id').eq('user_id', userData.user.id).eq('dealer_id', body.dealerId).eq('role', 'dealer_admin').maybeSingle(),
      admin.from('dealers').select('id,logo_url,logo_source_url,is_active').eq('id', body.dealerId).maybeSingle(),
    ])
    const lookupError = homeGuard.error ?? membership.error ?? dealerResult.error
    if (lookupError) throw lookupError
    const logoAccess = dealerLogoRequestAccess({
      isHomeGuardAdmin: Boolean(homeGuard.data),
      isDealerAdminForDealer: Boolean(membership.data),
      dealerIsActive: dealerResult.data?.is_active !== false,
    })
    if (!logoAccess.allowed) return send(response, logoAccess.status, { error: logoAccess.message })
    if (!dealerResult.data) return send(response, 404, { error: 'Dealer not found.' })
    const target = body.target === 'secondary' ? 'secondary' : 'primary'
    let secondaryUrl: string | null = null
    let secondarySourceUrl: string | null = null
    if (target === 'secondary') {
      const secondary = await admin.from('dealers').select('logo_secondary_url,logo_secondary_source_url').eq('id', body.dealerId).maybeSingle()
      if (secondary.error) return send(response, 409, { error: 'Second logo storage is not available yet.' })
      secondaryUrl = secondary.data?.logo_secondary_url ?? null
      secondarySourceUrl = secondary.data?.logo_secondary_source_url ?? null
    }
    const sourceUrl = target === 'secondary'
      ? preferredSourceUrl(secondarySourceUrl, secondaryUrl)
      : preferredSourceUrl(dealerResult.data.logo_source_url, dealerResult.data.logo_url)
    if (!sourceUrl) return send(response, 409, { error: target === 'secondary' ? 'Upload a second logo first.' : 'Upload a primary logo first.' })

    const primaryUrl = target === 'secondary'
      ? validateSecondaryLogoUrl(sourceUrl, body.dealerId, supabaseUrl)
      : validatePrimaryLogoUrl(sourceUrl, body.dealerId, supabaseUrl)
    const tone = body.tone === 'black' ? 'black' : 'white'
    const generated = await derivedLogo(primaryUrl, tone)
    if (previewOnly) return send(response, 200, previewPayload(generated, tone))
    const extension = generated.format === 'svg' ? 'svg' : 'png'
    const objectPath = `${body.dealerId}/${target === 'secondary'
      ? (tone === 'black' ? `logo-secondary-generated-black.${extension}` : `logo-secondary-generated-light.${extension}`)
      : (tone === 'black' ? `logo-generated-black.${extension}` : `logo-generated-light.${extension}`)}`
    const { error: uploadError } = await admin.storage.from('dealer-logos').upload(objectPath, generated.bytes, { contentType: generated.contentType, upsert: true })
    if (uploadError) throw uploadError
    const { data: publicUrl } = admin.storage.from('dealer-logos').getPublicUrl(objectPath)
    const generatedLogoUrl = `${publicUrl.publicUrl}?v=${Date.now()}`
    const update = target === 'secondary'
      ? tone === 'black'
        ? { logo_secondary_generated_black_url: generatedLogoUrl, logo_secondary_generated_black_usable: generated.usable }
        : { logo_secondary_generated_light_url: generatedLogoUrl, logo_secondary_generated_light_usable: generated.usable }
      : tone === 'black'
        ? { logo_generated_black_url: generatedLogoUrl, logo_generated_black_usable: generated.usable }
        : { logo_generated_light_url: generatedLogoUrl, logo_generated_light_usable: generated.usable }
    const { error: updateError } = await admin.from('dealers').update(update).eq('id', body.dealerId)
    if (updateError) throw updateError
    return send(response, 200, {
      generatedLogoUrl,
      generatedLogoUsable: generated.usable,
      generatedLightLogoUrl: tone === 'white' ? generatedLogoUrl : undefined,
      generatedLightUsable: tone === 'white' ? generated.usable : undefined,
      width: generated.width,
      height: generated.height,
    })
  } catch (error) {
    console.error('Dealer light-logo generation failed.', { message: error instanceof Error ? error.message : 'unknown' })
    return send(response, 500, { error: 'We could not generate the default light logo. Please try again.' })
  }
}
