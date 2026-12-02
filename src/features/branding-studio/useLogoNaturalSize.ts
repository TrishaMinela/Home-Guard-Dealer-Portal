import { useEffect, useState } from 'react'
import type { LogoNaturalSize } from '../../utils/logoWidth.ts'

/** Reads a logo file's own pixel size once, so the preview can show the size a logo will have. Null until known. */
export function useLogoNaturalSize(url: string | null | undefined): LogoNaturalSize | null {
  const [state, setState] = useState<{ url: string; size: LogoNaturalSize } | null>(null)
  useEffect(() => {
    if (!url) return
    let active = true
    const image = new Image()
    image.onload = () => {
      if (active && image.naturalWidth > 0 && image.naturalHeight > 0) setState({ url, size: { width: image.naturalWidth, height: image.naturalHeight } })
    }
    image.src = url
    return () => { active = false }
  }, [url])
  return url && state?.url === url ? state.size : null
}
