-- Main HGI Branding Studio: the root Door Builder (https://www.hgidoorbuilder.com) branding.
--
-- It REUSES the existing singleton public.home_guard_settings row (Super Admin > Settings). That row already has
-- logo_url, logo_light_url, primary_color and secondary_color (all null today and not read by any website). This file
-- adds the remaining branding columns with the SAME names, types and rules as public.dealers, so the dealer Branding
-- Studio and the Door Builder's existing branding resolution are reused as-is. No dealer row, column, policy or grant
-- changes. No new table, no second configuration row.
--
-- Writes to the branding columns are Super Admin only:
--   * the table-level UPDATE grant is replaced by a column-level grant on the Company Information columns, so
--     Billing Admins and HGI Representatives keep editing Company Information exactly as today (the existing RLS
--     UPDATE policy is unchanged), but no browser session can write a branding column directly;
--   * update_main_hgi_branding(jsonb) is the only browser write path. It requires a Home Guard admin who is also a
--     Super Admin (billing access manager), accepts only the branding keys below and only this project's
--     dealer-logos/main-hgi/ files.
-- The Door Builder reads the row on the server with the service role. Null everywhere (today) = today's root look.
--
-- Apply this ONE file by name with apply_migration on udbcnpjtwhmjzpjjhoph. Never run supabase db push.
-- Rollback: NOT_APPLIED_20261204160000_main_hgi_door_builder_branding_rollback.sql

alter table public.home_guard_settings
  add column if not exists logo_source_url text null,
  add column if not exists logo_black_url text null,
  add column if not exists logo_generated_light_url text null,
  add column if not exists logo_generated_light_usable boolean null,
  add column if not exists logo_generated_black_url text null,
  add column if not exists logo_generated_black_usable boolean null,
  add column if not exists logo_header_variant text null,
  add column if not exists logo_pages_variant text null,
  add column if not exists logo_placement text null,
  add column if not exists logo_header_width smallint null,
  add column if not exists logo_hero_width smallint null,
  add column if not exists logo_header_choice text null,
  add column if not exists logo_hero_choice text null,
  add column if not exists door_builder_appearance jsonb null;

comment on column public.home_guard_settings.door_builder_appearance is
  'Main HGI Door Builder colors (root site only). Same keys and rules as dealers.door_builder_appearance. Null keeps the default look.';

-- Same value rules as the dealer columns. Logo files must be this project''s dealer-logos/main-hgi/ objects.
alter table public.home_guard_settings
  add constraint home_guard_settings_brand_colors_check check (
    (primary_color is null or primary_color ~ '^#[0-9a-fA-F]{6}$')
    and (secondary_color is null or secondary_color ~ '^#[0-9a-fA-F]{6}$')
  ),
  add constraint home_guard_settings_logo_files_check check (
    (logo_url is null or logo_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
    and (logo_light_url is null or logo_light_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
    and (logo_source_url is null or logo_source_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
    and (logo_black_url is null or logo_black_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
    and (logo_generated_light_url is null or logo_generated_light_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
    and (logo_generated_black_url is null or logo_generated_black_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
  ),
  add constraint home_guard_settings_logo_variants_check check (
    (logo_header_variant is null or logo_header_variant in ('original', 'black', 'white'))
    and (logo_pages_variant is null or logo_pages_variant in ('original', 'black', 'white'))
  ),
  add constraint home_guard_settings_logo_placement_check check (logo_placement is null or logo_placement in ('header', 'hero')),
  add constraint home_guard_settings_logo_widths_check check (
    (logo_header_width is null or logo_header_width between 16 and 720)
    and (logo_hero_width is null or logo_hero_width between 16 and 720)
  ),
  -- One logo only on the main site: Logo 1 or nothing in each location.
  add constraint home_guard_settings_logo_choices_check check (
    (logo_header_choice is null or logo_header_choice in ('primary', 'none'))
    and (logo_hero_choice is null or logo_hero_choice in ('primary', 'none'))
  ),
  add constraint home_guard_settings_door_builder_appearance_check check (public.door_builder_appearance_is_valid(door_builder_appearance));

-- Company Information stays editable by every Home Guard admin (RLS policy unchanged); branding columns are not
-- directly writable by any browser role. anon never had an UPDATE policy; its grant is removed too.
revoke update on table public.home_guard_settings from anon, authenticated;
grant update (company_name, email, phone, website, address, city, state, zip, updated_at)
  on table public.home_guard_settings to authenticated;

create or replace function public.update_main_hgi_branding(p_changes jsonb)
returns public.home_guard_settings
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_allowed constant text[] := array[
    'logo_url', 'logo_source_url', 'logo_light_url', 'logo_black_url',
    'logo_generated_light_url', 'logo_generated_light_usable', 'logo_generated_black_url', 'logo_generated_black_usable',
    'logo_header_variant', 'logo_pages_variant', 'logo_placement', 'logo_display',
    'logo_header_width', 'logo_hero_width', 'logo_header_choice', 'logo_hero_choice',
    'primary_color', 'secondary_color', 'door_builder_appearance'
  ];
  v_key text;
  v_row public.home_guard_settings;
  v_appearance jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if not (public.is_home_guard_admin() and public.is_billing_access_manager()) then
    raise exception 'Super Admin access is required.' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'No branding changes were sent.' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_changes) loop
    if not (v_key = any (v_allowed)) then
      raise exception 'Unknown branding field: %', v_key using errcode = '22023';
    end if;
  end loop;
  -- The main site shows one logo. A Logo 2 display is refused; 'single' is accepted and needs no column.
  if p_changes ? 'logo_display' and coalesce(p_changes ->> 'logo_display', 'single') <> 'single' then
    raise exception 'The main Door Builder uses one logo.' using errcode = '22023';
  end if;
  v_appearance := case
    when not (p_changes ? 'door_builder_appearance') then null
    when p_changes -> 'door_builder_appearance' in ('null'::jsonb, '{}'::jsonb) then null
    else p_changes -> 'door_builder_appearance'
  end;

  update public.home_guard_settings s set
    logo_url = case when p_changes ? 'logo_url' then nullif(p_changes ->> 'logo_url', '') else s.logo_url end,
    logo_source_url = case when p_changes ? 'logo_source_url' then nullif(p_changes ->> 'logo_source_url', '') else s.logo_source_url end,
    logo_light_url = case when p_changes ? 'logo_light_url' then nullif(p_changes ->> 'logo_light_url', '') else s.logo_light_url end,
    logo_black_url = case when p_changes ? 'logo_black_url' then nullif(p_changes ->> 'logo_black_url', '') else s.logo_black_url end,
    logo_generated_light_url = case when p_changes ? 'logo_generated_light_url' then nullif(p_changes ->> 'logo_generated_light_url', '') else s.logo_generated_light_url end,
    logo_generated_light_usable = case when p_changes ? 'logo_generated_light_usable' then (p_changes ->> 'logo_generated_light_usable')::boolean else s.logo_generated_light_usable end,
    logo_generated_black_url = case when p_changes ? 'logo_generated_black_url' then nullif(p_changes ->> 'logo_generated_black_url', '') else s.logo_generated_black_url end,
    logo_generated_black_usable = case when p_changes ? 'logo_generated_black_usable' then (p_changes ->> 'logo_generated_black_usable')::boolean else s.logo_generated_black_usable end,
    logo_header_variant = case when p_changes ? 'logo_header_variant' then nullif(p_changes ->> 'logo_header_variant', '') else s.logo_header_variant end,
    logo_pages_variant = case when p_changes ? 'logo_pages_variant' then nullif(p_changes ->> 'logo_pages_variant', '') else s.logo_pages_variant end,
    logo_placement = case when p_changes ? 'logo_placement' then nullif(p_changes ->> 'logo_placement', '') else s.logo_placement end,
    logo_header_width = case when p_changes ? 'logo_header_width' then (p_changes ->> 'logo_header_width')::smallint else s.logo_header_width end,
    logo_hero_width = case when p_changes ? 'logo_hero_width' then (p_changes ->> 'logo_hero_width')::smallint else s.logo_hero_width end,
    logo_header_choice = case when p_changes ? 'logo_header_choice' then nullif(p_changes ->> 'logo_header_choice', '') else s.logo_header_choice end,
    logo_hero_choice = case when p_changes ? 'logo_hero_choice' then nullif(p_changes ->> 'logo_hero_choice', '') else s.logo_hero_choice end,
    primary_color = case when p_changes ? 'primary_color' then nullif(p_changes ->> 'primary_color', '') else s.primary_color end,
    secondary_color = case when p_changes ? 'secondary_color' then nullif(p_changes ->> 'secondary_color', '') else s.secondary_color end,
    door_builder_appearance = case when p_changes ? 'door_builder_appearance' then v_appearance else s.door_builder_appearance end,
    updated_at = now()
  where s.id = (select id from public.home_guard_settings order by created_at limit 1)
  returning s.* into v_row;

  if v_row.id is null then
    raise exception 'Home Guard settings were not found.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

revoke all on function public.update_main_hgi_branding(jsonb) from public, anon;
grant execute on function public.update_main_hgi_branding(jsonb) to authenticated;

comment on function public.update_main_hgi_branding(jsonb) is
  'Super Admin only. Writes the Main HGI Door Builder branding columns on the home_guard_settings singleton. Dealers are never touched.';
