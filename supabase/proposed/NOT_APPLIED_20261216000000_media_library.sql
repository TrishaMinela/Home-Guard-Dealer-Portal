-- NOT APPLIED. Needs Trisha's approval.
-- Apply this one file by name on HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only.
-- Do not run supabase db push.
--
-- Media Library metadata, plus permission to reference an existing dealer-logos file
-- from a logo field or a banner instead of copying it.
--
-- It does not copy, move, rename, or delete any storage object.
-- It does not update or delete any dealer, banner, or settings row.
-- Existing logo and banner URLs keep working before and after this file.
-- Until it is applied, the Portal still lists those existing images from the
-- columns that already point at them. New library-only display names, dealer-admin
-- uploads into dealer-logos/{dealer}/library/, and banner references to a library
-- file wait for this file. Home Guard admins can already upload into dealer-logos
-- with the current logo policy.
--
-- SVG stays excluded. dealer-logos allows PNG, JPEG, and WebP only, and the Portal
-- does not sanitize SVG.
--
-- A library file that is referenced by a logo, main HGI branding, or a banner cannot
-- be deleted, overwritten, or renamed. The check is a trigger plus restrictive storage
-- policies, so it applies to a direct storage request, not only the Portal screen.
-- Existing logo files outside library/ are unchanged.
--
-- Rollback: NOT_APPLIED_20261216000000_media_library_rollback.sql

begin;

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  bucket text not null default 'dealer-logos' check (bucket = 'dealer-logos'),
  object_path text not null,
  public_url text,
  display_name text not null,
  filename text not null,
  category text not null check (category in ('logo', 'banner', 'other')),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  byte_size integer check (byte_size is null or byte_size between 1 and 5242880),
  width integer check (width is null or width between 1 and 8000),
  height integer check (height is null or height between 1 and 8000),
  owner_kind text not null check (owner_kind in ('hgi', 'dealer')),
  -- RESTRICT, like leads, CRM, and webhook rows: deleting a dealership must not silently
  -- drop the record of files that are still in storage. Clear these rows first.
  dealer_id uuid references public.dealers (id) on delete restrict,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint media_assets_bucket_path_key unique (bucket, object_path),
  constraint media_assets_display_name_length check (char_length(display_name) between 1 and 160),
  constraint media_assets_filename_length check (char_length(filename) between 1 and 240),
  constraint media_assets_path_check check (
    (
      owner_kind = 'hgi'
      and dealer_id is null
      and object_path ~ '^main-hgi/library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp)$'
    )
    or (
      owner_kind = 'dealer'
      and dealer_id is not null
      and object_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp)$'
      and object_path like dealer_id::text || '/library/%'
    )
  )
);

comment on table public.media_assets is
  'Optional names and categories for Media Library uploads under dealer-logos/{owner}/library/. Existing logos and banners stay in their current columns and are not copied here.';

create index media_assets_dealer_id_idx on public.media_assets (dealer_id) where dealer_id is not null;

create or replace function public.media_assets_touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.media_assets_touch_updated_at() from public, anon, authenticated;

drop trigger if exists media_assets_touch_updated_at on public.media_assets;
create trigger media_assets_touch_updated_at
before update on public.media_assets
for each row
execute function public.media_assets_touch_updated_at();

alter table public.media_assets enable row level security;

revoke all on table public.media_assets from public, anon, authenticated;
grant select, insert, update, delete on table public.media_assets to authenticated;

create policy "Super Admins read the media library"
on public.media_assets
for select
to authenticated
using (((select public.is_home_guard_admin()) and (select public.is_billing_access_manager())));

create policy "Dealer Admins read their own media library"
on public.media_assets
for select
to authenticated
using (dealer_id is not null and public.is_active_dealer_admin(dealer_id));

create policy "Super Admins add media library files"
on public.media_assets
for insert
to authenticated
with check (((select public.is_home_guard_admin()) and (select public.is_billing_access_manager())));

create policy "Dealer Admins add their own media library files"
on public.media_assets
for insert
to authenticated
with check (owner_kind = 'dealer' and dealer_id is not null and public.is_active_dealer_admin(dealer_id));

create policy "Super Admins update the media library"
on public.media_assets
for update
to authenticated
using (((select public.is_home_guard_admin()) and (select public.is_billing_access_manager())))
with check (((select public.is_home_guard_admin()) and (select public.is_billing_access_manager())));

create policy "Dealer Admins update their own media library"
on public.media_assets
for update
to authenticated
using (dealer_id is not null and public.is_active_dealer_admin(dealer_id))
with check (owner_kind = 'dealer' and dealer_id is not null and public.is_active_dealer_admin(dealer_id));

