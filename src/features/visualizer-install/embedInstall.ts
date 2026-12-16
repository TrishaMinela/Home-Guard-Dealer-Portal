/**
 * Dealer visualizer installation snippets and embed-origin checks.
 *
 * The Door Builder (draft PR #71, branch codex/dealer-visualizer-embed) serves
 * the embed at /embed/:dealerSlug and the resizing script at /door-builder-v1.js.
 * Framing is allowed only when the parent origin is listed for that slug in the
 * server-only Door Builder setting HGI_EMBED_ORIGINS. This module never reads
 * or writes that setting, and it never builds a status called active.
 */

export const DOOR_BUILDER_PRODUCTION_ORIGIN = 'https://www.hgidoorbuilder.com'
export const EMBED_SCRIPT_PATH = '/door-builder-v1.js'
export const PSW_DEALER_SLUG = 'psw'
export const EMBED_IFRAME_TITLE = 'Find and customize your door'
export const MAX_EMBED_ORIGINS = 32

export const PSW_SOURCE_BRANDS = [
  { id: 'peoriasiding', label: 'Peoria Siding' },
  { id: 'cramersiding', label: 'Cramer Siding' },
  { id: 'jbdsiding', label: 'JBD Siding' },
  { id: 'americansidingandwindow', label: 'American Siding and Window' },
  { id: 'stjoesiding', label: 'St. Joe Siding' },
  { id: 'prairiehomealliance', label: 'Prairie Home Alliance' },
] as const

export type PswSourceBrand = (typeof PSW_SOURCE_BRANDS)[number]['id']

const PSW_SOURCE_IDS: ReadonlySet<string> = new Set(PSW_SOURCE_BRANDS.map((brand) => brand.id))

/** Matches the Door Builder embed slug check: one lowercase path segment, no slashes. */
const EMBED_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Same host shape the Door Builder middleware accepts, plus no default port.
 * `new URL(origin).origin === origin` is checked as well, which rejects paths,
 * credentials, fragments and `:443`.
 */
const EMBED_ORIGIN_PATTERN = /^https:\/\/[a-z0-9.-]+(?::[1-9][0-9]{0,4})?$/

export const EMBED_ORIGIN_STATUS = 'pending_release' as const
/** Portal record only. Never "Active": this app cannot read the Door Builder env. */
export const EMBED_ORIGIN_STATUS_LABEL = 'Recorded in Portal — not enforced'

export const EMBED_RELEASE_NOTICE =
  'The standalone link is the live public Door Builder address. The embed is not available on production. Door Builder draft pull request 71 is not released, and www.hgidoorbuilder.com does not serve /embed or /door-builder-v1.js yet. The code below is the block to use after that release. Pasting it before then does not show the visualizer.'

export const EMBED_ENFORCEMENT_NOTICE =
  'Saving a domain records it in the Portal only. It does not update Vercel and it does not change the Door Builder. To enforce it, a person must edit the Door Builder server setting HGI_EMBED_ORIGINS by hand, keep every other dealer’s origins, set only this dealer’s key, and redeploy the Door Builder. Framing stays off until that redeploy. This Portal cannot read that setting, so a domain is never shown as active.'

export const EMBED_STORAGE_NOTICE =
  'This origin was checked, and it was not saved. The Portal table for approved domains is proposed and has not been applied, so nothing was written. Door Builder enforcement is unchanged.'

export type InstallGuide = { id: string; title: string; text: string }

export const EMBED_INSTALL_GUIDES: readonly InstallGuide[] = [
  {
    id: 'wordpress',
    title: 'WordPress',
    text: 'Add a Custom HTML block, paste the embed code, and publish the page before testing. If the theme removes scripts, keep the iframe. It scrolls inside 820 pixels.',
  },
  {
    id: 'elementor',
    title: 'Elementor',
    text: 'Use an HTML widget that allows scripts. Do not lock the widget to a fixed height, and do not set scrolling to no.',
  },
  {
    id: 'wpbakery',
    title: 'WPBakery',
    text: 'Use a Raw HTML element and paste the embed code unchanged.',
  },
  {
    id: 'gohighlevel',
    title: 'GoHighLevel',
    text: 'Use a Custom HTML/JS element that allows scripts. Paste both the iframe and the script tag.',
  },
]

export const EMBED_INSTALL_SHARED_NOTE =
  'Keep the iframe and the script on the same Home Guard origin. Do not bundle, mirror, or rewrite the script address. Allow that origin in the website’s frame-src and script-src. A CMS sandbox needs scripts, same-origin access, forms, downloads and popups.'

export function doorBuilderBase(base?: string) {
  const value = (base?.trim() || DOOR_BUILDER_PRODUCTION_ORIGIN).replace(/\/+$/, '')
  return value
}

export function isEmbedDealerSlug(slug: string) {
  return slug.length > 0 && slug.length <= 63 && slug !== 'embed' && EMBED_SLUG_PATTERN.test(slug)
}

export function dealerUsesPswSource(slug: string) {
  return slug === PSW_DEALER_SLUG
}

