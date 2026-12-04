-- Rollback for NOT_APPLIED_20261204160000_main_hgi_door_builder_branding.sql (HGI Portal Dev only, run by name).
-- Take the JSON backup in MIGRATION_PLAN first. This keeps the added columns and any saved main branding (they are
-- nullable and unused by the earlier code), so nothing is lost; the last block, commented out, removes them.
-- After this, the root Door Builder falls back to its built-in look only if the columns are dropped or cleared:
-- the Door Builder reads them whenever they exist. To return the root to its defaults without dropping anything,
-- run the "clear" statement below.

drop function if exists public.update_main_hgi_branding(jsonb);

-- Restore the table-level UPDATE grant exactly as before (anon and authenticated), then drop the column grant.
revoke update (company_name, email, phone, website, address, city, state, zip, updated_at)
  on table public.home_guard_settings from authenticated;
grant update on table public.home_guard_settings to anon, authenticated;

alter table public.home_guard_settings
  drop constraint if exists home_guard_settings_brand_colors_check,
  drop constraint if exists home_guard_settings_logo_files_check,
  drop constraint if exists home_guard_settings_logo_variants_check,
  drop constraint if exists home_guard_settings_logo_placement_check,
  drop constraint if exists home_guard_settings_logo_widths_check,
  drop constraint if exists home_guard_settings_logo_choices_check,
  drop constraint if exists home_guard_settings_door_builder_appearance_check;

-- Optional: return the root Door Builder to its built-in look (keeps the row; Company Information is untouched).
-- update public.home_guard_settings set
--   logo_url = null, logo_light_url = null, primary_color = null, secondary_color = null, logo_source_url = null,
--   logo_black_url = null, logo_generated_light_url = null, logo_generated_light_usable = null,
--   logo_generated_black_url = null, logo_generated_black_usable = null, logo_header_variant = null,
--   logo_pages_variant = null, logo_placement = null, logo_header_width = null, logo_hero_width = null,
--   logo_header_choice = null, logo_hero_choice = null, door_builder_appearance = null, updated_at = now();

-- Optional and destructive (only after the JSON backup): remove the added columns.
-- alter table public.home_guard_settings
--   drop column if exists logo_source_url, drop column if exists logo_black_url,
--   drop column if exists logo_generated_light_url, drop column if exists logo_generated_light_usable,
--   drop column if exists logo_generated_black_url, drop column if exists logo_generated_black_usable,
--   drop column if exists logo_header_variant, drop column if exists logo_pages_variant,
--   drop column if exists logo_placement, drop column if exists logo_header_width, drop column if exists logo_hero_width,
--   drop column if exists logo_header_choice, drop column if exists logo_hero_choice,
--   drop column if exists door_builder_appearance;
