// Turns the Door Builder image paths saved inside a lead's door_configuration into
// URLs on the Door Builder site. Only the Door Builder's own /assets/ files, or full
// URLs already on the Door Builder origin, are shown; anything else is ignored.

export type LeadAssetImage = { label: string; name: string; url: string }

type UnknownRecord = Record<string, unknown>

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as UnknownRecord : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function doorBuilderAssetUrl(path: unknown, baseUrl: string): string | null {
  const value = text(path)
  if (!value) return null
  let base: URL
  try {
    base = new URL(baseUrl)
  } catch {
    return null
  }
  if (value.startsWith('/assets/') && !value.includes('..') && !value.includes('\\')) {
    return new URL(value, base).href
  }
  try {
    const absolute = new URL(value)
    return absolute.protocol === 'https:' && absolute.origin === base.origin && absolute.pathname.startsWith('/assets/')
      ? absolute.href
      : null
  } catch {
    return null
  }
}

export function safeHttpUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

export function leadConfigurationImages(doorConfiguration: unknown, baseUrl: string): LeadAssetImage[] {
  const configuration = asRecord(asRecord(doorConfiguration)?.configuration)
  if (!configuration) return []
  const candidates: Array<[string, unknown, unknown]> = [
    ['Door style', asRecord(configuration.style)?.image, asRecord(configuration.style)?.name],
    ['Finish', asRecord(configuration.finish)?.image, asRecord(configuration.finish)?.name],
    [
      'Glass',
      asRecord(configuration.mainDoorGlass)?.thumbnailPath ?? asRecord(configuration.glass)?.thumbnailPath,
      asRecord(configuration.mainDoorGlass)?.name ?? asRecord(configuration.glass)?.name,
    ],
    ['Door swing', asRecord(configuration.doorSwing)?.image, asRecord(configuration.doorSwing)?.name],
  ]
  const images: LeadAssetImage[] = []
  for (const [label, path, name] of candidates) {
    const url = doorBuilderAssetUrl(path, baseUrl)
    if (url) images.push({ label, name: text(name), url })
  }
  return images
}
