-- NOT APPLIED. Needs Trisha's approval.
-- Apply this one file by name on HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only,
-- AFTER the Portal build that calls prepare_media_library_delete is deployed.
-- Do not run supabase db push. Do not reapply NOT_APPLIED_20261216000000_media_library.sql.
-- Do not run this against project bslpxnbyndvdrarhwwac.
--
-- The media library table, deletion guard, and storage policies are already live.
-- This file adapts that guard. It does not drop it.
--
-- What it changes:
--   * An authorized person can delete a Media Library upload even when a logo,
--     the Main HGI Branding Studio, or a marketing banner still uses it.
--   * The delete is one database transaction: mark the file as deleting, clear
--     only the image URL fields that point at it, then mark it storage_pending.
--   * Colors, text, banner rows, dealer rows, and placement settings stay.
--   * The stored file is removed only after that commit, by the Portal server.
--     If that removal fails, the row stays as a tombstone and the delete can be
--     retried. Published pages no longer point at the file.
--   * A direct storage delete of a file that is still referenced is still refused.
--   * A file that is being deleted cannot be chosen for a new placement.
--   * Dealer Admins can delete only their own dealership's library uploads, and
--     only when every placement is one they are allowed to change. Shared images
--     and Home Guard images require a Super Admin.
--
-- Rollback: NOT_APPLIED_20261216190000_media_library_delete_in_use_rollback.sql
-- Rollback does not put cleared image URLs or deleted files back.

begin;

do $media_delete_precheck$
begin
  if to_regclass('public.media_assets') is null
     or to_regprocedure('public.media_library_is_library_name(text)') is null
     or to_regprocedure('public.media_library_object_in_use(text)') is null
     or to_regprocedure('public.media_library_guard_storage()') is null
     or to_regprocedure('public.media_library_guard_reference()') is null then
    raise exception 'The media library table and deletion guard must already be installed. Do not reapply the original media library file.';
  end if;
end
$media_delete_precheck$;

alter table public.media_assets add column if not exists status text;
update public.media_assets set status = 'active' where status is null;
alter table public.media_assets alter column status set default 'active';
alter table public.media_assets alter column status set not null;
alter table public.media_assets drop constraint if exists media_assets_status_check;
alter table public.media_assets
  add constraint media_assets_status_check
  check (status in ('active', 'deleting', 'storage_pending'));

comment on column public.media_assets.status is
  'active: can be assigned. deleting: a delete is in progress. storage_pending: placements are cleared and the stored file still needs to be removed.';

create table if not exists public.media_library_delete_nonces (
  nonce uuid primary key,
  created_at timestamptz not null default pg_catalog.now()
);

comment on table public.media_library_delete_nonces is
  'One-time proof that the current transaction is the Media Library delete. Callers cannot insert rows.';

alter table public.media_library_delete_nonces enable row level security;
revoke all on table public.media_library_delete_nonces from public, anon, authenticated;

create or replace function public.media_library_delete_nonce_active()
returns boolean
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.media_library_delete_nonces as nonce
    where nonce.nonce::text = nullif(pg_catalog.current_setting('hgi.media_library_nonce', true), ''::text)
  );
$$;

revoke all on function public.media_library_delete_nonce_active() from public, anon, authenticated;

create or replace function public.media_library_column_exists(p_table text, p_column text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from pg_catalog.pg_attribute as attribute
    join pg_catalog.pg_class as relation on relation.oid = attribute.attrelid
    join pg_catalog.pg_namespace as namespace on namespace.oid = relation.relnamespace
    where namespace.nspname = 'public'
      and relation.relname = p_table
      and attribute.attname = p_column
      and attribute.attnum > 0
      and attribute.attisdropped = false
  );
$$;

revoke all on function public.media_library_column_exists(text, text) from public, anon, authenticated;