export function isPswSourceBrand(value: string): value is PswSourceBrand {
  return PSW_SOURCE_IDS.has(value)
}

export function standaloneVisualizerUrl(slug: string, base?: string) {
  if (!isEmbedDealerSlug(slug)) return ''
  return `${doorBuilderBase(base)}/${slug}`
}

/** Embed URL. A source parameter is added only for Prairie Home Alliance and only for one approved brand. */
export function embedVisualizerUrl(slug: string, source: string | null | undefined, base?: string) {
  if (!isEmbedDealerSlug(slug)) return ''
  const root = `${doorBuilderBase(base)}/embed/${slug}`
  if (!dealerUsesPswSource(slug) || !source || !isPswSourceBrand(source)) return root
  return `${root}?source=${source}`
}

export function embedScriptUrl(base?: string) {
  return `${doorBuilderBase(base)}${EMBED_SCRIPT_PATH}`
}

export function embedSnippet(slug: string, source: string | null | undefined, base?: string) {
  const src = embedVisualizerUrl(slug, source, base)
  if (!src || src.includes('"') || src.includes('<') || src.includes('&')) return ''
  const script = embedScriptUrl(base)
  if (script.includes('"') || script.includes('<')) return ''
  return `<iframe
  data-hgi-door
  title="${EMBED_IFRAME_TITLE}"
  src="${src}"
  width="100%"
  height="820"
  style="display:block;border:0"
  allow="camera"
  referrerpolicy="no-referrer">
</iframe>
<script defer src="${script}"></script>`
}

export type OriginCheck = { ok: true; origin: string } | { ok: false; message: string }

export function validateEmbedOrigin(input: unknown): OriginCheck {
  if (typeof input !== 'string') return { ok: false, message: 'Enter an exact HTTPS origin.' }
  const origin = input.trim()
  if (!origin) return { ok: false, message: 'Enter an exact HTTPS origin.' }
  if (/\s/.test(origin)) return { ok: false, message: 'The origin cannot contain spaces.' }
  if (origin.includes('*')) return { ok: false, message: 'Wildcards are not allowed. Enter one exact origin, such as https://www.example.com.' }
  if (origin.includes('@')) return { ok: false, message: 'Credentials are not allowed in an origin.' }
  if (origin.includes('\\') || origin.includes('?') || origin.includes('#')) {
    return { ok: false, message: 'Enter the origin only, with no path, query, or fragment.' }
  }
  if (/^http:\/\//i.test(origin)) return { ok: false, message: 'HTTP origins are not allowed. Use https://.' }
  if (origin !== origin.toLowerCase()) return { ok: false, message: 'Use a lowercase origin.' }
  if (origin.endsWith(':443')) return { ok: false, message: 'Leave off the default port. Use https://example.com.' }
  if (!EMBED_ORIGIN_PATTERN.test(origin)) {
    return { ok: false, message: 'Enter an exact HTTPS origin, with no path, trailing slash, or wildcard.' }
  }
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return { ok: false, message: 'That origin is not valid.' }
  }
  if (url.origin !== origin || url.username || url.password || url.protocol !== 'https:') {
    return { ok: false, message: 'Enter the origin only. Paths, credentials, and the default port are not allowed.' }
  }
  const host = url.hostname
  if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..') || host.includes('*')) {
    return { ok: false, message: 'Enter a real host name, such as https://www.example.com.' }
  }
  return { ok: true, origin }
}

export function planAddEmbedOrigin(existing: readonly string[], candidate: unknown): OriginCheck {
  const parsed = validateEmbedOrigin(candidate)
  if (!parsed.ok) return parsed
  if (existing.includes(parsed.origin)) return { ok: false, message: 'That origin is already recorded for this dealer.' }
  if (existing.length >= MAX_EMBED_ORIGINS) {
    return { ok: false, message: 'Each dealer can have at most 32 origins, which is the Door Builder limit.' }
  }
  return parsed
}

/**
 * Instructions for a person editing HGI_EMBED_ORIGINS. This is prose, not a JSON
 * document, so it cannot be pasted over the whole variable and drop other dealers.
 * The Portal cannot read the live value, so it cannot build a complete mapping.
 */
export function embedOriginsMergeInstructions(slug: string, origins: readonly string[]) {
  const lines = origins.length ? origins.map((origin) => `- ${origin}`).join('\n') : '- (none recorded)'
  return [
    'This is not the HGI_EMBED_ORIGINS value. Do not paste it over that setting.',
    '',
    `Manual activation for dealer "${slug}":`,
    '1. Open the Door Builder project’s current HGI_EMBED_ORIGINS. This Portal cannot read it.',
    '2. Keep every dealer key that is already there.',
    `3. Replace only the "${slug}" array with these exact origins:`,
    lines,
    '4. Save the whole JSON object, then redeploy the Door Builder.',
    'Framing stays off until that redeploy finishes. This Portal never marks a domain active.',
  ].join('\n')
}

export function embedOriginStatusLabel(status: string) {
  if (status === EMBED_ORIGIN_STATUS) return EMBED_ORIGIN_STATUS_LABEL
  return EMBED_ORIGIN_STATUS_LABEL
}
