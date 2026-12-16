-- Rollback for NOT_APPLIED_20261216000000_media_library.sql
-- Run this file by name. Do not run supabase db push.
--
-- The two logo functions below are the live definitions read from HGI Portal Dev
-- (udbcnpjtwhmjzpjjhoph) on December 16, 2026. The home_guard_settings logo check
-- restored below is the live check from that same read.
--
-- Drops the media library table, its storage policies, and the optional banner column.
-- Restores the two dealer logo save functions to the URL checks they had before this file.
-- Does not delete dealer-logos objects, dealer rows, or banner template files.
-- Library display names and banner library references saved after the forward file are discarded.
-- Logo and banner files that were already in use stay where they are.

begin;

-- Drop the usage guard before the banner column and the functions it calls.
drop trigger if exists media_library_guard_storage on storage.objects;
drop policy if exists "In-use library images cannot be removed" on storage.objects;
drop policy if exists "In-use library images cannot be replaced" on storage.objects;

do $media_guard_rollback$
begin
  if to_regclass('public.dealers') is not null then
    drop trigger if exists media_library_guard_dealer_references on public.dealers;
  end if;
  if to_regclass('public.home_guard_settings') is not null then
    drop trigger if exists media_library_guard_hgi_references on public.home_guard_settings;
  end if;
  if to_regclass('public.marketing_banner_templates') is not null then
    drop trigger if exists media_library_guard_banner_references on public.marketing_banner_templates;
  end if;
end
$media_guard_rollback$;

drop function if exists public.media_library_guard_storage();
drop function if exists public.media_library_guard_reference();
drop function if exists public.media_library_object_in_use(text);
drop function if exists public.media_library_lock_references(text[]);
drop function if exists public.media_library_object_name(text);
drop function if exists public.media_library_is_library_name(text);

drop policy if exists "Dealer admins can upload their own library images" on storage.objects;
drop policy if exists "Dealer admins can replace their own library images" on storage.objects;
drop policy if exists "Dealer admins can delete their own library images" on storage.objects;

drop trigger if exists media_assets_touch_updated_at on public.media_assets;
drop function if exists public.media_assets_touch_updated_at();
drop table if exists public.media_assets;

do $media_banners_rollback$
begin
  if to_regclass('public.marketing_banner_templates') is null then
    return;
  end if;
  alter table public.marketing_banner_templates drop constraint if exists marketing_banner_library_image_url_check;
  alter table public.marketing_banner_templates drop column if exists library_image_url;
end
$media_banners_rollback$;

