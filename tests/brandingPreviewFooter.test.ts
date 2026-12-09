import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { brandingPreviewContrastVars } from '../src/utils/brandingPreviewContrast.ts'
import { CONTRAST_BLACK, CONTRAST_WHITE, contrastRatio, readableTextOn } from '../src/utils/contrast.ts'
import { appearanceCssVars, resolveAppearanceValue, resolvedBrandColors, type DoorBuilderAppearance } from '../src/utils/doorBuilderAppearance.ts'
import { mainHgiColors } from '../src/features/main-hgi-branding/mainHgiBranding.ts'

// Branding Studio preview footer: its text, links and icons use the same colors as the live Door Builder footer.
// Synthetic colors only.

/** The footer exactly as the preview paints it, from the saved colors (DoorBuilderAppearancePreview). */
function previewFooter(primaryColor: string | null, secondaryColor: string | null, appearance: DoorBuilderAppearance | null) {
  const brand = resolvedBrandColors({ primaryColor, secondaryColor })
  const appearanceVars = appearanceCssVars(appearance, brand)
  const background = resolveAppearanceValue(appearance?.footerBackground, brand) ?? brand.secondary
  const vars = brandingPreviewContrastVars({ button: brand.primary, headerBackground: brand.secondary, footerBackground: background, headerButtonDefaultBackground: '#ffffff', accent: { chosen: brand.primary, visible: brand.primary }, appearanceVars })
  // doorBuilderPreview.css: color: var(--db-footer-text, var(--pv-footer-text, ...)); links and icons inherit it.
  return { background, text: appearanceVars['--db-footer-text'] ?? vars['--pv-footer-text'] }
}

/** The live Door Builder footer (SiteFooter.css + dealerAppearance.css + dealerBrandStyle): the dealer secondary's ink, unless a footer text color is saved. */
function liveFooter(primaryColor: string | null, secondaryColor: string | null, appearance: DoorBuilderAppearance | null) {
  const brand = resolvedBrandColors({ primaryColor, secondaryColor })
  const appearanceVars = appearanceCssVars(appearance, brand)
  return { background: appearanceVars['--db-footer-background'] ?? brand.secondary, text: appearanceVars['--db-footer-text'] ?? readableTextOn(brand.secondary) }
}

// Shapes of what dealers save today: no footer color, a saved dark footer color with or without a secondary color.
const DEALER_SHAPES: Array<[string, string | null, string | null, DoorBuilderAppearance | null]> = [
  ['light secondary, nothing else saved', '#2a4f70', '#9cc25e', null],
  ['yellow secondary', '#0a4f99', '#e2cb3a', null],
  ['dark secondary', '#c80a0a', '#0b2a50', null],
  ['no secondary, saved green footer', '#f2dcb0', null, { accentColor: '#f2dcb0', footerBackground: '#3a823e', headerBackground: '#3a823e' }],
  ['no secondary, saved navy footer', '#d4232a', null, { footerBackground: '#1c1566', headerBackground: '#1c1566' }],
  ['saved charcoal footer', '#e33a98', null, { footerBackground: '#23242c', headerBackground: '#23242c' }],
  ['gray secondary, saved red header only', '#f03f4b', '#41464d', { headerText: '#ffffff', headerBackground: '#d02222' }],
  ['saved white footer text', '#0b2a50', '#0b2a50', { footerText: '#ffffff' }],
]

test('dealer previews: the footer background and text are the ones the live Door Builder footer uses', () => {
  for (const [label, primary, secondary, appearance] of DEALER_SHAPES) {
    assert.deepEqual(previewFooter(primary, secondary, appearance), liveFooter(primary, secondary, appearance), label)
  }
})

test('the footer text is black or white, whichever reads better on the footer color, and reaches 4.5:1', () => {
  for (const background of ['#05040b', '#ffffff', '#f5f0dc', '#fff9c4', '#3a823e', '#0a1f44', '#d32f2f', '#8ebb53', '#e2cb3a', '#777777']) {
    const { text } = previewFooter('#0d666c', null, { footerBackground: background })
    assert.equal(text, contrastRatio(CONTRAST_BLACK, background) >= contrastRatio(CONTRAST_WHITE, background) ? CONTRAST_BLACK : CONTRAST_WHITE, background)
    assert.ok(contrastRatio(text, background) >= 4.5, `${background}: ${contrastRatio(text, background).toFixed(2)}:1`)
  }
})

