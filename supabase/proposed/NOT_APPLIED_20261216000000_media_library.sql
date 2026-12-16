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