do $media_hgi_rollback$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'home_guard_settings_logo_files_check'
      and conrelid = 'public.home_guard_settings'::regclass
  ) then
    return;
  end if;
  alter table public.home_guard_settings drop constraint home_guard_settings_logo_files_check;
  alter table public.home_guard_settings
    add constraint home_guard_settings_logo_files_check check (
      (logo_url is null or logo_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
      and (logo_light_url is null or logo_light_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
      and (logo_source_url is null or logo_source_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
      and (logo_black_url is null or logo_black_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
      and (logo_generated_light_url is null or logo_generated_light_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
      and (logo_generated_black_url is null or logo_generated_black_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/[A-Za-z0-9._-]+(\?v=[0-9]+)?$')
    );
end
$media_hgi_rollback$;

create or replace function public.update_my_dealer_logo_assets(
  p_dealer_id uuid,
  p_logo_url text,
  p_logo_source_url text,
  p_logo_light_url text,
  p_logo_black_url text
)
returns public.dealers
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_dealer public.dealers;
  v_headers text := nullif(current_setting('request.headers', true), '');
  v_host text;
  v_pattern text;
  v_url text;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.dealer_users
    where dealer_users.user_id = v_user_id
      and dealer_users.dealer_id = p_dealer_id
      and dealer_users.role = 'dealer_admin'
  ) then
    raise exception 'Dealer Admin access is required.' using errcode = '42501';
  end if;

  if v_headers is null then
    raise exception 'Dealer logo storage host is not available.' using errcode = '42501';
  end if;
  v_host := lower(split_part(coalesce(v_headers::json->>'host', ''), ':', 1));
  if v_host !~ '^[a-z0-9-]+\.supabase\.co$' then
    raise exception 'Dealer logo storage host is not available.' using errcode = '42501';
  end if;
  v_pattern := '^https://'
    || replace(v_host, '.', '\.')
    || '/storage/v1/object/public/dealer-logos/'
    || p_dealer_id::text
    || '/logo(-light|-black|-source)?\.(png|jpg|jpeg|webp)(\?v=[0-9]+)?$';
  foreach v_url in array array[p_logo_url, p_logo_source_url, p_logo_light_url, p_logo_black_url]
  loop
    if nullif(btrim(v_url), '') is null then
      continue;
    end if;
    if lower(btrim(v_url)) !~ v_pattern then
      raise exception 'Logo URL must be a file in this dealer''s logo folder.' using errcode = '22023';
    end if;
  end loop;

  update public.dealers
  set logo_url = nullif(btrim(p_logo_url), ''),
      logo_source_url = nullif(btrim(p_logo_source_url), ''),
      logo_light_url = nullif(btrim(p_logo_light_url), ''),
      logo_black_url = nullif(btrim(p_logo_black_url), ''),
      updated_at = now()
  where id = p_dealer_id
  returning * into v_dealer;

  if v_dealer.id is null then
    raise exception 'Dealer record was not found.' using errcode = 'P0002';
  end if;
  return v_dealer;
end;
$$;

revoke all on function public.update_my_dealer_logo_assets(uuid, text, text, text, text) from public, anon;
grant execute on function public.update_my_dealer_logo_assets(uuid, text, text, text, text) to authenticated;

create or replace function public.update_my_dealer_secondary_logo_assets(
  p_dealer_id uuid,
  p_logo_secondary_url text,
  p_logo_secondary_source_url text,
  p_logo_secondary_light_url text,
  p_logo_secondary_black_url text
)
returns public.dealers
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_dealer public.dealers;
  v_headers text := nullif(current_setting('request.headers', true), '');
  v_host text;
  v_pattern text;
  v_url text;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.dealer_users
    where dealer_users.user_id = v_user_id
      and dealer_users.dealer_id = p_dealer_id
      and dealer_users.role = 'dealer_admin'
  ) then
    raise exception 'Dealer Admin access is required.' using errcode = '42501';
  end if;
  if v_headers is null then
    raise exception 'Dealer logo storage host is not available.' using errcode = '42501';
  end if;
  v_host := lower(split_part(coalesce(v_headers::json->>'host', ''), ':', 1));
  if v_host !~ '^[a-z0-9-]+\.supabase\.co$' then
    raise exception 'Dealer logo storage host is not available.' using errcode = '42501';
  end if;
  v_pattern := '^https://'
    || replace(v_host, '.', '\.')
    || '/storage/v1/object/public/dealer-logos/'
    || p_dealer_id::text
    || '/logo-secondary(-light|-black|-source)?\.(png|jpg|jpeg|webp)(\?v=[0-9]+)?$';
  foreach v_url in array array[p_logo_secondary_url, p_logo_secondary_source_url, p_logo_secondary_light_url, p_logo_secondary_black_url]
  loop
    if nullif(btrim(v_url), '') is null then
      continue;
    end if;
    if lower(btrim(v_url)) !~ v_pattern then
      raise exception 'Second logo URL must be a file in this dealer''s logo folder.' using errcode = '22023';
    end if;
  end loop;

  update public.dealers
  set logo_secondary_url = nullif(btrim(p_logo_secondary_url), ''),
      logo_secondary_source_url = nullif(btrim(p_logo_secondary_source_url), ''),
      logo_secondary_light_url = nullif(btrim(p_logo_secondary_light_url), ''),
      logo_secondary_black_url = nullif(btrim(p_logo_secondary_black_url), ''),
      updated_at = now()
  where id = p_dealer_id
  returning * into v_dealer;

  if v_dealer.id is null then
    raise exception 'Dealer record was not found.' using errcode = 'P0002';
  end if;
  return v_dealer;
end;
$$;

revoke all on function public.update_my_dealer_secondary_logo_assets(uuid, text, text, text, text) from public, anon;
grant execute on function public.update_my_dealer_secondary_logo_assets(uuid, text, text, text, text) to authenticated;

commit;