-- Image URL columns only. Widths, colors, choices, and website links are not in this list.
create or replace function public.media_library_logo_fields()
returns table (column_name text, dealer_label text, hgi_label text)
language sql
immutable
set search_path = ''
as $$
  select *
  from (
    values
      ('logo_url', 'Logo 1 (header and hero)', 'Main HGI Branding Studio · Logo 1 (header and hero)'),
      ('logo_source_url', 'Logo 1 original file', 'Main HGI Branding Studio · Logo 1 original file'),
      ('logo_light_url', 'Logo 1 white', 'Main HGI Branding Studio · Logo 1 white'),
      ('logo_black_url', 'Logo 1 black', 'Main HGI Branding Studio · Logo 1 black'),
      ('logo_generated_light_url', 'Logo 1 generated white', 'Main HGI Branding Studio · Logo 1 generated white'),
      ('logo_generated_black_url', 'Logo 1 generated black', 'Main HGI Branding Studio · Logo 1 generated black'),
      ('logo_secondary_url', 'Logo 2 (header and hero)', null),
      ('logo_secondary_source_url', 'Logo 2 original file', null),
      ('logo_secondary_light_url', 'Logo 2 white', null),
      ('logo_secondary_black_url', 'Logo 2 black', null),
      ('logo_secondary_generated_light_url', 'Logo 2 generated white', null),
      ('logo_secondary_generated_black_url', 'Logo 2 generated black', null)
  ) as field(column_name, dealer_label, hgi_label);
$$;

revoke all on function public.media_library_logo_fields() from public, anon, authenticated;

create or replace function public.media_library_object_locked(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.media_assets as asset
    where asset.bucket = 'dealer-logos'
      and pg_catalog.lower(asset.object_path) = pg_catalog.lower(coalesce(p_name, ''::text))
      and asset.status is distinct from 'active'
  );
$$;

