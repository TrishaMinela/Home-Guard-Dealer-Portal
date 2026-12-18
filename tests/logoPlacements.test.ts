import { doorBuilderLocationPreview } from '../src/utils/dealerLogoVariants.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { logoFileRule } from '../src/features/branding-studio/logoFileRules.ts'
import { dealerForLogoPreview, placementSettingsChanged, preserveInnerColors, placementSaveFields, portalLogoPlacements, savedPlacementVariants, savedPlacementWidths } from '../src/features/branding-studio/logoPlacements.ts'
import type { AdminDealer } from '../src/types/admin.ts'

const dealer = {
  company_name: 'Sample Doors',
  logo_url: 'https://cdn.example/original.png',
  logo_light_url: 'https://cdn.example/white.png',
  logo_black_url: null,
  logo_generated_black_url: null,
  logo_generated_black_usable: false,
  logo_header_width: 200,
  logo_home_width: 160,
  logo_inner_width: null,
  logo_inner_variant: null,
  logo_footer_variant: null,
  logo_footer_width: null,
  logo_pages_variant: 'white',
  logo_header_variant: 'original',
} as AdminDealer

test('a homepage width edit does not copy onto the inner-page header', () => {
  const draft = { ...dealer, logo_header_width: 280, logo_home_width: 140, logo_pages_variant: 'black' as const }
  const inner = dealerForLogoPreview(draft, dealer, 'inner')
  assert.equal(inner.logo_header_width, 200, 'inner preview keeps the saved header width')
  assert.equal(inner.logo_home_width, null)
  assert.equal(inner.logo_pages_variant, 'white', 'inner preview keeps the saved header color, not the homepage draft')
  assert.equal(inner.logo_inner_width, 200)
  const home = dealerForLogoPreview(draft, dealer, 'homepage')
  assert.equal(home.logo_home_width, 140)
  assert.equal(home.logo_pages_variant, 'black')
})

test('stored footer logo settings are ignored and are not written back', () => {
  const savedVariants = savedPlacementVariants({ ...dealer, logo_footer_variant: 'black', logo_secondary_footer_variant: 'white' })
  const savedWidths = savedPlacementWidths({ ...dealer, logo_footer_width: 180, logo_secondary_footer_width: 90 })
  const footerOnly = placementSaveFields(
    savedVariants,
    { ...savedVariants, footer1: 'original', footer2: null },
    savedWidths,
    { ...savedWidths, footer1: 80, footer2: 40 },
    true,
  )
  assert.equal(footerOnly, null)
  assert.equal(placementSettingsChanged(savedVariants, { ...savedVariants, footer1: 'original' }, savedWidths, { ...savedWidths, footer1: 80 }, true), false)
  const withInner = placementSaveFields(
    savedVariants,
    { ...savedVariants, inner1: 'original', footer1: 'white' },
    savedWidths,
    { ...savedWidths, inner1: 120, footer1: 64 },
    false,
  )
  assert.deepEqual(withInner, { logo_inner_variant: 'original', logo_inner_width: 120 })
})

test('an explicit inner choice is saved on its own columns and does not rewrite the homepage', () => {
  const savedVariants = savedPlacementVariants(dealer)
  const savedWidths = savedPlacementWidths(dealer)
  const fields = placementSaveFields(
    savedVariants,
    { ...savedVariants, inner1: 'original' },
    savedWidths,
    { ...savedWidths, inner1: 120 },
    false,
  )
  assert.deepEqual(fields, { logo_inner_variant: 'original', logo_inner_width: 120 })
  assert.equal(fields && 'logo_pages_variant' in fields, false)
  assert.equal(fields && 'logo_header_width' in fields, false)
  assert.equal(fields && 'logo_home_width' in fields, false)
})

test('footer and inner placements do not invent a file or select white when nothing was chosen', () => {
  const rows = portalLogoPlacements(dealer)
  const inner = rows.find((row) => row.id === 'inner-header')
  const footer = rows.find((row) => row.id === 'footer')
  assert.equal(inner?.explicit, false)
  assert.equal(inner?.variant, null)
  assert.equal(inner?.url, null)
  assert.equal(inner?.width, 200, 'null inner width still reports the legacy header width')
  assert.equal(footer?.explicit, false)
  assert.equal(footer?.url, null)
  const chosen = portalLogoPlacements({ ...dealer, logo_footer_variant: 'black' })
  const footerChosen = chosen.find((row) => row.id === 'footer')
  assert.equal(footerChosen?.explicit, true)
  assert.equal(footerChosen?.url, null, 'black was chosen but no black file exists, so nothing is substituted')
})

test('svg uploads are accepted after sanitizing, and png, jpeg, and webp stay accepted', () => {
  assert.equal(logoFileRule({ type: 'image/svg+xml', size: 100, name: 'logo.svg' }).ok, true)
  assert.equal(logoFileRule({ type: 'image/png', size: 100, name: 'logo.svg' }).ok, true)
  assert.equal(logoFileRule({ type: 'image/png', size: 100, name: 'logo.png' }).ok, true)
  assert.equal(logoFileRule({ type: 'image/jpeg', size: 100, name: 'logo.jpg' }).ok, true)
  assert.equal(logoFileRule({ type: 'image/webp', size: 100, name: 'logo.webp' }).ok, true)
  assert.equal(logoFileRule({ type: 'image/gif', size: 100, name: 'logo.gif' }).ok, false)
  assert.equal(logoFileRule({ type: 'image/png', size: 6 * 1024 * 1024, name: 'logo.png' }).ok, false)
})

test('homepage color changes preserve inherited inner settings and respect explicit edits', () => {
  const changes = { logo_pages_variant: 'black' }
  assert.deepEqual(preserveInnerColors(dealer, changes, false), { logo_inner_variant: 'white' })
  assert.deepEqual(preserveInnerColors({ ...dealer, logo_pages_variant: null }, changes, false), { logo_inner_variant: 'original' })
  assert.deepEqual(preserveInnerColors(dealer, { ...changes, logo_inner_variant: 'original' }, false), {})
  assert.deepEqual(preserveInnerColors(dealer, { logo_footer_width: 80 }, false), {})
  assert.deepEqual(preserveInnerColors({ ...dealer, logo_inner_variant: 'black' }, changes, false), {})
})

test('inner headers can be selected independently of a hero-only homepage', () => {
  const hero = { ...dealer, logo_header_choice: 'none', logo_hero_choice: 'primary', logo_inner_variant: 'original' }
  assert.deepEqual(doorBuilderLocationPreview(hero, 'home-header').urls, [])
  assert.deepEqual(doorBuilderLocationPreview(hero, 'page-header').urls, [dealer.logo_url])
  assert.deepEqual(doorBuilderLocationPreview({ ...hero, logo_inner_variant: null }, 'page-header').urls, [])
  assert.deepEqual(doorBuilderLocationPreview({ ...hero, logo_inner_variant: 'black' }, 'page-header').urls, [])
})
