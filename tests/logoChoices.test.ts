import assert from 'node:assert/strict'
import test from 'node:test'
import {
  effectiveLogo,
  logoChoicesChanged,
  logoLocationSummary,
  pinChoicesForSpotChange,
  savedLogoChoices,
  type LogoChoiceDealer,
} from '../src/features/branding-studio/logoChoices.ts'
import { STUDIO_SECTIONS, studioSectionFromValue } from '../src/features/branding-studio/sections.ts'
import { BRANDING_GUIDE_STEPS } from '../src/features/branding-studio/guide.ts'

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
  assert.ok(BRANDING_GUIDE_STEPS.every((step) => !step.open || step.open.section !== ('placement' as string)))
  assert.ok(BRANDING_GUIDE_STEPS.every((step) => !/Logo Display/.test(step.body)))
})

test('root cause: with no saved choice the dark header shows White automatically, the hero shows Original', () => {
  const choices = savedLogoChoices(legacy)
  const header = effectiveLogo(legacy, choices, 'primary', 'homepage', 'header')
  const hero = effectiveLogo(legacy, choices, 'primary', 'homepage', 'hero')
  assert.deepEqual([header.variant, header.automatic, header.url], ['white', true, WHITE])
  assert.deepEqual([hero.variant, hero.automatic, hero.url], ['original', true, ORIGINAL])
  // A light header keeps the original automatically.
  const light = { ...legacy, secondary_color: '#f7f8f9' }
  assert.equal(effectiveLogo(light, savedLogoChoices(light), 'primary', 'homepage', 'header').variant, 'original')
})

test('an explicit variation is the same in Header and Hero', () => {
  for (const variant of ['original', 'white', 'black'] as const) {
    const dealer = { ...legacy, logo_generated_black_url: BLACK, logo_generated_black_usable: true, logo_header_variant: variant }
    const choices = savedLogoChoices(dealer)
    const header = effectiveLogo(dealer, choices, 'primary', 'homepage', 'header')
    const hero = effectiveLogo(dealer, choices, 'primary', 'homepage', 'hero')
    assert.equal(header.variant, variant)
    assert.equal(hero.variant, variant)
    assert.equal(header.url, hero.url)
    assert.equal(header.automatic, false)
  }
})

test('moving an unset logo pins what it shows now; explicit choices are never rewritten', () => {
  const pinned = pinChoicesForSpotChange(legacy, savedLogoChoices(legacy), 'header')
  assert.deepEqual(pinned, { homepage1: 'white', pages1: null, homepage2: null, pages2: null })
  const fromHero = pinChoicesForSpotChange({ ...legacy, logo_placement: 'hero' }, savedLogoChoices(legacy), 'hero')
  assert.equal(fromHero.homepage1, 'original')
  const explicit = { ...legacy, logo_header_variant: 'black', logo_pages_variant: 'original' }
  assert.deepEqual(pinChoicesForSpotChange(explicit, savedLogoChoices(explicit), 'header'), savedLogoChoices(explicit))
  // A legacy light file not marked readable is not offered as White, so nothing is pinned.
  const unreadable = { ...legacy, logo_generated_light_usable: null }
  assert.equal(pinChoicesForSpotChange(unreadable, savedLogoChoices(unreadable), 'header').homepage1, null)
})

test('Logo 2 follows Logo 1 until it has its own choice, and a missing Logo 2 file is never swapped', () => {
  const dual: LogoChoiceDealer = { ...legacy, logo_display: 'dual', logo_header_variant: 'white', logo_pages_variant: 'original', logo_secondary_url: SECOND, logo_secondary_light_url: SECOND_WHITE }
  const choices = savedLogoChoices(dual)
  const follows = effectiveLogo(dual, choices, 'secondary', 'homepage', 'header')
  assert.deepEqual([follows.variant, follows.followsLogo1, follows.url], ['white', true, SECOND_WHITE])
  const black = effectiveLogo(dual, { ...choices, homepage2: 'black' }, 'secondary', 'homepage', 'header')
  assert.deepEqual([black.variant, black.url], [null, null])
  const rows = logoLocationSummary(dual, { ...choices, pages2: 'white' }, 'hero')
  assert.equal(rows[0].label, 'Homepage hero (above the headline)')
  assert.deepEqual(rows[0].logos.map((logo) => [logo.label, logo.variant]), [['Logo 1', 'white'], ['Logo 2', 'white']])
  assert.deepEqual(rows[1].logos.map((logo) => [logo.label, logo.variant]), [['Logo 1', 'original'], ['Logo 2', 'white']])
})

test('Logo 2 choices only count as unsaved while two logos are shown', () => {
  const saved = savedLogoChoices(legacy)
  assert.equal(logoChoicesChanged(saved, null, true), false)
  assert.equal(logoChoicesChanged(saved, { ...saved }, true), false)
  assert.equal(logoChoicesChanged(saved, { ...saved, homepage2: 'white' }, false), false)
  assert.equal(logoChoicesChanged(saved, { ...saved, homepage2: 'white' }, true), true)
  assert.equal(logoChoicesChanged(saved, { ...saved, pages1: 'black' }, false), true)
})