create policy "Super Admins delete media library rows"
on public.media_assets
for delete
to authenticated
using (((select public.is_home_guard_admin()) and (select public.is_billing_access_manager())));

create policy "Dealer Admins delete their own media library rows"
on public.media_assets
for delete
to authenticated
using (dealer_id is not null and public.is_active_dealer_admin(dealer_id));

-- Dealer Admins may add files only inside their own library folder.
-- The existing logo policies (logo.png and the other fixed names) are unchanged.
create policy "Dealer admins can upload their own library images"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'dealer-logos'
  and array_length(storage.foldername(name), 1) = 2
  and (storage.foldername(name))[2] = 'library'
  and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|webp)$'
  and public.is_active_dealer_admin(
    case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(name))[1])::uuid
      else null
    end
  )
);

create policy "Dealer admins can replace their own library images"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'dealer-logos'
  and array_length(storage.foldername(name), 1) = 2
  and (storage.foldername(name))[2] = 'library'
  and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|webp)$'
  and public.is_active_dealer_admin(
    case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(name))[1])::uuid
      else null
    end
  )
)
with check (
  bucket_id = 'dealer-logos'
  and array_length(storage.foldername(name), 1) = 2
  and (storage.foldername(name))[2] = 'library'
  and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|webp)$'
  and public.is_active_dealer_admin(
    case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(name))[1])::uuid
      else null
    end
  )
);

create policy "Dealer admins can delete their own library images"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'dealer-logos'
  and array_length(storage.foldername(name), 1) = 2
  and (storage.foldername(name))[2] = 'library'
  and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|webp)$'
  and public.is_active_dealer_admin(
    case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(name))[1])::uuid
      else null
    end
  )
);

-- A Dealer Admin may also point a logo column at a library file in their own folder.
-- Each function keeps the filenames it accepts today (read from the live functions on
-- HGI Portal Dev on December 16, 2026). Logo 1 does not gain Logo 2 names, and Logo 2
-- does not gain Logo 1 names. Another dealership's folder is still rejected.
-- Same callers, same columns, same empty-string-clears behavior.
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
    || '/(logo(-light|-black|-source)?|library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(png|jpg|jpeg|webp)(\?v=[0-9]+)?$';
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
    || '/(logo-secondary(-light|-black|-source)?|library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(png|jpg|jpeg|webp)(\?v=[0-9]+)?$';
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

