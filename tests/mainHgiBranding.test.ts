import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  MAIN_HGI_BRANDING_KEYS, MAIN_HGI_DEFAULT_COLORS, MAIN_HGI_DEFAULT_LOGOS, MAIN_HGI_ID,
  mainHgiBrandingReady, mainHgiChanges, mainHgiDealer, mainHgiPreviewDealer, type MainHgiSettingsRow,
} from '../src/features/main-hgi-branding/mainHgiBranding.ts'

// Main HGI Branding Studio: the root Door Builder's branding on the single home_guard_settings row. Synthetic data only.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const sql = read('../supabase/proposed/NOT_APPLIED_20261204160000_main_hgi_door_builder_branding.sql')
const placementSql = read('../supabase/proposed/NOT_APPLIED_20261217190000_dealer_logo_placement_variants.sql')
const rollback = read('../supabase/proposed/NOT_APPLIED_20261204160000_main_hgi_door_builder_branding_rollback.sql')

const emptyRow: MainHgiSettingsRow = {
  id: '11111111-0000-4000-8000-000000000081', company_name: 'Home Guard Industries (TEST ONLY)', created_at: '2026-01-01T00:00:00Z',
  logo_url: null, logo_light_url: null, logo_source_url: null, logo_black_url: null, logo_generated_light_url: null, logo_generated_light_usable: null,
  logo_generated_black_url: null, logo_generated_black_usable: null, logo_header_variant: null, logo_pages_variant: null, logo_placement: null,
  logo_header_width: null, logo_hero_width: null, logo_header_choice: null, logo_hero_choice: null, primary_color: null, secondary_color: null, door_builder_appearance: null,
}

test('an unsaved row reads as today\'s built-in root: Header placement, one logo, white header, near-black buttons and footer', () => {
  const dealer = mainHgiDealer(emptyRow)
  assert.equal(dealer.id, MAIN_HGI_ID)
  assert.equal(dealer.logo_placement, 'header')
  assert.equal(dealer.logo_display, 'single')
  assert.equal(dealer.logo_secondary_url, null)
  assert.equal(dealer.logo_website_url, null)
  assert.equal(dealer.primary_color, MAIN_HGI_DEFAULT_COLORS.button)
  assert.equal(dealer.secondary_color, MAIN_HGI_DEFAULT_COLORS.header, 'secondary = header color (drives the automatic logo color)')
  assert.equal(dealer.door_builder_appearance?.footerBackground, MAIN_HGI_DEFAULT_COLORS.footer)
  assert.equal(dealer.door_builder_appearance?.headerBackground, MAIN_HGI_DEFAULT_COLORS.header)
  assert.equal(dealer.logo_url, null, 'nothing uploaded')
  const preview = mainHgiPreviewDealer(dealer)
  assert.equal(preview.logo_url, MAIN_HGI_DEFAULT_LOGOS.original, 'the preview shows the built-in HGI logo')
  assert.equal(preview.logo_light_url, MAIN_HGI_DEFAULT_LOGOS.white)
})

test('saved values come back exactly; dealer-only columns are never read', () => {
  const dealer = mainHgiDealer({ ...emptyRow, logo_url: 'https://example.supabase.co/storage/v1/object/public/dealer-logos/main-hgi/logo.png?v=1', logo_placement: 'hero', logo_hero_width: 420, logo_header_variant: 'white', primary_color: '#1d4ed8', door_builder_appearance: { headerBackground: '#0f172a', accentColor: '#f59e0b' }, logo_secondary_url: 'https://evil.example/x.png' })
  assert.equal(dealer.logo_placement, 'hero')
  assert.equal(dealer.logo_hero_width, 420)
  assert.equal(dealer.logo_header_variant, 'white')
  assert.equal(dealer.primary_color, '#1d4ed8')
  assert.equal(dealer.door_builder_appearance?.headerBackground, '#0f172a')
  assert.equal(dealer.door_builder_appearance?.accentColor, '#f59e0b')
  assert.equal(dealer.logo_secondary_url, null)
  assert.equal(mainHgiPreviewDealer(dealer), dealer, 'an uploaded logo is shown as is')
})

test('only whitelisted branding keys can be written; anything else is refused before any request', () => {
  assert.deepEqual(mainHgiChanges({ primary_color: '#112233', door_builder_appearance: null }), { primary_color: '#112233', door_builder_appearance: null })
  assert.deepEqual(mainHgiChanges({ logo_header_width: 180, logo_secondary_header_width: null, logo_secondary_pages_variant: null }), { logo_header_width: 180 }, 'empty Logo 2 columns are dropped')
  assert.throws(() => mainHgiChanges({ logo_secondary_header_width: 120 }), /does not use/, 'a Logo 2 value is refused')
  for (const key of ['company_name', 'slug', 'email', 'logo_secondary_url', 'logo_website_url', 'heading_font_family', 'is_active', 'id']) {
    assert.throws(() => mainHgiChanges({ [key]: 'x' }), /does not use/, key)
  }
})

