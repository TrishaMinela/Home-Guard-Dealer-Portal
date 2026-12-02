import assert from 'node:assert/strict'
import test from 'node:test'
import * as logoChoicesModule from '../src/features/branding-studio/logoChoices.ts'
import {
  choiceColumns,
  effectiveLogo,
  logoChoicesChanged,
  logoLocationSummary,
  savedLogoChoices,
  type LogoChoiceDealer,
} from '../src/features/branding-studio/logoChoices.ts'
import { logoVariantOffers } from '../src/utils/dealerLogoVariants.ts'
import { STUDIO_SECTIONS, studioSectionFromValue } from '../src/features/branding-studio/sections.ts'
import { tutorialSteps } from '../src/features/welcome-tutorial/tutorial.ts'

const ORIGINAL = 'https://cdn.example/logo.png'
const WHITE = 'https://cdn.example/logo-light-generated.png'
const BLACK = 'https://cdn.example/logo-black-generated.png'
const SECOND = 'https://cdn.example/logo-secondary.png'
const SECOND_WHITE = 'https://cdn.example/logo-secondary-light.png'

// Same shape as a dealer saved before explicit choices existed: header placement, dark header, readable white.
const legacy: LogoChoiceDealer = {
  logo_url: ORIGINAL,
  logo_generated_light_url: WHITE,
  logo_generated_light_usable: true,
  logo_placement: 'header',
  logo_display: 'single',
  secondary_color: null,
  logo_header_variant: null,
  logo_pages_variant: null,
}

test('studio tabs are Logos and Colors; old Logo Display links open Logos', () => {
  assert.deepEqual(STUDIO_SECTIONS.map((section) => section.id).filter((id) => id !== 'typography'), ['logos', 'colors'])
  for (const legacyTarget of ['placement', '#placement', 'pages-logo-selection', 'homepage-logo-selection', 'logo-display']) {
    assert.equal(studioSectionFromValue(legacyTarget), 'logos', legacyTarget)
  }
  // The welcome tutorial (which replaced the 5-step banner) never names the old Logo Display tab.
  assert.ok(tutorialSteps('dealer_admin').every((step) => !/Logo Display/.test([step.intro, ...step.points, step.note ?? ''].join(' '))))
})

test('root cause: with no saved choice the dark header shows White automatically, the hero shows Original', () => {
  const choices = savedLogoChoices(legacy)
  const header = effectiveLogo(legacy, choices, 'primary', 'header')
  const hero = effectiveLogo(legacy, choices, 'primary', 'hero')
  assert.deepEqual([header.variant, header.automatic, header.url], ['white', true, WHITE])
  assert.deepEqual([hero.variant, hero.automatic, hero.url], ['original', true, ORIGINAL])
  // A light header keeps the original automatically.
  const light = { ...legacy, secondary_color: '#f7f8f9' }
  assert.equal(effectiveLogo(light, savedLogoChoices(light), 'primary', 'header').variant, 'original')
})

test('Header and Hero are independent: every explicit pair is shown exactly as chosen, whatever the background', () => {
  const full = { ...legacy, logo_generated_black_url: BLACK, logo_generated_black_usable: true }
  for (const background of [null, '#ffffff', '#111827']) {
    for (const header of ['original', 'white', 'black'] as const) {
      for (const hero of ['original', 'white', 'black'] as const) {
        const dealer = { ...full, secondary_color: background, logo_pages_variant: header, logo_header_variant: hero }
        const choices = savedLogoChoices(dealer)
        assert.deepEqual(choices, { header1: header, hero1: hero, header2: null, hero2: null })
        const shownHeader = effectiveLogo(dealer, choices, 'primary', 'header')
        const shownHero = effectiveLogo(dealer, choices, 'primary', 'hero')
        assert.deepEqual([shownHeader.variant, shownHeader.automatic], [header, false], `${background} header ${header}`)
        assert.deepEqual([shownHero.variant, shownHero.automatic], [hero, false], `${background} hero ${hero}`)
        // Whatever the spot, each location keeps its own choice.
        for (const spot of ['header', 'hero'] as const) {
          const rows = logoLocationSummary({ ...dealer, logo_placement: spot }, choices, spot)
          assert.equal(rows[0].logos[0].variant, spot === 'header' ? header : hero)
          assert.equal(rows[1].logos[0].variant, header)
        }
      }
    }
  }
})

