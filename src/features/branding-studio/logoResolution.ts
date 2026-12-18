/** Warn when a logo file is too small to stay sharp at the size it will be shown. */

export const LOGO_SHARP_WIDTH = 400

export function logoResolutionWarning(naturalWidth: number | null | undefined, targetWidth?: number | null): string | null {
  if (naturalWidth == null || !Number.isFinite(naturalWidth) || naturalWidth <= 0) return null
  if (naturalWidth < LOGO_SHARP_WIDTH) {
    return `This logo is ${Math.round(naturalWidth)} px wide. It may look soft when shown larger than that.`
  }
  if (targetWidth != null && Number.isFinite(targetWidth) && naturalWidth < targetWidth) {
    return `This logo is ${Math.round(naturalWidth)} px wide, smaller than the ${Math.round(targetWidth)} px display size.`
  }
  return null
}
