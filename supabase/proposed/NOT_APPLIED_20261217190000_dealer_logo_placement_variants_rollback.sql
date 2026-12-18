-- =============================================================================
-- NOT APPLIED. Rollback for NOT_APPLIED_20261217190000_dealer_logo_placement_variants.sql
-- Drops the new placement columns and restores the previous save functions.
-- Saved values in those columns are lost. Homepage header width falls back to logo_header_width,
-- inner pages fall back to logo_pages_variant and logo_header_width, and the footer returns to the
-- Home Guard mark. Uploaded and generated logo files are not deleted.
-- The restored update_my_dealer_logo_layout body matches NOT_APPLIED_20261201180000_add_dealer_logo_widths.sql.
-- The restored update_main_hgi_branding body matches NOT_APPLIED_20261204160000_main_hgi_door_builder_branding.sql.
-- =============================================================================

set lock_timeout = '5s';

-- Previous dealer layout function (no homepage/inner/footer keys).
create or replace function public.update_my_dealer_logo_layout(
  p_dealer_id uuid,
  p_changes jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_is_active boolean;
  v_key text;
  v_value jsonb;
  v_kind text;
  v_text text;
  v_rows integer;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if p_dealer_id is null then
    raise exception 'Dealer is required.' using errcode = '22023';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'Nothing to save.' using errcode = '22023';
  end if;

  for v_key, v_value in select key, value from jsonb_each(p_changes) loop
    v_kind := jsonb_typeof(v_value);
    v_text := case when v_kind = 'string' then v_value #>> '{}' end;
    if v_key in ('logo_header_width', 'logo_hero_width', 'logo_secondary_header_width', 'logo_secondary_hero_width') then
      if v_kind <> 'null' then
        if v_kind <> 'number' then
          raise exception 'Logo width must be a whole number between 16 and 720 pixels.' using errcode = '22023';
        end if;
        if (v_value #>> '{}')::numeric <> trunc((v_value #>> '{}')::numeric)
          or (v_value #>> '{}')::numeric not between 16 and 720 then
          raise exception 'Logo width must be a whole number between 16 and 720 pixels.' using errcode = '22023';
        end if;
      end if;
    elsif v_key in ('logo_header_choice', 'logo_hero_choice') then
      if v_kind <> 'null' and (v_text is null or v_text not in ('primary', 'secondary', 'both', 'none')) then
        raise exception 'Logo choice must be primary, secondary, both or none.' using errcode = '22023';
      end if;
    elsif v_key in ('logo_header_variant', 'logo_pages_variant', 'logo_secondary_header_variant', 'logo_secondary_pages_variant') then
      if v_kind <> 'null' and (v_text is null or v_text not in ('original', 'white', 'black')) then
        raise exception 'Logo variation must be original, white or black.' using errcode = '22023';
      end if;
    elsif v_key = 'logo_placement' then
      if v_text is null or v_text not in ('header', 'hero') then
        raise exception 'Logo placement must be header or hero.' using errcode = '22023';
      end if;
    elsif v_key = 'logo_display' then
      if v_text is null or v_text not in ('single', 'dual') then
        raise exception 'Logo display must be single or dual.' using errcode = '22023';
      end if;
    else
      raise exception 'Unknown logo setting.' using errcode = '22023';
    end if;
  end loop;

  select dealer_users.role, dealers.is_active
    into v_role, v_is_active
  from public.dealer_users
  join public.dealers on dealers.id = dealer_users.dealer_id
  where dealer_users.user_id = v_user_id
    and dealer_users.dealer_id = p_dealer_id
  for update of dealers;

  if v_role is distinct from 'dealer_admin' then
    raise exception 'Dealer Admin access is required.' using errcode = '42501';
  end if;
  if v_is_active is not true then
    raise exception 'This dealership is unavailable.' using errcode = '42501';
  end if;

  update public.dealers
  set logo_header_choice = case when p_changes ? 'logo_header_choice' then p_changes ->> 'logo_header_choice' else logo_header_choice end,
      logo_hero_choice = case when p_changes ? 'logo_hero_choice' then p_changes ->> 'logo_hero_choice' else logo_hero_choice end,
      logo_header_width = case when p_changes ? 'logo_header_width' then (p_changes ->> 'logo_header_width')::numeric::smallint else logo_header_width end,
      logo_hero_width = case when p_changes ? 'logo_hero_width' then (p_changes ->> 'logo_hero_width')::numeric::smallint else logo_hero_width end,
      logo_secondary_header_width = case when p_changes ? 'logo_secondary_header_width' then (p_changes ->> 'logo_secondary_header_width')::numeric::smallint else logo_secondary_header_width end,
      logo_secondary_hero_width = case when p_changes ? 'logo_secondary_hero_width' then (p_changes ->> 'logo_secondary_hero_width')::numeric::smallint else logo_secondary_hero_width end,
      logo_header_variant = case when p_changes ? 'logo_header_variant' then p_changes ->> 'logo_header_variant' else logo_header_variant end,
      logo_pages_variant = case when p_changes ? 'logo_pages_variant' then p_changes ->> 'logo_pages_variant' else logo_pages_variant end,
      logo_secondary_header_variant = case when p_changes ? 'logo_secondary_header_variant' then p_changes ->> 'logo_secondary_header_variant' else logo_secondary_header_variant end,
      logo_secondary_pages_variant = case when p_changes ? 'logo_secondary_pages_variant' then p_changes ->> 'logo_secondary_pages_variant' else logo_secondary_pages_variant end,
      logo_placement = case when p_changes ? 'logo_placement' then p_changes ->> 'logo_placement' else logo_placement end,
      logo_display = case when p_changes ? 'logo_display' then p_changes ->> 'logo_display' else logo_display end,
      updated_at = now()
  where id = p_dealer_id;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'Dealer record was not found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.update_my_dealer_logo_layout(uuid, jsonb) from public, anon;
grant execute on function public.update_my_dealer_logo_layout(uuid, jsonb) to authenticated, service_role;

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

alter table public.dealers drop constraint if exists dealers_logo_placement_widths_check;
alter table public.dealers drop constraint if exists dealers_logo_placement_variants_check;
alter table public.dealers
  drop column if exists logo_home_width,
  drop column if exists logo_secondary_home_width,
  drop column if exists logo_inner_variant,
  drop column if exists logo_secondary_inner_variant,
  drop column if exists logo_inner_width,
  drop column if exists logo_secondary_inner_width,
  drop column if exists logo_footer_variant,
  drop column if exists logo_secondary_footer_variant,
  drop column if exists logo_footer_width,
  drop column if exists logo_secondary_footer_width;

alter table public.home_guard_settings drop constraint if exists main_hgi_logo_placements_check;
alter table public.home_guard_settings
  drop column if exists logo_home_width,
  drop column if exists logo_inner_variant,
  drop column if exists logo_inner_width,
  drop column if exists logo_footer_variant,
  drop column if exists logo_footer_width;

reset lock_timeout;
