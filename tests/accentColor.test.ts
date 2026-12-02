import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  ACCENT_KEY,
  HGI_ACCENT,
  accentMatchesButton,
  appearanceEditorPayload,
  appearanceForStorage,
  appearanceFromStorage,
  contrastRatio,
  dealerAccent,
  mergeAppearanceSave,
  visibleAccent,
} from '../src/utils/doorBuilderAppearance.ts'

const red = { primary: '#ce0e2d', secondary: '#111827' }
const blue = { primary: '#1d4e89', secondary: '#111827' }

test('no saved accent (every existing dealer) follows the Button color, including after it changes', () => {
  for (const stored of [null, {}, { [ACCENT_KEY]: '' }, { [ACCENT_KEY]: 'primary' }, { headerBackground: '#123456' }]) {
    assert.equal(accentMatchesButton(stored), true)
    assert.equal(dealerAccent(stored, red).visible, '#ce0e2d')
    assert.equal(dealerAccent(stored, blue).visible, '#1d4e89')
  }
})

test('a custom accent wins and is kept when the Button color changes', () => {
  const stored = { [ACCENT_KEY]: '#1b7f3a' }
  assert.equal(accentMatchesButton(stored), false)
  assert.equal(dealerAccent(stored, red).visible, '#1b7f3a')
  assert.equal(dealerAccent(stored, blue).visible, '#1b7f3a')
  assert.equal(dealerAccent(stored, blue).matchesButton, false)
})

test('light and white accents are darkened just enough to stay visible on white (3:1)', () => {
  for (const hex of ['#ffffff', '#ffe14d', HGI_ACCENT, '#d9f2ff']) {
    const accent = dealerAccent({ [ACCENT_KEY]: hex }, red)
    assert.equal(accent.adjusted, true, hex)
    assert.ok(contrastRatio(accent.visible, '#ffffff') >= 3, `${hex} -> ${accent.visible}`)
    assert.ok(contrastRatio(accent.visible, '#ffffff') < 3.6, `${hex} darkened more than needed`)
  }
  assert.equal(visibleAccent('#ffffff'), '#8c8c8c')
  assert.equal(dealerAccent({ [ACCENT_KEY]: '#1b7f3a' }, red).adjusted, false)
})

test('the accent is stored inside door_builder_appearance and survives load and editor round trips', () => {
  const saved = appearanceForStorage({ headerBackground: '#111827', [ACCENT_KEY]: '#1B7F3A' })
  assert.equal(saved.ok, true)
  assert.equal(saved.ok && saved.value?.[ACCENT_KEY], '#1b7f3a')
  assert.equal(appearanceFromStorage({ [ACCENT_KEY]: '#1b7f3a' })?.[ACCENT_KEY], '#1b7f3a')
  assert.equal(appearanceEditorPayload({ headerBackground: '#111827', [ACCENT_KEY]: '#1b7f3a' })?.[ACCENT_KEY], '#1b7f3a')
  assert.equal(appearanceForStorage({ [ACCENT_KEY]: 'url(javascript:alert(1))' }).ok, false)
})

test('turning Match Button Color back on removes only the accent and keeps other saved colors', () => {
  const stored = { headerBackground: '#111827', footerBackground: '#222222', [ACCENT_KEY]: '#1b7f3a' }
  assert.deepEqual(mergeAppearanceSave(stored, { ...stored, [ACCENT_KEY]: '' }), { headerBackground: '#111827', footerBackground: '#222222' })
  assert.equal(mergeAppearanceSave({ [ACCENT_KEY]: '#1b7f3a' }, { [ACCENT_KEY]: '' }), null)
  assert.deepEqual(mergeAppearanceSave({ headerBackground: '#111827' }, { [ACCENT_KEY]: '#1b7f3a' }), { headerBackground: '#111827', [ACCENT_KEY]: '#1b7f3a' })
})

test('Colors tab has the Accent Color row with Match Button Color on by default, and the preview uses the accent', () => {
  const studio = readFileSync('src/pages/BrandingStudioPage.tsx', 'utf8')
  assert.match(studio, /<AccentColorRow appearance=\{appearance\}/)
  assert.match(studio, /id="studio-accent-match" checked=\{accent\.matchesButton\}/)
  assert.match(studio, /label="Accent color"/)
  const preview = readFileSync('src/components/DoorBuilderAppearancePreview.tsx', 'utf8')
  assert.match(preview, /'--gold': accent\.visible/)
  const css = readFileSync('src/styles/doorBuilderPreview.css', 'utf8')
  assert.doesNotMatch(css.replaceAll('var(--gold, #f8d30e)', ''), /#f8d30e/i)
  const studioCss = readFileSync('src/styles/brandingStudio.css', 'utf8')
  assert.match(studioCss, /\.studio-color-row \{ display: grid;/)
})
