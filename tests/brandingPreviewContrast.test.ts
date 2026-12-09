import assert from 'node:assert/strict'
import test from 'node:test'
import { brandingPreviewContrastVars } from '../src/utils/brandingPreviewContrast.ts'
import {
  BRAND_TEXT_SURFACES,
  CONTRAST_BLACK,
  CONTRAST_WHITE,
  WCAG_AA_NORMAL_TEXT,
  brandContrastVars,
  contrastRatio,
  parseHexColor,
  readableColorText,
  readableTextOn,
  relativeLuminance,
} from '../src/utils/contrast.ts'
import {
  appearanceCssVars,
  contrastRatio as appearanceContrastRatio,
  dealerAccent,
  relativeLuminance as appearanceLuminance,
  resolvedBrandColors,
} from '../src/utils/doorBuilderAppearance.ts'

// The colors the Branding Studio request names (all synthetic).
const COLORS = {
  white: '#ffffff',
  cream: '#f5f0dc',
  paleYellow: '#fff9c4',
  pastelPink: '#ffd1dc',
  pastelMint: '#b5ead7',
  pastelBlue: '#c7ceea',
  red: '#d32f2f',
  navy: '#0a1f44',
  darkGreen: '#0b3d20',
  black: '#000000',
} as const
const LIGHT = ['white', 'cream', 'paleYellow', 'pastelPink', 'pastelMint', 'pastelBlue'] as const
const DARK = ['navy', 'darkGreen', 'black'] as const

test('contrast math follows WCAG 2.x', () => {
  assert.equal(relativeLuminance('#ffffff'), 1)
  assert.equal(relativeLuminance('#000000'), 0)
  assert.equal(contrastRatio('#000000', '#ffffff'), 21)
  assert.equal(contrastRatio('#ffffff', '#000000'), 21, 'order does not matter')
  assert.equal(contrastRatio('#abc', '#aabbcc'), 1, 'short HEX expands')
  // Published reference points: #767676 on white is the lightest gray that passes AA (4.54), #777777 just misses (4.48).
  assert.ok(Math.abs(contrastRatio('#767676', '#ffffff') - 4.54) < 0.01)
  assert.ok(Math.abs(contrastRatio('#777777', '#ffffff') - 4.48) < 0.01)
  assert.equal(WCAG_AA_NORMAL_TEXT, 4.5)
  assert.equal(parseHexColor(' #ABC '), '#aabbcc')
  assert.equal(parseHexColor('red'), null)
  assert.equal(parseHexColor(null), null)
})

test('the Portal has one luminance and contrast implementation', () => {
  for (const hex of [...Object.values(COLORS), '#777777', '#0d666c', '#f8d30e']) {
    assert.equal(appearanceLuminance(hex), relativeLuminance(hex))
    assert.equal(appearanceContrastRatio(hex, '#f7faff'), contrastRatio(hex, '#f7faff'))
  }
})

test('button text is black or white, whichever reads better on the button, for every color', () => {
  for (const name of LIGHT) assert.equal(readableTextOn(COLORS[name]), CONTRAST_BLACK, `${name} button gets black text`)
  for (const name of DARK) assert.equal(readableTextOn(COLORS[name]), CONTRAST_WHITE, `${name} button gets white text`)
  assert.equal(readableTextOn(COLORS.red), CONTRAST_WHITE, 'red (#d32f2f) reads better with white')
  for (const hex of Object.values(COLORS)) {
    const chosen = readableTextOn(hex)
    const other = chosen === CONTRAST_BLACK ? CONTRAST_WHITE : CONTRAST_BLACK
    assert.ok(contrastRatio(hex, chosen) >= contrastRatio(hex, other), `${hex}: the chosen ink is never the weaker one`)
    assert.ok(contrastRatio(hex, chosen) >= 4.5, `${hex}: the chosen ink reaches AA`)
  }
  // A mid-tone where neither passes still picks the better one (never a worse ratio).
  assert.equal(readableTextOn('#808080'), CONTRAST_BLACK)
})

test('accent-colored text stays the accent when it reaches 4.5:1, and turns black when it does not', () => {
  const surface = '#ffffff'
  for (const name of LIGHT) assert.equal(readableColorText(COLORS[name], surface), CONTRAST_BLACK, `${name} is too faint on white, so black`)
  for (const name of ['red', 'navy', 'darkGreen', 'black'] as const) {
    assert.equal(readableColorText(COLORS[name], surface), COLORS[name], `${name} reaches 4.5:1 on white, so it is kept`)
  }
  assert.equal(readableColorText('#767676', surface), '#767676', 'exactly on the AA side')
  assert.equal(readableColorText('#777777', surface), CONTRAST_BLACK, 'just under AA')
  assert.equal(readableColorText('#FFF', surface), CONTRAST_BLACK, 'upper-case short HEX')
  // The actual background matters, not a brightness cutoff: cream is fine on a black page, navy is not.
  assert.equal(readableColorText(COLORS.cream, '#000000'), COLORS.cream)
  assert.equal(readableColorText(COLORS.navy, '#000000'), CONTRAST_WHITE, 'black would vanish on black, so white')
  assert.equal(readableColorText(COLORS.navy, '#f5f7f7'), COLORS.navy)
  // Several backgrounds: the text must pass on all of them.
  assert.equal(readableColorText('#767676', '#ffffff'), '#767676')
  assert.equal(readableColorText('#767676', ['#ffffff', '#f4f7f7']), CONTRAST_BLACK, 'passes on white but not on the page gray, so black')
  assert.equal(readableColorText(COLORS.darkGreen, [...BRAND_TEXT_SURFACES]), COLORS.darkGreen)
})

