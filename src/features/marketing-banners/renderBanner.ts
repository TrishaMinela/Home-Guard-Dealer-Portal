import { logoLayoutRect, type BannerLogoLayout } from './logoLayout.ts'
import { bannerCompositePlan, imageNeedsCors, type BannerCompositePlan, type BannerPlacement } from './placement.ts'

export type RenderedBanner = BannerCompositePlan & {
  canvas: HTMLCanvasElement
}

export function loadDrawableImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    if (imageNeedsCors(url, window.location.origin)) image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The banner image could not be loaded.'))
    image.src = url
  })
}

const imageCache = new Map<string, Promise<HTMLImageElement>>()

/** Same as loadDrawableImage, but decodes each URL once so dragging a logo never reloads files. */
export function loadCachedImage(url: string): Promise<HTMLImageElement> {
  let cached = imageCache.get(url)
  if (!cached) {
    cached = loadDrawableImage(url)
    imageCache.set(url, cached)
    cached.catch(() => { imageCache.delete(url) })
  }
  return cached
}

/**
 * Draws the banner at the template's native pixel size. The preview, the grid thumbnails and the PNG and JPG
 * downloads all go through this one function, so a download matches the preview exactly. A dealer layout, when
 * present, replaces the template's suggested logo position; the logo's proportions are never changed.
 */
export function drawMarketingBanner(input: {
  canvas: HTMLCanvasElement
  template: HTMLImageElement
  logo: HTMLImageElement | null
  placement: BannerPlacement
  logoLayout?: BannerLogoLayout | null
  format: 'png' | 'jpeg'
}): BannerCompositePlan {
  const { template, logo } = input
  const plan = bannerCompositePlan({
    placement: input.placement,
    imageWidth: template.naturalWidth,
    imageHeight: template.naturalHeight,
    logoWidth: logo?.naturalWidth ?? 0,
    logoHeight: logo?.naturalHeight ?? 0,
    scale: 1,
  })
  if (logo && input.logoLayout && logo.naturalWidth > 0 && logo.naturalHeight > 0) {
    plan.logo = logoLayoutRect(input.logoLayout, {
      templateWidth: template.naturalWidth,
      templateHeight: template.naturalHeight,
      aspect: logo.naturalWidth / logo.naturalHeight,
    })
  }
  const canvas = input.canvas
  canvas.width = template.naturalWidth
  canvas.height = template.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas rendering is unavailable.')
  context.clearRect(0, 0, canvas.width, canvas.height)
  if (input.format === 'jpeg') {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(template, 0, 0, canvas.width, canvas.height)
  if (logo && plan.logo.width > 0 && plan.logo.height > 0) {
    context.drawImage(logo, plan.logo.x, plan.logo.y, plan.logo.width, plan.logo.height)
  }
  return plan
}

export async function renderMarketingBanner(input: {
  canvas: HTMLCanvasElement
  templateUrl: string
  logoUrl: string | null
  placement: BannerPlacement
  logoLayout?: BannerLogoLayout | null
  format: 'png' | 'jpeg'
}): Promise<BannerCompositePlan> {
  const template = await loadCachedImage(input.templateUrl)
  const logo = input.logoUrl ? await loadCachedImage(input.logoUrl) : null
  return drawMarketingBanner({ canvas: input.canvas, template, logo, placement: input.placement, logoLayout: input.logoLayout, format: input.format })
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('The banner file could not be created.'))
    }, type, quality)
  })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

export async function exportMarketingBanner(input: {
  templateUrl: string
  logoUrl: string
  placement: BannerPlacement
  logoLayout?: BannerLogoLayout | null
  filename: string
  format: 'png' | 'jpeg'
}): Promise<BannerCompositePlan> {
  const canvas = document.createElement('canvas')
  const plan = await renderMarketingBanner({ ...input, canvas })
  const blob = await canvasBlob(
    canvas,
    input.format === 'jpeg' ? 'image/jpeg' : 'image/png',
    input.format === 'jpeg' ? 0.92 : undefined,
  )
  downloadBlob(blob, input.filename)
  return plan
}
