-- =============================================================================
-- RECOVERY ONLY. Do not run this unless the logo permission change must be undone.
-- The forward file is APPLIED to HGI Portal Dev (udbcnpjtwhmjzpjjhoph)
-- on November 30, 2026 at 11:06:18 AM EST.
-- Live schema_migrations version: 20261130160618
-- This restores company-profile logo handling and removes the dealer logo delete rule.
-- It does not update, insert, or delete dealer, user, or lead rows.
-- Home Guard admin logo policies are not changed.
-- =============================================================================

drop policy if exists "Dealer admins can delete their own dealer logo" on storage.objects;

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
begin
  if v_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.dealer_users
    where dealer_users.user_id = v_user_id
      and dealer_users.dealer_id = p_dealer_id
      and dealer_users.role = 'dealer_admin'
  ) then
    raise exception 'Dealer Admin access is required.' using errcode = '42501';
  end if;
  if nullif(btrim(p_company_name), '') is null then
    raise exception 'Company name is required.' using errcode = '22023';
  end if;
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

-- Restore the live privileges exactly. On HGI Portal Dev the function is
-- owned by postgres, SECURITY DEFINER, search_path=pg_catalog, with no
-- comment, and EXECUTE granted to anon, authenticated, and service_role
-- (not to PUBLIC). The previous rollback revoked anon and left that grant off.
alter function public.update_my_dealer_profile(
  uuid, text, text, text, text, text, text, text, text, text, text, text, text, text
) owner to postgres;

revoke all on function public.update_my_dealer_profile(
  uuid, text, text, text, text, text, text, text, text, text, text, text, text, text
) from public, anon, authenticated, service_role;

grant execute on function public.update_my_dealer_profile(
  uuid, text, text, text, text, text, text, text, text, text, text, text, text, text
) to anon, authenticated, service_role;

comment on function public.update_my_dealer_profile(
  uuid, text, text, text, text, text, text, text, text, text, text, text, text, text
) is null;
