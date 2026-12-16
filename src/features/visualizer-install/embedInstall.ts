/**
 * Dealer visualizer installation snippets.
 * The embed is /embed/:dealerSlug plus /door-builder-v1.js on the live Door Builder.
 * A dealer pastes that code on their own website. This module does not record parent domains.
 */

export const DOOR_BUILDER_PRODUCTION_ORIGIN = 'https://www.hgidoorbuilder.com'
export const EMBED_SCRIPT_PATH = '/door-builder-v1.js'
export const PSW_DEALER_SLUG = 'psw'
export const EMBED_IFRAME_TITLE = 'Find and customize your door'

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
