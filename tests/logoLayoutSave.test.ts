import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { logoLayoutChanges, variantArgs } from '../src/features/branding-studio/logoChoices.ts'

// The Studio saves every logo layout setting in ONE write (update_my_dealer_logo_layout): all of it or none of it.

const migration = readFileSync(new URL('../supabase/proposed/NOT_APPLIED_20261201180000_add_dealer_logo_widths.sql', import.meta.url), 'utf8')
const rollback = readFileSync(new URL('../supabase/proposed/NOT_APPLIED_20261201180000_add_dealer_logo_widths_rollback.sql', import.meta.url), 'utf8')
const studio = readFileSync(new URL('../src/pages/BrandingStudioPage.tsx', import.meta.url), 'utf8')

test('only changed groups are sent, and nothing at all when nothing changed', () => {
  assert.equal(logoLayoutChanges({ locations: null, display: null, placement: null, variants: null, widths: null }), null)
  assert.deepEqual(logoLayoutChanges({ locations: null, display: null, placement: 'header', variants: null, widths: null }), { logo_placement: 'header' })
  assert.deepEqual(logoLayoutChanges({
    locations: { header: 'secondary', hero: 'none' },
    display: 'dual',
    placement: null,
    variants: { logo_header_variant: null, logo_pages_variant: 'white' },
    widths: { logo_header_width: 180, logo_hero_width: null, logo_secondary_header_width: null, logo_secondary_hero_width: null },
  }), {
    logo_header_choice: 'secondary', logo_hero_choice: 'none', logo_display: 'dual',
    logo_header_variant: null, logo_pages_variant: 'white',
    logo_header_width: 180, logo_hero_width: null, logo_secondary_header_width: null, logo_secondary_hero_width: null,
  })
  // hero1, header1, hero2, header2 -> logo_header_variant, logo_pages_variant, logo_secondary_header_variant, logo_secondary_pages_variant
  assert.deepEqual(variantArgs({ header1: 'white', hero1: 'original', header2: null, hero2: 'black' }), ['original', 'white', 'black', null])
})

test('the database function saves in one UPDATE, returns nothing, and is closed to anon', () => {
  assert.match(migration, /create or replace function public\.update_my_dealer_logo_layout\(\s*p_dealer_id uuid,\s*p_changes jsonb\s*\)\s*returns void/)
  assert.match(migration, /security definer\s+set search_path = pg_catalog/)
  assert.match(migration, /revoke all on function public\.update_my_dealer_logo_layout\(uuid, jsonb\) from public, anon;/)
  assert.match(migration, /grant execute on function public\.update_my_dealer_logo_layout\(uuid, jsonb\) to authenticated, service_role;/)
  assert.match(migration, /dealer_users\.role is distinct from 'dealer_admin'|v_role is distinct from 'dealer_admin'/)
  assert.match(migration, /v_is_active is not true/)
  assert.match(migration, /raise exception 'Unknown logo setting\.'/)
  const body = migration.slice(migration.indexOf('create or replace function public.update_my_dealer_logo_layout'), migration.indexOf('revoke all on function public.update_my_dealer_logo_layout'))
  assert.equal((body.match(/\bupdate public\.dealers\b/g) ?? []).length, 1, 'exactly one UPDATE')
  assert.doesNotMatch(body, /returning/)
  assert.doesNotMatch(migration, /create or replace function public\.update_my_dealer_logo_(widths|locations)/)
  assert.doesNotMatch(migration, /\bupdate public\.dealers set[\s\S]*where (?!id = p_dealer_id)/, 'never updates more than the one dealer')
  assert.match(rollback, /drop function if exists public\.update_my_dealer_logo_layout\(uuid, jsonb\);/)
})

test('once the columns exist, the Studio sends every logo setting through the one function', () => {
  assert.match(studio, /supabase\.rpc\('update_my_dealer_logo_layout', \{ p_dealer_id: current\.id, p_changes: changes \}\)/)
  assert.doesNotMatch(studio, /update_my_dealer_logo_widths|update_my_dealer_logo_locations/)
  // Before the database update the existing functions keep working exactly as today.
  assert.match(studio, /update_my_dealer_logo_placement/)
  assert.match(studio, /update_my_dealer_logo_display/)
  assert.match(studio, /update_my_dealer_all_logo_variants/)
})
