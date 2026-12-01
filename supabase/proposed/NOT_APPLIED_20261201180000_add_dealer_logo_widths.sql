-- =============================================================================
-- NOT APPLIED. Prepared for review on December 1, 2026. Needs Trisha's approval first.
-- Target: HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only. Apply this one file by name
-- (Supabase apply_migration or the SQL editor). Do not run supabase db push.
-- Rollback: NOT_APPLIED_20261201180000_add_dealer_logo_widths_rollback.sql
-- =============================================================================
--
-- Optional logo widths for the Website Branding Studio, one per logo per location.
-- The value is the desktop width in CSS pixels. Smaller screens scale it down by the same
-- ratio the Door Builder already uses, and the logo never grows taller than its location.
--   logo_header_width            Logo 1 in every header (homepage header when the spot is Header,
--                                and the top bar of every other page)
--   logo_hero_width              Logo 1 in the homepage hero (used when the spot is Hero)
--   logo_secondary_header_width  Logo 2 in every header
--   logo_secondary_hero_width    Logo 2 in the homepage hero
-- Null means automatic: the size the Door Builder shows today. Every existing row stays null,
-- so no dealer's website changes until that dealer saves a width.
--
-- This file adds columns and one function. It does not update, insert, or delete any dealer,
-- user, lead, webhook, or integration row, and it does not change auth or email settings.

alter table public.dealers
  add column if not exists logo_header_width smallint null,
  add column if not exists logo_hero_width smallint null,
  add column if not exists logo_secondary_header_width smallint null,
  add column if not exists logo_secondary_hero_width smallint null;

alter table public.dealers drop constraint if exists dealers_logo_widths_check;
alter table public.dealers add constraint dealers_logo_widths_check check (
  (logo_header_width is null or logo_header_width between 16 and 720)
  and (logo_hero_width is null or logo_hero_width between 16 and 720)
  and (logo_secondary_header_width is null or logo_secondary_header_width between 16 and 720)
  and (logo_secondary_hero_width is null or logo_secondary_hero_width between 16 and 720)
);

comment on column public.dealers.logo_header_width is
  'Optional desktop width in px for Logo 1 in every header. Null keeps the automatic size.';
comment on column public.dealers.logo_hero_width is
  'Optional desktop width in px for Logo 1 in the homepage hero. Null keeps the automatic size.';
comment on column public.dealers.logo_secondary_header_width is
  'Optional desktop width in px for Logo 2 in every header. Null keeps the automatic size.';
comment on column public.dealers.logo_secondary_hero_width is
  'Optional desktop width in px for Logo 2 in the homepage hero. Null keeps the automatic size.';

-- Dealer admins cannot update dealers directly. This writes only the four width columns,
-- and only for an active dealership the caller administers.
create or replace function public.update_my_dealer_logo_widths(
  p_dealer_id uuid,
  p_logo_header_width integer,
  p_logo_hero_width integer,
  p_logo_secondary_header_width integer,
  p_logo_secondary_hero_width integer
)
returns public.dealers
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_admin boolean := false;
  v_is_active boolean := false;
  v_dealer public.dealers;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  if (p_logo_header_width is not null and p_logo_header_width not between 16 and 720)
    or (p_logo_hero_width is not null and p_logo_hero_width not between 16 and 720)
    or (p_logo_secondary_header_width is not null and p_logo_secondary_header_width not between 16 and 720)
    or (p_logo_secondary_hero_width is not null and p_logo_secondary_hero_width not between 16 and 720) then
    raise exception 'Logo width must be between 16 and 720 pixels.' using errcode = '22023';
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

  update public.dealers
  set logo_header_width = p_logo_header_width,
      logo_hero_width = p_logo_hero_width,
      logo_secondary_header_width = p_logo_secondary_header_width,
      logo_secondary_hero_width = p_logo_secondary_hero_width,
      updated_at = now()
  where id = p_dealer_id
  returning * into v_dealer;

  if v_dealer.id is null then
    raise exception 'Dealer record was not found.' using errcode = 'P0002';
  end if;
  return v_dealer;
end;
$$;

revoke all on function public.update_my_dealer_logo_widths(uuid, integer, integer, integer, integer) from public, anon;
grant execute on function public.update_my_dealer_logo_widths(uuid, integer, integer, integer, integer) to authenticated;