test('the same variables the Door Builder derives', () => {
  const vars = brandContrastVars({ button: COLORS.cream, accent: COLORS.navy })
  assert.deepEqual(vars, { '--brand-text': '#000000', '--brand-ink': '#000000', '--accent-text': COLORS.navy, '--accent-ink': '#ffffff' })
})

function previewVars(primary: string, secondary: string, appearance: Parameters<typeof dealerAccent>[0]) {
  const brand = resolvedBrandColors({ primaryColor: primary, secondaryColor: secondary })
  const accent = dealerAccent(appearance, brand)
  const appearanceVars = appearanceCssVars(appearance, brand)
  const vars = brandingPreviewContrastVars({
    button: brand.primary,
    headerBackground: brand.secondary,
    footerBackground: brand.secondary,
    headerButtonDefaultBackground: '#ffffff',
    accent,
    appearanceVars,
  })
  return { vars, accent, brand }
}

test('preview, Match Button Color: the accent is the Button color, and light colors get readable text', () => {
  for (const name of LIGHT) {
    const { vars, accent } = previewVars(COLORS[name], '#05040b', null)
    assert.equal(accent.matchesButton, true)
    assert.equal(accent.chosen, COLORS[name], 'the saved Button color is untouched')
    assert.equal(vars['--dealer-primary-foreground'], CONTRAST_BLACK, `${name}: button text`)
    assert.equal(vars['--pv-button-text-on-card'], CONTRAST_BLACK, `${name}: button-colored text`)
    assert.equal(vars['--pv-accent-text-on-card'], CONTRAST_BLACK, `${name}: accent-colored text follows the Button color`)
    assert.ok(contrastRatio(accent.visible, '#ffffff') >= 3, `${name}: marks and underlines stay visible (3:1) via the visible shade`)
  }
  for (const name of DARK) {
    const { vars } = previewVars(COLORS[name], '#05040b', null)
    assert.equal(vars['--dealer-primary-foreground'], CONTRAST_WHITE, `${name}: button text`)
    assert.equal(vars['--pv-button-text-on-card'], COLORS[name], `${name}: kept`)
    assert.equal(vars['--pv-accent-text-on-card'], COLORS[name], `${name}: kept`)
  }
})

test('preview, custom accent: Button and Accent colors are judged independently', () => {
  // Dark navy button, cream accent: button text is white, button-colored text is kept, accent text turns black.
  const cream = previewVars(COLORS.navy, '#05040b', { accentColor: COLORS.cream })
  assert.equal(cream.accent.matchesButton, false)
  assert.equal(cream.accent.chosen, COLORS.cream)
  assert.equal(cream.vars['--dealer-primary-foreground'], CONTRAST_WHITE)
  assert.equal(cream.vars['--pv-button-text-on-card'], COLORS.navy)
  assert.equal(cream.vars['--pv-accent-text-on-card'], CONTRAST_BLACK)
  assert.equal(cream.vars['--dealer-accent-foreground'], readableTextOn(cream.accent.visible), 'accent fill text is judged on the painted (visible) accent')
  // Cream button, dark green accent: the other way around.
  const green = previewVars(COLORS.cream, '#05040b', { accentColor: COLORS.darkGreen })
  assert.equal(green.vars['--dealer-primary-foreground'], CONTRAST_BLACK)
  assert.equal(green.vars['--pv-button-text-on-card'], CONTRAST_BLACK)
  assert.equal(green.vars['--pv-accent-text-on-card'], COLORS.darkGreen)
  assert.equal(green.vars['--dealer-accent-foreground'], CONTRAST_WHITE)
})

test('preview checks the header button on the color it sits on', () => {
  const base = { button: COLORS.cream, headerBackground: '#05040b', footerBackground: '#05040b', headerButtonDefaultBackground: '#ffffff', accent: { chosen: COLORS.cream, visible: '#8a826a' } }
  const text = (appearanceVars: Record<string, string>) => brandingPreviewContrastVars({ ...base, appearanceVars })['--pv-header-button-text']
  assert.equal(text({}), CONTRAST_BLACK, 'white default button: black text')
  assert.equal(text({ '--db-header-button-background': COLORS.navy }), CONTRAST_WHITE)
  assert.equal(text({ '--db-header-button-background': COLORS.paleYellow }), CONTRAST_BLACK)
  assert.equal(text({ '--db-header-button-background': 'transparent' }), CONTRAST_WHITE, 'a transparent button sits on the dark header')
  assert.equal(brandingPreviewContrastVars({ ...base, headerBackground: COLORS.cream, appearanceVars: { '--db-header-button-background': 'transparent' } })['--pv-header-button-text'], CONTRAST_BLACK, 'and on a light header')
})

test('computing preview colors never changes the saved appearance or colors', () => {
  const appearance = Object.freeze({ accentColor: COLORS.cream, headerBackground: '#ffffff' })
  const brand = Object.freeze({ primary: COLORS.cream, secondary: '#05040b' })
  const before = JSON.stringify([appearance, brand])
  brandingPreviewContrastVars({ button: brand.primary, headerBackground: '#ffffff', footerBackground: '#05040b', headerButtonDefaultBackground: '#ffffff', accent: { chosen: COLORS.cream, visible: COLORS.cream }, appearanceVars: appearanceCssVars(appearance, brand) })
  assert.equal(JSON.stringify([appearance, brand]), before)
})