test('choices map to existing columns: header -> logo_pages_variant, hero -> logo_header_variant', () => {
  const choices = { header1: 'white', hero1: 'black', header2: 'original', hero2: null } as const
  assert.deepEqual(choiceColumns(choices), {
    logo_pages_variant: 'white', logo_header_variant: 'black', logo_secondary_pages_variant: 'original', logo_secondary_header_variant: null,
  })
  assert.deepEqual(savedLogoChoices({ ...legacy, ...choiceColumns(choices) }), choices)
})

test('no code path turns an automatic pick into a saved choice', () => {
  assert.equal('pinChoicesForSpotChange' in logoChoicesModule, false)
  // An unset logo stays unset in both locations; the summary labels it automatic instead of choosing for the dealer.
  const choices = savedLogoChoices(legacy)
  const rows = logoLocationSummary(legacy, choices, 'hero')
  assert.deepEqual(rows.map((row) => [row.logos[0].variant, row.logos[0].automatic]), [['original', true], ['white', true]])
  assert.deepEqual(choices, { header1: null, hero1: null, header2: null, hero2: null })
})

test('Logo 2 follows Logo 1 until it has its own choice, and a missing Logo 2 file is never swapped', () => {
  const dual: LogoChoiceDealer = { ...legacy, logo_display: 'dual', logo_header_variant: 'white', logo_pages_variant: 'original', logo_secondary_url: SECOND, logo_secondary_light_url: SECOND_WHITE }
  const choices = savedLogoChoices(dual)
  const follows = effectiveLogo(dual, choices, 'secondary', 'hero')
  assert.deepEqual([follows.variant, follows.followsLogo1, follows.url], ['white', true, SECOND_WHITE])
  const black = effectiveLogo(dual, { ...choices, hero2: 'black' }, 'secondary', 'hero')
  assert.deepEqual([black.variant, black.url], [null, null])
  const rows = logoLocationSummary(dual, { ...choices, header2: 'white' }, 'hero')
  assert.equal(rows[0].label, 'Homepage hero (above the headline)')
  assert.deepEqual(rows[0].logos.map((logo) => [logo.label, logo.variant]), [['Logo 1', 'white'], ['Logo 2', 'white']])
  assert.deepEqual(rows[1].logos.map((logo) => [logo.label, logo.variant]), [['Logo 1', 'original'], ['Logo 2', 'white']])
})

test('Logo 2 choices only count as unsaved while two logos are shown', () => {
  const saved = savedLogoChoices(legacy)
  assert.equal(logoChoicesChanged(saved, null, true), false)
  assert.equal(logoChoicesChanged(saved, { ...saved }, true), false)
  assert.equal(logoChoicesChanged(saved, { ...saved, hero2: 'white' }, false), false)
  assert.equal(logoChoicesChanged(saved, { ...saved, hero2: 'white' }, true), true)
  assert.equal(logoChoicesChanged(saved, { ...saved, header1: 'black' }, false), true)
})

test('contrast and transparency never disable a variation; only a missing file does', () => {
  const solid = { transparent: false, contrasts: false, contrastingShare: 0 }
  const lowContrast = { transparent: true, contrasts: false, contrastingShare: 0 }
  for (const light of [true, false]) {
    const offers = logoVariantOffers(light, { original: solid, white: lowContrast, black: 'missing' })
    assert.equal(offers.original.enabled, true)
    assert.match(offers.original.note ?? '', /can still use it/)
    assert.deepEqual(offers.white, { enabled: true, reason: null, note: undefined })
    assert.equal(offers.black.enabled, false)
  }
  for (const status of ['pending', 'unreadable'] as const) {
    assert.equal(logoVariantOffers(false, { original: status, white: 'missing', black: 'missing' }).original.enabled, true)
  }
})