test('the Studio keys match the database function whitelist exactly', () => {
  const allowed = placementSql.match(/v_allowed\s+(?:constant\s+)?text\[\]\s*:?=\s*array\[([^\]]+)\]/i)?.[1]
  assert.ok(allowed, 'update_main_hgi_branding has a key whitelist')
  const sqlKeys = [...allowed.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]).sort()
  assert.deepEqual(sqlKeys, [...MAIN_HGI_BRANDING_KEYS].sort())
  const previous = sql.match(/v_allowed\s+(?:constant\s+)?text\[\]\s*:?=\s*array\[([^\]]+)\]/i)?.[1] ?? ''
  const previousKeys = [...previous.matchAll(/'([a-z_]+)'/g)].map((match) => match[1])
  for (const key of previousKeys) assert.ok((sqlKeys as string[]).includes(key), key)
})

test('readiness: the Studio is read-only until the branding columns exist', () => {
  assert.equal(mainHgiBrandingReady(emptyRow), true)
  assert.equal(mainHgiBrandingReady({ id: 'x', company_name: 'x', logo_url: null, primary_color: null }), false)
  assert.equal(mainHgiBrandingReady(null), false)
})

test('SQL: additive, Super Admin only, no dealer table touched, and a rollback that keeps data', () => {
  assert.match(sql, /alter table public\.home_guard_settings/i)
  assert.doesNotMatch(sql, /\b(drop table|truncate|delete from)\b/i, 'nothing destructive')
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /\bpublic\.dealers\b|\bdealer_users\b|update\s+public\.dealers/i, 'no dealer table is changed')
  assert.match(sql, /security definer/i)
  assert.match(sql, /is_home_guard_admin\(\)\s+and\s+(public\.)?is_billing_access_manager\(\)/i, 'Super Admin check inside the function')
  assert.match(sql, /revoke update on (table )?public\.home_guard_settings from anon,\s*authenticated/i)
  assert.match(sql, /grant update \(company_name, email, phone, website, address, city, state, zip, updated_at\)\s+on (table )?public\.home_guard_settings to authenticated/i)
  assert.match(sql, /revoke all on function public\.update_main_hgi_branding\(jsonb\) from public,\s*anon/i)
  assert.match(sql, /dealer-logos\/main-hgi\//, 'logo URLs must be this project\'s main-hgi/ files')
  assert.match(rollback, /drop function if exists public\.update_main_hgi_branding\(jsonb\)/i)
  assert.doesNotMatch(rollback.replace(/--.*$/gm, ''), /drop column/i, 'rollback keeps the saved values')
})

test('routes and UI: Super Admin only sidebar item and route, old link redirects, the dealer Studio reused (mode "main"), and the live link is the root', () => {
  const layout = read('../src/components/AdminLayout.tsx')
  assert.match(layout, /<Route path="\/admin\/branding-studio" element=\{isBillingAccessManager \? <AdminBrandingStudioPage \/> : <Navigate to="\/admin" replace \/>\} \/>/)
  assert.match(layout, /<Route path="\/admin\/settings\/main-hgi-branding" element=\{<Navigate to="\/admin\/branding-studio" replace \/>\} \/>/)
  assert.match(layout, /\{isBillingAccessManager && <NavLink[^\n]+to="\/admin\/branding-studio"[^\n]+<NavIcon name="palette" \/><span>Branding Studio<\/span><\/NavLink>\}\n\s*\{isBillingAccessManager && <NavLink[^\n]+to="\/admin\/media"[^\n]+<span>Media Library<\/span><\/NavLink>\}\n\s*\{isBillingAccessManager && <NavLink[^\n]+to="\/admin\/users"/, 'Media Library sits between Branding Studio and User Management')
  const settings = read('../src/pages/AdminSettingsPage.tsx')
  assert.doesNotMatch(settings, /settings-tabs|NavLink|MainHgiBrandingStudio|isSuperAdmin/, 'Settings is Company Information only, with no tab bar')
  assert.doesNotMatch(settings, /primary_color|secondary_color|logo_url/, 'the company form no longer writes branding')
  assert.match(read('../src/pages/AdminBrandingStudioPage.tsx'), /<MainHgiBrandingStudio \/>/)
  const studio = read('../src/features/main-hgi-branding/MainHgiBrandingStudio.tsx')
  assert.match(studio, /<BrandingStudioPage mode="main"/)
  const page = read('../src/pages/BrandingStudioPage.tsx')
  assert.match(page, /supabase\.rpc\('update_main_hgi_branding'/)
  assert.match(page, /href=\{isMain \? `\$\{VISUALIZER_BASE_URL\}\/`/)
  assert.equal((page.match(/mode === 'main'/g) ?? []).length >= 10, true, 'every save path has a Main HGI branch')
  const api = read('../api/dealer-light-logo.ts')
  assert.match(api, /billing_access_managers/)
  assert.match(api, /from\('home_guard_settings'\)\.update\(update\)/)
})
