import { supabase } from '../lib/supabase'

export type GeneratedLogoPreview = {
  bytesBase64: string
  contentType: string
  format: 'png' | 'svg'
  width: number
  height: number
  usable: boolean
}

type GenerateResult = {
  generatedLightLogoUrl: string | null
  generatedLightUsable: boolean | null
  generatedLogoUrl: string | null
  generatedLogoUsable: boolean | null
  preview: GeneratedLogoPreview | null
  error: string | null
}

const empty: GenerateResult = {
  generatedLightLogoUrl: null,
  generatedLightUsable: null,
  generatedLogoUrl: null,
  generatedLogoUsable: null,
  preview: null,
  error: null,
}

async function postLogoService(body: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false as const, payload: null, error: 'Authentication required.' }
  const response = await fetch('/api/dealer-light-logo', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => null) as {
    generatedLogoUrl?: string
    generatedLogoUsable?: boolean
    generatedLightLogoUrl?: string
    generatedLightUsable?: boolean
    preview?: boolean
    bytesBase64?: string
    contentType?: string
    format?: 'png' | 'svg'
    width?: number
    height?: number
    error?: string
  } | null
  if (!response.ok) return { ok: false as const, payload, error: payload?.error ?? 'Logo generation failed.' }
  return { ok: true as const, payload, error: null }
}

export async function previewDefaultDealerLightLogo(
  dealerId: string,
  tone: 'white' | 'black' = 'white',
  target: 'primary' | 'secondary' = 'primary',
): Promise<GenerateResult> {
  try {
    const result = await postLogoService({ dealerId, tone, target, preview: true })
    if (!result.ok || !result.payload?.bytesBase64) return { ...empty, error: result.error ?? 'Logo generation failed.' }
    const usable = (result.payload.generatedLogoUsable ?? result.payload.generatedLightUsable) === true
    return {
      ...empty,
      generatedLogoUsable: usable,
      generatedLightUsable: tone === 'white' ? usable : null,
      preview: {
        bytesBase64: result.payload.bytesBase64,
        contentType: result.payload.contentType ?? 'image/png',
        format: result.payload.format === 'svg' ? 'svg' : 'png',
        width: result.payload.width ?? 0,
        height: result.payload.height ?? 0,
        usable,
      },
    }
  } catch {
    return { ...empty, error: 'We could not reach the logo service. Please try again.' }
  }
}

export async function generateDefaultDealerLightLogo(
  dealerId: string,
  tone: 'white' | 'black' = 'white',
  target: 'primary' | 'secondary' = 'primary',
): Promise<GenerateResult> {
  try {
    const result = await postLogoService({ dealerId, tone, target })
    const payload = result.payload
    const url = payload?.generatedLogoUrl ?? payload?.generatedLightLogoUrl ?? null
    if (!result.ok || !url) return { ...empty, error: result.error ?? 'Logo generation failed.' }
    const usable = (payload?.generatedLogoUsable ?? payload?.generatedLightUsable) === true
    return {
      generatedLogoUrl: url,
      generatedLogoUsable: usable,
      generatedLightLogoUrl: tone === 'white' ? url : null,
      generatedLightUsable: tone === 'white' ? usable : null,
      preview: null,
      error: null,
    }
  } catch {
    return { ...empty, error: 'We could not reach the logo service. Please try again.' }
  }
}
