/** File rules for the three logo uploads. SVG is refused: this Portal does not sanitize SVG. */

export const LOGO_FILE_ACCEPT = 'image/png,image/jpeg,image/webp'
export const LOGO_MAX_BYTES = 5 * 1024 * 1024
export const LOGO_MIN_EDGE = 64
/** Longest side below this is accepted with a warning. The file is never enlarged. */
export const LOGO_SHARP_EDGE = 400

const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])

export type LogoFileInput = { type: string; size: number; name?: string }

export function logoFileRule(file: LogoFileInput): { ok: true } | { ok: false; message: string } {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name ?? '')) {
    return { ok: false, message: 'SVG files are not accepted. This Portal does not sanitize SVG. Upload a transparent PNG, JPEG, or WebP instead.' }
  }
  if (!TYPES.has(file.type)) {
    return { ok: false, message: 'Upload a PNG, JPEG, or WebP logo.' }
  }
  if (file.size > LOGO_MAX_BYTES) {
    return { ok: false, message: 'This logo is larger than 5 MB. Export a smaller PNG, JPEG, or WebP and try again.' }
  }
  if (file.size <= 0) return { ok: false, message: 'This file is empty.' }
  return { ok: true }
}

export type LogoInspection = { ok: true; warning: string | null; width: number; height: number } | { ok: false; message: string }

/** Reads the file's real pixel size. A small file is rejected or warned about. It is never upscaled. */
export async function inspectLogoUpload(file: File): Promise<LogoInspection> {
  const rule = logoFileRule(file)
  if (!rule.ok) return rule
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return { ok: false, message: 'This file could not be read as an image. Upload a PNG, JPEG, or WebP.' }
  const { width, height } = bitmap
  bitmap.close()
  if (width < LOGO_MIN_EDGE || height < LOGO_MIN_EDGE) {
    return { ok: false, message: `This logo is ${width}×${height} px. Upload a file at least ${LOGO_MIN_EDGE} px on each side. A file this small cannot be enlarged without looking blurry.` }
  }
  const warning = Math.max(width, height) < LOGO_SHARP_EDGE
    ? `This logo is ${width}×${height} px. It may look soft anywhere it is shown larger than that. A PNG at least 800 px wide stays sharp. The file was not enlarged.`
    : null
  return { ok: true, warning, width, height }
}