test('Main HGI preview: white header and black footer (the built-in colors) give white footer text, not dark on black', () => {
  const main = mainHgiColors(null, null, null)
  const { background, text } = previewFooter(main.primary_color, main.secondary_color, main.door_builder_appearance)
  assert.equal(background, '#05040b')
  assert.equal(text, CONTRAST_WHITE)
  // A light footer color saved for the main site gets black text.
  const light = mainHgiColors({ footerBackground: '#f5f0dc' }, null, null)
  assert.equal(previewFooter(light.primary_color, light.secondary_color, light.door_builder_appearance).text, CONTRAST_BLACK)
})

test('the Super Admin dealer list reads each dealer\'s saved Branding Studio colors, and only reads', () => {
  const source = readFileSync('src/hooks/useAdminData.ts', 'utf8')
  assert.match(source, /from\('dealers'\)\.select\('id, door_builder_appearance'\)/)
  assert.match(source, /appearanceFromStorage\(row\.door_builder_appearance\)/)
  assert.match(source, /door_builder_appearance: appearanceById\.get\(dealer\.id\) \?\? null/)
  assert.doesNotMatch(source, /\.(insert|update|upsert|delete|rpc)\(/)
})

// The live root footer at www.hgidoorbuilder.com (SiteFooter + styles.css): yellow #f8d30e contact icons, Feedback
// button and heart, black Feedback text, light gray #d4dcde "Built with" line.
function footerAccents(mainHgi: boolean | undefined, footerBackground: string) {
  return brandingPreviewContrastVars({ button: '#05040b', headerBackground: '#ffffff', footerBackground, headerButtonDefaultBackground: '#05040b', accent: { chosen: '#05040b', visible: '#05040b' }, appearanceVars: {}, mainHgi })
}

test('Main HGI preview: the footer icons, Feedback button and heart are the live root yellow on the built-in black footer', () => {
  const main = mainHgiColors(null, null, null)
  const vars = footerAccents(true, main.door_builder_appearance.footerBackground as string)
  assert.equal(vars['--pv-footer-icon'], '#f8d30e')
  assert.equal(vars['--pv-feedback-background'], '#f8d30e')
  assert.equal(vars['--pv-feedback-text'], CONTRAST_BLACK)
  assert.equal(vars['--pv-footer-fine-print'], '#d4dcde')
  assert.equal(vars['--pv-footer-text'], CONTRAST_WHITE)
  assert.ok(contrastRatio('#f8d30e', '#05040b') >= 4.5)
  assert.ok(contrastRatio(CONTRAST_BLACK, '#f8d30e') >= 4.5)
})

test('Main HGI preview: on a light footer color the yellow accents and gray line fall back to readable text', () => {
  for (const background of ['#ffffff', '#f5f0dc', '#fff9c4']) {
    const vars = footerAccents(true, background)
    assert.ok(contrastRatio(vars['--pv-footer-icon'], background) >= 4.5, background)
    assert.ok(contrastRatio(vars['--pv-footer-fine-print'], background) >= 4.5, background)
  }
})

test('dealer previews get none of the Main HGI footer accents', () => {
  for (const mainHgi of [undefined, false]) {
    const vars = footerAccents(mainHgi, '#05040b')
    for (const key of ['--pv-footer-icon', '--pv-footer-fine-print', '--pv-feedback-background', '--pv-feedback-text']) assert.equal(key in vars, false, key)
  }
})

test('the preview stylesheet reads the Main HGI accents only as fallbacks after saved footer colors', () => {
  const css = readFileSync('src/styles/doorBuilderPreview.css', 'utf8')
  assert.match(css, /\.site-footer-contact svg \{ color: var\(--db-footer-icon, var\(--pv-footer-icon, currentColor\)\); \}/)
  assert.match(css, /\.site-feedback-trigger \{ border: 0; background: var\(--pv-feedback-background, var\(--dealer-primary, #0d666c\)\); color: var\(--pv-feedback-text, var\(--dealer-primary-foreground, #fff\)\); \}/)
  assert.match(css, /\.site-footer-feedback small \{ color: var\(--db-footer-text, var\(--pv-footer-fine-print, inherit\)\);/)
  assert.match(css, /\.site-footer-feedback small span \{ color: var\(--db-footer-text, var\(--pv-footer-icon, inherit\)\); \}/)
  const source = readFileSync('src/components/DoorBuilderAppearancePreview.tsx', 'utf8')
  assert.match(source, /appearanceVars,\n\s+mainHgi,\n\s+\}\)/)
})
