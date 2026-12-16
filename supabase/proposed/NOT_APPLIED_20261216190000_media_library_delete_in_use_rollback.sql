-- NOT APPLIED. Recovery only.
-- Run this file by name on HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only if
-- NOT_APPLIED_20261216190000_media_library_delete_in_use.sql was applied and
-- must be undone. Do not run supabase db push.
--
-- This puts the previous deletion guard back: a library file that is still
-- referenced cannot be deleted or replaced, including by a direct storage request.
-- It does not restore image URLs that were already cleared, and it does not
-- restore a file that was already removed from storage.
-- Finish or retry any storage_pending library row before running this, or that
-- row will become a normal library row again while its file may already be gone.

begin;

create or replace function public.media_library_lock_references(p_urls text[])
returns void
language plpgsql
security definer
set search_path = ''
set row_security = off
as $$
declare
  v_name text;
begin
  for v_name in
    select distinct public.media_library_object_name(u.url)
    from pg_catalog.unnest(coalesce(p_urls, array[]::text[])) as u(url)
    where public.media_library_object_name(u.url) is not null
    order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext('hgi-media-library'),
      pg_catalog.hashtext(v_name)
    );
    if not exists (
      select 1
      from storage.objects as object
      where object.bucket_id = 'dealer-logos'
        and pg_catalog.lower(object.name) = v_name
    ) then
      raise exception 'That library image is no longer available.'
        using errcode = '42501';
    end if;
  end loop;
end;
$$;

revoke all on function public.media_library_lock_references(text[]) from public;

create or replace function public.media_library_guard_storage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.bucket_id is distinct from 'dealer-logos'
     or not public.media_library_is_library_name(old.name) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('hgi-media-library'),
    pg_catalog.hashtext(pg_catalog.lower(old.name))
  );

  if tg_op = 'UPDATE' and (
    new.bucket_id is distinct from old.bucket_id
    or pg_catalog.lower(new.name) is distinct from pg_catalog.lower(old.name)
  ) then
    raise exception 'A library image cannot be moved or renamed.'
      using errcode = '42501';
  end if;

  if public.media_library_object_in_use(old.name) then
    raise exception 'This library image is in use and cannot be deleted or replaced.'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.media_library_guard_storage() from public;
grant execute on function public.media_library_guard_storage() to authenticated, service_role, anon;

create or replace function public.media_library_guard_reference()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_urls text[] := array[]::text[];
begin
  if tg_table_name = 'dealers' then
    v_urls := array[
      new.logo_url, new.logo_source_url, new.logo_light_url, new.logo_black_url,
      new.logo_generated_light_url, new.logo_generated_black_url,
      new.logo_secondary_url, new.logo_secondary_source_url, new.logo_secondary_light_url, new.logo_secondary_black_url,
      new.logo_secondary_generated_light_url, new.logo_secondary_generated_black_url
    ];
  elsif tg_table_name = 'home_guard_settings' then
    v_urls := array[
      new.logo_url, new.logo_source_url, new.logo_light_url, new.logo_black_url,
      new.logo_generated_light_url, new.logo_generated_black_url
    ];
  elsif tg_table_name = 'marketing_banner_templates' then
    v_urls := array[new.library_image_url];
  end if;
  perform public.media_library_lock_references(v_urls);
  return new;
end;
$$;

revoke all on function public.media_library_guard_reference() from public;
grant execute on function public.media_library_guard_reference() to authenticated, service_role;

drop policy if exists "In-use library images cannot be removed" on storage.objects;
create policy "In-use library images cannot be removed"
on storage.objects
as restrictive
for delete
to authenticated, service_role
using (
  bucket_id is distinct from 'dealer-logos'
  or not public.media_library_is_library_name(name)
  or not public.media_library_object_in_use(name)
);

drop policy if exists "In-use library images cannot be replaced" on storage.objects;
create policy "In-use library images cannot be replaced"
on storage.objects
as restrictive
for update
to authenticated, service_role
using (
  bucket_id is distinct from 'dealer-logos'
  or not public.media_library_is_library_name(name)
  or not public.media_library_object_in_use(name)
)
with check (
  bucket_id is distinct from 'dealer-logos'
  or not public.media_library_is_library_name(name)
  or not public.media_library_object_in_use(name)
);

drop trigger if exists media_assets_protect_status on public.media_assets;

drop function if exists public.prepare_media_library_delete(uuid);
drop function if exists public.finish_media_library_delete(uuid);
drop function if exists public.media_library_assert_can_delete(text, uuid);
drop function if exists public.media_library_unsafe_reference(text);
drop function if exists public.media_library_clear_references(text);
drop function if exists public.media_library_places(text);
drop function if exists public.media_library_logo_fields();
drop function if exists public.media_library_object_locked(text);
drop function if exists public.media_library_column_exists(text, text);
drop function if exists public.media_assets_protect_status();
drop function if exists public.media_library_delete_nonce_active();
drop table if exists public.media_library_delete_nonces;

alter table public.media_assets drop constraint if exists media_assets_status_check;
alter table public.media_assets drop column if exists status;

commit;