revoke all on function public.media_library_object_locked(text) from public, anon;
grant execute on function public.media_library_object_locked(text) to authenticated, service_role;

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
    if public.media_library_object_locked(v_name) then
      raise exception 'That library image is being deleted and cannot be assigned.'
        using errcode = '42501';
    end if;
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

  -- Placements must be cleared first. A direct storage delete cannot skip that.
  if tg_op = 'DELETE' and public.media_library_object_in_use(old.name) then
    raise exception 'This library image is in use and cannot be deleted until every placement is cleared.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and (
    public.media_library_object_in_use(old.name)
    or public.media_library_object_locked(old.name)
  ) then
    raise exception 'This library image is in use and cannot be replaced.'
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
  or (
    not public.media_library_object_in_use(name)
    and not public.media_library_object_locked(name)
  )
)
with check (
  bucket_id is distinct from 'dealer-logos'
  or not public.media_library_is_library_name(name)
  or (
    not public.media_library_object_in_use(name)
    and not public.media_library_object_locked(name)
  )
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
  -- The sanctioned delete nulls image fields. It already holds the lock, and it
  -- does not write a new image URL. Skip the extra locks only for that proof.
  if public.media_library_delete_nonce_active() then
    return new;
  end if;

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

create or replace function public.media_library_places(p_name text)
returns table (source text, kind text, dealer_id uuid, place text)
language plpgsql
stable
security definer
set search_path = ''
set row_security = off
as $$
declare
  v_name text := pg_catalog.lower(coalesce(p_name, ''::text));
  v_column text;
  v_dealer_label text;
  v_hgi_label text;
begin
  if v_name = '' or not public.media_library_is_library_name(v_name) then
    return;
  end if;

  for v_column, v_dealer_label, v_hgi_label in
    select field.column_name, field.dealer_label, field.hgi_label
    from public.media_library_logo_fields() as field
  loop
    if public.media_library_column_exists('dealers', v_column) then
      return query execute format(
        'select %L::text, %L::text, dealer.id, (%L || '' · '' || coalesce(nullif(pg_catalog.btrim(dealer.company_name), ''''::text), ''Dealership''))::text from public.dealers as dealer where public.media_library_object_name(dealer.%I) = $1',
        'dealer', 'logo', v_dealer_label, v_column
      ) using v_name;
    end if;
    if v_hgi_label is not null and to_regclass('public.home_guard_settings') is not null
       and public.media_library_column_exists('home_guard_settings', v_column) then
      return query execute format(
        'select %L::text, %L::text, null::uuid, %L::text from public.home_guard_settings as settings where public.media_library_object_name(settings.%I) = $1',
        'hgi', 'logo', v_hgi_label, v_column
      ) using v_name;
    end if;
  end loop;

  if to_regclass('public.marketing_banner_templates') is not null
     and public.media_library_column_exists('marketing_banner_templates', 'library_image_url') then
    return query execute
      'select ''banner''::text, ''banner''::text, null::uuid, (''Banner '' || slot::text || '' · '' || coalesce(nullif(pg_catalog.btrim(headline), ''''::text), ''Banner '' || slot::text) || '' · Home Guard Industries'')::text from public.marketing_banner_templates where public.media_library_object_name(library_image_url) = $1 order by slot'
      using v_name;
  end if;
end;
$$;

revoke all on function public.media_library_places(text) from public, anon, authenticated;

create or replace function public.media_library_clear_references(p_name text)
returns void
language plpgsql
security definer
set search_path = ''
set row_security = off
as $$
declare
  v_name text := pg_catalog.lower(coalesce(p_name, ''::text));
  v_column text;
  v_flag text;
  v_extra text;
  v_touch text;
begin
  for v_column in
    select field.column_name from public.media_library_logo_fields() as field
  loop
    v_flag := pg_catalog.regexp_replace(v_column, '_url$', '_usable');
    if public.media_library_column_exists('dealers', v_column) then
      v_extra := '';
      if v_column like '%generated%_url' and public.media_library_column_exists('dealers', v_flag) then
        v_extra := pg_catalog.format(', %I = null', v_flag);
      end if;
      v_touch := '';
      if public.media_library_column_exists('dealers', 'updated_at') then
        v_touch := ', updated_at = pg_catalog.now()';
      end if;
      execute pg_catalog.format(
        'update public.dealers set %I = null%s%s where public.media_library_object_name(%I) = $1',
        v_column, v_extra, v_touch, v_column
      ) using v_name;
    end if;

    if to_regclass('public.home_guard_settings') is not null
       and public.media_library_column_exists('home_guard_settings', v_column) then
      v_extra := '';
      if v_column like '%generated%_url' and public.media_library_column_exists('home_guard_settings', v_flag) then
        v_extra := pg_catalog.format(', %I = null', v_flag);
      end if;
      v_touch := '';
      if public.media_library_column_exists('home_guard_settings', 'updated_at') then
        v_touch := ', updated_at = pg_catalog.now()';
      end if;
      execute pg_catalog.format(
        'update public.home_guard_settings set %I = null%s%s where public.media_library_object_name(%I) = $1',
        v_column, v_extra, v_touch, v_column
      ) using v_name;
    end if;
  end loop;

  if to_regclass('public.marketing_banner_templates') is not null
     and public.media_library_column_exists('marketing_banner_templates', 'library_image_url') then
    execute 'update public.marketing_banner_templates set library_image_url = null where public.media_library_object_name(library_image_url) = $1'
      using v_name;
  end if;
end;
$$;

revoke all on function public.media_library_clear_references(text) from public, anon, authenticated;

create or replace function public.media_library_unsafe_reference(p_name text)
returns text
language plpgsql
stable
security definer
set search_path = ''
set row_security = off
as $$
declare
  v_name text := pg_catalog.lower(coalesce(p_name, ''::text));
  v_found boolean := false;
begin
  if v_name = '' then
    return null;
  end if;

  if public.media_library_column_exists('dealers', 'door_builder_appearance') then
    execute 'select exists (select 1 from public.dealers where pg_catalog.lower(door_builder_appearance::text) like ''%'' || $1 || ''%'')'
      into v_found using v_name;
    if v_found then
      return 'This image is saved inside branding settings this delete cannot change safely. Nothing was changed.';
    end if;
  end if;

  if to_regclass('public.home_guard_settings') is not null
     and public.media_library_column_exists('home_guard_settings', 'door_builder_appearance') then
    execute 'select exists (select 1 from public.home_guard_settings where pg_catalog.lower(door_builder_appearance::text) like ''%'' || $1 || ''%'')'
      into v_found using v_name;
    if v_found then
      return 'This image is saved inside Main HGI branding settings this delete cannot change safely. Nothing was changed.';
    end if;
  end if;

  if public.media_library_column_exists('dealers', 'logo_website_url')
     or public.media_library_column_exists('dealers', 'logo_secondary_website_url') then
    execute
      'select exists (select 1 from public.dealers where '
      || case when public.media_library_column_exists('dealers', 'logo_website_url')
           then 'pg_catalog.lower(coalesce(logo_website_url, ''''::text)) like ''%'' || $1 || ''%'''
           else 'false' end
      || ' or '
      || case when public.media_library_column_exists('dealers', 'logo_secondary_website_url')
           then 'pg_catalog.lower(coalesce(logo_secondary_website_url, ''''::text)) like ''%'' || $1 || ''%'''
           else 'false' end
      || ')'
      into v_found using v_name;
    if v_found then
      return 'This image is saved in a logo website link this delete will not change. Nothing was changed.';
    end if;
  end if;

  if to_regclass('public.marketing_banner_templates') is not null
     and public.media_library_column_exists('marketing_banner_templates', 'placement') then
    execute 'select exists (select 1 from public.marketing_banner_templates where pg_catalog.lower(placement::text) like ''%'' || $1 || ''%'' or pg_catalog.lower(coalesce(image_path, ''''::text)) like ''%'' || $1 || ''%'')'
      into v_found using v_name;
    if v_found then
      return 'This image is saved inside a banner layout this delete cannot change safely. Nothing was changed.';
    end if;
  end if;

  return null;
end;
$$;

revoke all on function public.media_library_unsafe_reference(text) from public, anon, authenticated;

create or replace function public.media_library_assert_can_delete(p_owner_kind text, p_dealer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
set row_security = off
as $$
declare
  v_user uuid := auth.uid();
  v_super boolean;
begin
  if v_user is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  v_super := coalesce(public.is_home_guard_admin(), false)
    and coalesce(public.is_billing_access_manager(), false);

  if p_owner_kind = 'hgi' or p_dealer_id is null then
    if not v_super then
      raise exception 'Only a Super Admin can delete a Home Guard library image. Nothing was changed.'
        using errcode = '42501';
    end if;
    return;
  end if;

  if v_super or coalesce(public.is_active_dealer_admin(p_dealer_id), false) then
    return;
  end if;

  if coalesce(public.is_active_dealer_member(p_dealer_id), false) then
    raise exception 'Dealer Members cannot delete library images. Nothing was changed.'
      using errcode = '42501';
  end if;

  raise exception 'You can delete only your dealership''s library images. Nothing was changed.'
    using errcode = '42501';
end;
$$;

revoke all on function public.media_library_assert_can_delete(text, uuid) from public, anon, authenticated;

create or replace function public.prepare_media_library_delete(p_asset_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set row_security = off
as $$
declare
  v_asset public.media_assets%rowtype;
  v_name text;
  v_nonce uuid;
  v_unsafe text;
  v_super boolean;
  v_blocked text[] := array[]::text[];
  v_places jsonb := '[]'::jsonb;
  v_source text;
  v_dealer_id uuid;
  v_place text;
begin
  if p_asset_id is null then
    raise exception 'A library image is required. Nothing was changed.' using errcode = '22023';
  end if;

  select * into v_asset
  from public.media_assets
  where id = p_asset_id
  for update;

  if not found then
    raise exception 'That library image was not found.' using errcode = 'P0002';
  end if;

  if v_asset.bucket is distinct from 'dealer-logos'
     or not public.media_library_is_library_name(v_asset.object_path) then
    raise exception 'Only a Media Library upload can be deleted here. Built-in artwork and other files are left as they are.'
      using errcode = '42501';
  end if;

  if v_asset.owner_kind = 'dealer'
     and v_asset.object_path not like v_asset.dealer_id::text || '/library/%' then
    raise exception 'This library record does not match its dealership folder. Nothing was changed.'
      using errcode = '42501';
  end if;
  if v_asset.owner_kind = 'hgi' and v_asset.object_path not like 'main-hgi/library/%' then
    raise exception 'This library record does not match the Home Guard folder. Nothing was changed.'
      using errcode = '42501';
  end if;

  perform public.media_library_assert_can_delete(v_asset.owner_kind, v_asset.dealer_id);

  v_name := pg_catalog.lower(v_asset.object_path);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('hgi-media-library'),
    pg_catalog.hashtext(v_name)
  );

  v_nonce := pg_catalog.gen_random_uuid();
  insert into public.media_library_delete_nonces (nonce) values (v_nonce);
  perform pg_catalog.set_config('hgi.media_library_nonce', v_nonce::text, true);

  update public.media_assets
  set status = 'deleting'
  where id = v_asset.id;

  v_unsafe := public.media_library_unsafe_reference(v_name);
  if v_unsafe is not null then
    raise exception '%', v_unsafe using errcode = 'P0001';
  end if;

  v_super := coalesce(public.is_home_guard_admin(), false)
    and coalesce(public.is_billing_access_manager(), false);

  for v_source, v_dealer_id, v_place in
    select place.source, place.dealer_id, place.place
    from public.media_library_places(v_name) as place
  loop
    v_places := v_places || pg_catalog.jsonb_build_array(v_place);
    if v_source = 'dealer' then
      if not v_super and not coalesce(public.is_active_dealer_admin(v_dealer_id), false) then
        v_blocked := v_blocked || v_place;
      end if;
    elsif not v_super then
      v_blocked := v_blocked || v_place;
    end if;
  end loop;

  if coalesce(pg_catalog.array_length(v_blocked, 1), 0) > 0 then
    raise exception 'This image is also used in places you cannot change: %. A Super Admin has to delete it. Nothing was changed.',
      pg_catalog.array_to_string(v_blocked, '; ')
      using errcode = '42501';
  end if;

  perform public.media_library_clear_references(v_name);

  if public.media_library_object_in_use(v_name) then
    raise exception 'This image is still referenced somewhere this delete cannot update safely. Nothing was changed.'
      using errcode = 'P0001';
  end if;

  update public.media_assets
  set status = 'storage_pending'
  where id = v_asset.id;

  delete from public.media_library_delete_nonces where nonce = v_nonce;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'phase', 'storage_pending',
    'bucket', v_asset.bucket,
    'object_path', v_asset.object_path,
    'places', v_places
  );
end;
$$;

revoke all on function public.prepare_media_library_delete(uuid) from public, anon;
grant execute on function public.prepare_media_library_delete(uuid) to authenticated;

create or replace function public.finish_media_library_delete(p_asset_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
set row_security = off
as $$
declare
  v_asset public.media_assets%rowtype;
  v_name text;
begin
  if p_asset_id is null then
    raise exception 'A library image is required. Nothing was changed.' using errcode = '22023';
  end if;

  select * into v_asset
  from public.media_assets
  where id = p_asset_id
  for update;

  if not found then
    raise exception 'That library image was not found.' using errcode = 'P0002';
  end if;

  perform public.media_library_assert_can_delete(v_asset.owner_kind, v_asset.dealer_id);

  if v_asset.status is distinct from 'storage_pending' then
    raise exception 'This image is not waiting to be removed from storage. Nothing was changed.'
      using errcode = 'P0001';
  end if;

  v_name := pg_catalog.lower(v_asset.object_path);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('hgi-media-library'),
    pg_catalog.hashtext(v_name)
  );

  if public.media_library_object_in_use(v_name) then
    raise exception 'This image is still referenced somewhere this delete cannot update safely. Nothing was changed.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from storage.objects as object
    where object.bucket_id = 'dealer-logos'
      and pg_catalog.lower(object.name) = v_name
  ) then
    raise exception 'The stored file is still there. Nothing else was changed.'
      using errcode = 'P0001';
  end if;

  delete from public.media_assets where id = v_asset.id;

  return pg_catalog.jsonb_build_object('ok', true, 'phase', 'removed');
end;
$$;

revoke all on function public.finish_media_library_delete(uuid) from public, anon;
grant execute on function public.finish_media_library_delete(uuid) to authenticated;

create or replace function public.media_assets_protect_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.status is distinct from 'active' then
    raise exception 'Library image status can only be changed by the Media Library delete.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status
     and not public.media_library_delete_nonce_active() then
    raise exception 'Library image status can only be changed by the Media Library delete.'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    if public.media_library_object_in_use(old.object_path) then
      raise exception 'This image is still used. Delete it from the Media Library so every placement is cleared first.'
        using errcode = '42501';
    end if;
    if old.status = 'storage_pending' and exists (
      select 1
      from storage.objects as object
      where object.bucket_id = 'dealer-logos'
        and pg_catalog.lower(object.name) = pg_catalog.lower(old.object_path)
    ) then
      raise exception 'This image is waiting for the stored file to be removed. Delete it again from the Media Library.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  return new;
end;
$$;

revoke all on function public.media_assets_protect_status() from public, anon, authenticated;

drop trigger if exists media_assets_protect_status on public.media_assets;
create trigger media_assets_protect_status
before insert or update or delete on public.media_assets
for each row
execute function public.media_assets_protect_status();

commit;
