import { logoShadowPixels, type LogoShadow } from './bannerStyle.ts'
import { analyzeCtaPixels, ctaPixelBounds, recolorCtaPixels, type CtaAnalysis, type CtaColors, type CtaRegion } from './ctaRecolor.ts'
import { logoLayoutRect, type BannerLogoLayout } from './logoLayout.ts'
import { bannerCompositePlan, imageNeedsCors, type BannerCompositePlan, type BannerPlacement } from './placement.ts'

export type RenderedBanner = BannerCompositePlan & {
  canvas: HTMLCanvasElement
}

/** Button recolor for one render: where the artwork's button is and the colors to use. */
export type BannerCta = { region: CtaRegion; colors: CtaColors }

export type BannerRenderOptions = {
  cta?: BannerCta | null
  shadow?: LogoShadow | null
}

export type BannerDrawResult = BannerCompositePlan & { ctaApplied: boolean }

const ctaChecks = new WeakMap<HTMLImageElement, Map<string, CtaAnalysis>>()

function regionKey(region: CtaRegion) {
  return `${region.x}:${region.y}:${region.width}:${region.height}:${region.radius}:${region.fill}:${region.ink}`
}

/**
 * Whether this template image's button can be recolored: its pixels must be the artwork's flat button (see
 * ctaRecolor.ts). Checked once per image. A template whose pixels cannot be read (no CORS) is reported as unreadable.
 */
export function templateCtaSupport(template: HTMLImageElement, region: CtaRegion | null | undefined): CtaAnalysis {
  if (!region) return { ok: false, reason: 'no-button' }
  let byRegion = ctaChecks.get(template)
  if (!byRegion) {
    byRegion = new Map()
    ctaChecks.set(template, byRegion)
  }
  const key = regionKey(region)
  const cached = byRegion.get(key)
  if (cached) return cached
  let result: CtaAnalysis
  try {
    const bounds = ctaPixelBounds(region, template.naturalWidth, template.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = template.naturalWidth
    canvas.height = template.naturalHeight
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context || bounds.width === 0 || bounds.height === 0) throw new Error('unreadable')
    context.drawImage(template, 0, 0)
    result = analyzeCtaPixels(context.getImageData(bounds.left, bounds.top, bounds.width, bounds.height).data, bounds, region)
  } catch {
    result = { ok: false, reason: 'unreadable' }
  }
  byRegion.set(key, result)
  return result
}

function applyCta(context: CanvasRenderingContext2D, template: HTMLImageElement, cta: BannerCta | null | undefined) {
  if (!cta || !templateCtaSupport(template, cta.region).ok) return false
  const { width, height } = context.canvas
  const bounds = ctaPixelBounds(cta.region, width, height)
  if (bounds.width === 0 || bounds.height === 0) return false
  const image = context.getImageData(bounds.left, bounds.top, bounds.width, bounds.height)
  recolorCtaPixels(image.data, bounds, cta.region, cta.colors)
  context.putImageData(image, bounds.left, bounds.top)
  return true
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
} & BannerRenderOptions): BannerDrawResult {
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
  // The button is recolored in the artwork's own pixels, before the logo, so a logo over the button is never recolored.
  const ctaApplied = applyCta(context, template, input.cta)
  if (logo && plan.logo.width > 0 && plan.logo.height > 0) {
    // The shadow follows the logo's own transparency, so only the logo casts it.
    const shadow = logoShadowPixels(input.shadow, plan.logo.width, plan.logo.height)
    if (shadow) {
      context.save()
      context.shadowColor = shadow.color
      context.shadowOffsetX = shadow.offsetX
      context.shadowOffsetY = shadow.offsetY
      context.shadowBlur = shadow.blur
    }
    context.drawImage(logo, plan.logo.x, plan.logo.y, plan.logo.width, plan.logo.height)
    if (shadow) context.restore()
  }
  return { ...plan, ctaApplied }
}

export async function renderMarketingBanner(input: {
  canvas: HTMLCanvasElement
  templateUrl: string
  logoUrl: string | null
  placement: BannerPlacement
  logoLayout?: BannerLogoLayout | null
  format: 'png' | 'jpeg'
} & BannerRenderOptions): Promise<BannerDrawResult> {
  const template = await loadCachedImage(input.templateUrl)
  const logo = input.logoUrl ? await loadCachedImage(input.logoUrl) : null
  return drawMarketingBanner({ canvas: input.canvas, template, logo, placement: input.placement, logoLayout: input.logoLayout, format: input.format, cta: input.cta, shadow: input.shadow })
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
} & BannerRenderOptions): Promise<BannerDrawResult> {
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
