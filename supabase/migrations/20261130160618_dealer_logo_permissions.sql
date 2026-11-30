-- =============================================================================
-- APPLIED to HGI Portal Dev (udbcnpjtwhmjzpjjhoph) on November 30, 2026 at 11:06:18 AM EST.
-- Live schema_migrations version: 20261130160618
-- Source commit: 2491716
-- DO NOT REAPPLY. This version is already in the live migration history.
-- The rollback file is only for recovery:
-- supabase/proposed/NOT_APPLIED_20261130000000_dealer_logo_permissions_rollback.sql
-- =============================================================================
--
-- It does not update, insert, or delete any existing dealer, user, or lead rows.
-- Home Guard admins keep their existing logo delete policy.
-- The active-admin check below is inlined, so it does not depend on the inactive-dealer file.

-- A dealer admin may delete files only inside their own logo folder, and only
-- while that dealership is still active.
drop policy if exists "Dealer admins can delete their own dealer logo" on storage.objects;
create policy "Dealer admins can delete their own dealer logo"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'dealer-logos'
  and array_length(storage.foldername(name), 1) = 1
  and exists (
    select 1
    from public.dealer_users
    join public.dealers on dealers.id = dealer_users.dealer_id
    where dealer_users.user_id = (select auth.uid())
      and dealer_users.dealer_id::text = (storage.foldername(name))[1]
      and dealer_users.role = 'dealer_admin'
      and dealers.is_active is true
  )
);

-- Company profile may store a logo only from this dealership's own logo folder,
-- or clear it. The check matches update_my_dealer_logo_assets.
create or replace function public.update_my_dealer_profile(
  p_dealer_id uuid,
  p_company_name text,
  p_primary_contact_name text,
  p_email text,
  p_phone text,
  p_website text,
  p_address text,
  p_city text,
  p_state text,
  p_zip text,
  p_primary_color text,
  p_secondary_color text,
  p_logo_url text,
  p_logo_light_url text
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
  v_is_admin boolean := false;
  v_is_active boolean := false;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select true, dealers.is_active
    into v_is_admin, v_is_active
  from public.dealer_users
  join public.dealers on dealers.id = dealer_users.dealer_id
  where dealer_users.user_id = v_user_id
    and dealer_users.dealer_id = p_dealer_id
    and dealer_users.role = 'dealer_admin';

  if coalesce(v_is_admin, false) is not true then
    raise exception 'Dealer Admin access is required.' using errcode = '42501';
  end if;
  if coalesce(v_is_active, false) is not true then
    raise exception 'This dealership is unavailable.' using errcode = '42501';
  end if;

  if nullif(btrim(p_company_name), '') is null then
    raise exception 'Company name is required.' using errcode = '22023';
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
  foreach v_url in array array[p_logo_url, p_logo_light_url]
  loop
    if nullif(btrim(v_url), '') is null then
      continue;
    end if;
    if lower(btrim(v_url)) !~ v_pattern then
      raise exception 'Logo URL must be a file in this dealer''s logo folder.' using errcode = '22023';
    end if;
  end loop;

  update public.dealers
  set
    company_name = btrim(p_company_name),
    primary_contact_name = nullif(btrim(p_primary_contact_name), ''),
    email = nullif(btrim(p_email), ''),
    phone = nullif(btrim(p_phone), ''),
    website = nullif(btrim(p_website), ''),
    address = nullif(btrim(p_address), ''),
    city = nullif(btrim(p_city), ''),
    state = nullif(btrim(p_state), ''),
    zip = nullif(btrim(p_zip), ''),
    primary_color = nullif(btrim(p_primary_color), ''),
    secondary_color = nullif(btrim(p_secondary_color), ''),
    logo_url = nullif(btrim(p_logo_url), ''),
    logo_light_url = nullif(btrim(p_logo_light_url), ''),
    updated_at = now()
  where id = p_dealer_id
  returning * into v_dealer;

  if v_dealer.id is null then
    raise exception 'Dealer record was not found.' using errcode = 'P0002';
  end if;

  return v_dealer;
end;
$$;

revoke all on function public.update_my_dealer_profile(
  uuid, text, text, text, text, text, text, text, text, text, text, text, text, text
) from public, anon;
grant execute on function public.update_my_dealer_profile(
  uuid, text, text, text, text, text, text, text, text, text, text, text, text, text
) to authenticated;