-- Optional banner reference. The private template file is left in place.
-- Skipped when the banner table is not installed yet.
do $media_banners$
begin
  if to_regclass('public.marketing_banner_templates') is null then
    return;
  end if;
  alter table public.marketing_banner_templates
    add column if not exists library_image_url text;
  comment on column public.marketing_banner_templates.library_image_url is
    'Public dealer-logos URL used instead of image_path. Null keeps the private template file. The file is not copied.';
  alter table public.marketing_banner_templates
    drop constraint if exists marketing_banner_library_image_url_check;
  alter table public.marketing_banner_templates
    add constraint marketing_banner_library_image_url_check check (
      library_image_url is null
      or (
        library_image_url !~ '\.\.'
        and library_image_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/(main-hgi|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[A-Za-z0-9._/-]+\.(png|jpe?g|webp)(\?v=[0-9]+)?$'
      )
    );
  grant update (library_image_url) on table public.marketing_banner_templates to authenticated;
end
$media_banners$;

-- MEDIA_LIBRARY_GUARD_BEGIN
-- Server-side protection for library/ files only. Canonical logo.png files are not covered
-- here; replacing those is the existing logo upload behavior.

create or replace function public.media_library_is_library_name(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.lower(coalesce(p_name, '')) ~ '^(main-hgi|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp)$';
$$;

create or replace function public.media_library_object_name(p_url text)
returns text
language sql
immutable
set search_path = ''
as $$
  select (pg_catalog.regexp_match(
    pg_catalog.lower(pg_catalog.btrim(coalesce(p_url, ''))),
    '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/((?:main-hgi|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpe?g|webp))(?:\?v=[0-9]+)?$'
  ))[1];
$$;

-- Locks one library object at a time, in path order, so a delete and a placement save cannot pass each other.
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

create or replace function public.media_library_object_in_use(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
set row_security = off
as $$
declare
  v_name text := pg_catalog.lower(coalesce(p_name, ''));
  v_banner boolean := false;
begin
  if v_name = '' or not public.media_library_is_library_name(v_name) then
    return false;
  end if;
  if exists (
    select 1
    from public.dealers as dealer
    where public.media_library_object_name(dealer.logo_url) = v_name
       or public.media_library_object_name(dealer.logo_source_url) = v_name
       or public.media_library_object_name(dealer.logo_light_url) = v_name
       or public.media_library_object_name(dealer.logo_black_url) = v_name
       or public.media_library_object_name(dealer.logo_generated_light_url) = v_name
       or public.media_library_object_name(dealer.logo_generated_black_url) = v_name
       or public.media_library_object_name(dealer.logo_secondary_url) = v_name
       or public.media_library_object_name(dealer.logo_secondary_source_url) = v_name
       or public.media_library_object_name(dealer.logo_secondary_light_url) = v_name
       or public.media_library_object_name(dealer.logo_secondary_black_url) = v_name
       or public.media_library_object_name(dealer.logo_secondary_generated_light_url) = v_name
       or public.media_library_object_name(dealer.logo_secondary_generated_black_url) = v_name
  ) then
    return true;
  end if;
  if to_regclass('public.home_guard_settings') is not null and exists (
    select 1
    from public.home_guard_settings as settings
    where public.media_library_object_name(settings.logo_url) = v_name
       or public.media_library_object_name(settings.logo_source_url) = v_name
       or public.media_library_object_name(settings.logo_light_url) = v_name
       or public.media_library_object_name(settings.logo_black_url) = v_name
       or public.media_library_object_name(settings.logo_generated_light_url) = v_name
       or public.media_library_object_name(settings.logo_generated_black_url) = v_name
  ) then
    return true;
  end if;
  if to_regclass('public.marketing_banner_templates') is not null
     and exists (
       select 1
       from pg_catalog.pg_attribute as attribute
       join pg_catalog.pg_class as relation on relation.oid = attribute.attrelid
       join pg_catalog.pg_namespace as namespace on namespace.oid = relation.relnamespace
       where namespace.nspname = 'public'
         and relation.relname = 'marketing_banner_templates'
         and attribute.attname = 'library_image_url'
         and attribute.attisdropped = false
     )
  then
    execute 'select exists (select 1 from public.marketing_banner_templates where public.media_library_object_name(library_image_url) = $1)'
      into v_banner
      using v_name;
    if v_banner then
      return true;
    end if;
  end if;
  return false;
end;
$$;

revoke all on function public.media_library_object_in_use(text) from public, anon;
grant execute on function public.media_library_object_in_use(text) to authenticated, service_role;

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

drop trigger if exists media_library_guard_storage on storage.objects;
create trigger media_library_guard_storage
before update or delete on storage.objects
for each row
execute function public.media_library_guard_storage();

-- These policies are restrictive, so a broader Home Guard admin policy cannot override them.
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

do $media_guard_triggers$
begin
  if to_regclass('public.dealers') is not null then
    drop trigger if exists media_library_guard_dealer_references on public.dealers;
    create trigger media_library_guard_dealer_references
    before insert or update on public.dealers
    for each row
    execute function public.media_library_guard_reference();
  end if;
  if to_regclass('public.home_guard_settings') is not null then
    drop trigger if exists media_library_guard_hgi_references on public.home_guard_settings;
    create trigger media_library_guard_hgi_references
    before insert or update on public.home_guard_settings
    for each row
    execute function public.media_library_guard_reference();
  end if;
  if to_regclass('public.marketing_banner_templates') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public'
         and table_name = 'marketing_banner_templates'
         and column_name = 'library_image_url'
     )
  then
    drop trigger if exists media_library_guard_banner_references on public.marketing_banner_templates;
    create trigger media_library_guard_banner_references
    before insert or update on public.marketing_banner_templates
    for each row
    execute function public.media_library_guard_reference();
  end if;
end
$media_guard_triggers$;
-- MEDIA_LIBRARY_GUARD_END

-- home_guard_settings_logo_files_check is installed on HGI Portal Dev. The first alternative
-- below is that live check. The library/ alternative is the only addition. If the check is
-- absent, this block does nothing and does not create it.
do $media_hgi$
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
      (logo_url is null or logo_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/([A-Za-z0-9._-]+|library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp))(\?v=[0-9]+)?$')
      and (logo_light_url is null or logo_light_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/([A-Za-z0-9._-]+|library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp))(\?v=[0-9]+)?$')
      and (logo_source_url is null or logo_source_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/([A-Za-z0-9._-]+|library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp))(\?v=[0-9]+)?$')
      and (logo_black_url is null or logo_black_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/([A-Za-z0-9._-]+|library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp))(\?v=[0-9]+)?$')
      and (logo_generated_light_url is null or logo_generated_light_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/([A-Za-z0-9._-]+|library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp))(\?v=[0-9]+)?$')
      and (logo_generated_black_url is null or logo_generated_black_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/dealer-logos/main-hgi/([A-Za-z0-9._-]+|library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp))(\?v=[0-9]+)?$')
    );
end
$media_hgi$;

commit;
