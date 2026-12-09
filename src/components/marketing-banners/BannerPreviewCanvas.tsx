import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { logoLayoutKey, type BannerLogoLayout } from '../../features/marketing-banners/logoLayout.ts'
import { placementKey, type BannerPlacement } from '../../features/marketing-banners/placement.ts'
import { renderMarketingBanner, type BannerCta } from '../../features/marketing-banners/renderBanner.ts'
import type { LogoShadow } from '../../features/marketing-banners/bannerStyle.ts'

type BannerPreviewCanvasProps = {
  templateUrl: string
  logoUrl: string | null
  placement: BannerPlacement
  logoLayout?: BannerLogoLayout | null
  label: string
  canvasRef?: (canvas: HTMLCanvasElement | null) => void
  /** Button colors and logo shadow, drawn by the same routine as the downloads. */
  cta?: BannerCta | null
  shadow?: LogoShadow | null
}

function ctaKey(cta: BannerCta | null | undefined) {
  return cta ? `${cta.region.x}:${cta.region.y}:${cta.colors.fill}:${cta.colors.ink}` : ''
}

function shadowKey(shadow: LogoShadow | null | undefined) {
  return shadow ? `${shadow.strength}:${shadow.offsetX}:${shadow.offsetY}:${shadow.blur}` : ''
}

export function BannerPreviewCanvas({ templateUrl, logoUrl, placement, logoLayout, label, canvasRef, cta, shadow }: BannerPreviewCanvasProps) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const signature = `${templateUrl}|${logoUrl ?? ''}|${placementKey(placement)}|${logoLayoutKey(logoLayout ?? null)}|${ctaKey(cta)}|${shadowKey(shadow)}`

  useEffect(() => {
    canvasRef?.(canvas)
  }, [canvas, canvasRef])

  // The latest inputs; signature says when they changed (the option objects are new on every render).
  const inputs = useRef({ templateUrl, logoUrl, placement, logoLayout, cta, shadow })
  useLayoutEffect(() => {
    inputs.current = { templateUrl, logoUrl, placement, logoLayout, cta, shadow }
  })

  useEffect(() => {
    if (!canvas) return
    let cancelled = false
    void renderMarketingBanner({ canvas, ...inputs.current, format: 'png' })
      .then(() => { if (!cancelled) setStatus('ready') })
      .catch((error: unknown) => {
        if (cancelled) return
        console.error('Failed to render marketing banner preview.', error)
        setStatus('error')
      })
    return () => { cancelled = true }
  }, [canvas, signature])

  return (
    <div className="mbl-canvas-frame">
      <canvas ref={setCanvas} role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true} />
      {status === 'loading' ? <p className="mbl-canvas-status" role="status">Rendering preview…</p> : null}
      {status === 'error' ? <p className="mbl-canvas-status" role="alert">This preview could not be rendered.</p> : null}
    </div>
  )
}
