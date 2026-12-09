import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CtaAnalysis, CtaRegion } from '../../features/marketing-banners/ctaRecolor.ts'
import { loadCachedImage, templateCtaSupport } from '../../features/marketing-banners/renderBanner.ts'

export type CtaSupportState = { status: 'checking' } | { status: 'done'; result: CtaAnalysis }

/** Whether a template's button colors can be changed, checked on the actual image the banner uses. */
export function useCtaSupport(imageUrl: string | null | undefined, region: CtaRegion | null | undefined): CtaSupportState {
  const key = imageUrl && region ? `${imageUrl}|${region.x}:${region.y}:${region.width}:${region.height}` : ''
  const [state, setState] = useState<{ key: string; result: CtaAnalysis } | null>(null)
  const regionRef = useRef(region)
  useLayoutEffect(() => {
    regionRef.current = region
  })

  useEffect(() => {
    if (!imageUrl || !regionRef.current) return
    let current = true
    void loadCachedImage(imageUrl).then((image) => {
      if (current) setState({ key, result: templateCtaSupport(image, regionRef.current) })
    }).catch(() => {
      if (current) setState({ key, result: { ok: false, reason: 'unreadable' } })
    })
    return () => { current = false }
    // key identifies the image and the button region.
  }, [key, imageUrl])

  if (!imageUrl || !region) return { status: 'done', result: { ok: false, reason: 'no-button' } }
  if (!state || state.key !== key) return { status: 'checking' }
  return { status: 'done', result: state.result }
}

export function ctaUnsupportedMessage(result: CtaAnalysis) {
  if (result.ok) return ''
  return 'The button is part of this design’s picture and could not be separated cleanly, so its colors stay as designed. A version of this template without the baked-in button (a clean source file) is needed to change them.'
}
