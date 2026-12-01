-- =============================================================================
-- NOT APPLIED. Prepared for review on December 1, 2026 (revised the same day for the
-- per-location logo picker, t230u). Needs Trisha's approval first.
-- Target: HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only. Apply this one file by name
-- (Supabase apply_migration or the SQL editor). Do not run supabase db push.
-- Rollback: NOT_APPLIED_20261201180000_add_dealer_logo_widths_rollback.sql
-- =============================================================================
--
-- Adds, all optional and all null for every existing dealer:
-- 1. Which logo each location shows (Website Branding Studio "Logo" choice per location):
--      logo_header_choice  the header bar on every page (homepage header and every other page's top bar)
--      logo_hero_choice    the homepage hero, above the headline
--    Values: 'primary' (Logo 1), 'secondary' (Logo 2), 'both' (Logo 1 + Logo 2 side by side), 'none'.
--    Null on both columns = the dealer never used the picker. The website then keeps reading the
--    existing logo_placement + logo_display columns exactly as today, so nothing changes until a save.
--    Variations stay in the existing columns: header -> logo_pages_variant / logo_secondary_pages_variant,
--    hero -> logo_header_variant / logo_secondary_header_variant.
-- 2. Optional logo widths, one per logo per location (desktop CSS px; smaller screens scale them down
--    by the ratio the Door Builder already uses; a logo never grows taller than its location):
--      logo_header_width / logo_secondary_header_width   Logo 1 / Logo 2 in the header
--      logo_hero_width   / logo_secondary_hero_width     Logo 1 / Logo 2 in the hero
--    Kept per logo (not one per location) because a location can show both logos side by side, and
--    switching a location between Logo 1 and Logo 2 keeps each logo's own size. Null = automatic (today's size).
--
-- Safety: only ADD COLUMN (nullable, no default: catalog-only, no table rewrite), two CHECK constraints
-- (every existing row is null, so they validate instantly; dealers has 6 rows), comments, and two
-- SECURITY DEFINER functions for Dealer Admins. No RLS policy, grant on dealers, trigger, or existing
-- function changes. It does not update, insert, or delete any dealer, user, lead, webhook, or integration
-- row, and it does not touch auth or email settings. ALTER TABLE takes a brief ACCESS EXCLUSIVE lock on
-- dealers; lock_timeout makes it give up (and change nothing) instead of queueing behind a long transaction.

set lock_timeout = '5s';

alter table public.dealers
  add column if not exists logo_header_width smallint null,
  add column if not exists logo_hero_width smallint null,
  add column if not exists logo_secondary_header_width smallint null,
  add column if not exists logo_secondary_hero_width smallint null,
  add column if not exists logo_header_choice text null,
  add column if not exists logo_hero_choice text null;

alter table public.dealers drop constraint if exists dealers_logo_widths_check;
alter table public.dealers add constraint dealers_logo_widths_check check (
  (logo_header_width is null or logo_header_width between 16 and 720)
  and (logo_hero_width is null or logo_hero_width between 16 and 720)
  and (logo_secondary_header_width is null or logo_secondary_header_width between 16 and 720)
  and (logo_secondary_hero_width is null or logo_secondary_hero_width between 16 and 720)
);

alter table public.dealers drop constraint if exists dealers_logo_location_choices_check;
alter table public.dealers add constraint dealers_logo_location_choices_check check (
  (logo_header_choice is null or logo_header_choice in ('primary', 'secondary', 'both', 'none'))
  and (logo_hero_choice is null or logo_hero_choice in ('primary', 'secondary', 'both', 'none'))
);

comment on column public.dealers.logo_header_choice is
  'Optional logo for the header on every page: primary, secondary, both or none. Null on both choice columns keeps logo_placement/logo_display.';
comment on column public.dealers.logo_hero_choice is
  'Optional logo for the homepage hero: primary, secondary, both or none. Null on both choice columns keeps logo_placement/logo_display.';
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

-- Dealer Admins cannot update dealers directly. This writes only the two location-choice columns,
-- and only for an active dealership the caller administers. Pass both values (null clears the choice).
create or replace function public.update_my_dealer_logo_locations(
  p_dealer_id uuid,
  p_logo_header_choice text,
  p_logo_hero_choice text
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

  if (p_logo_header_choice is not null and p_logo_header_choice not in ('primary', 'secondary', 'both', 'none'))
    or (p_logo_hero_choice is not null and p_logo_hero_choice not in ('primary', 'secondary', 'both', 'none')) then
    raise exception 'Logo choice must be primary, secondary, both or none.' using errcode = '22023';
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
  set logo_header_choice = p_logo_header_choice,
      logo_hero_choice = p_logo_hero_choice,
      updated_at = now()
  where id = p_dealer_id
  returning * into v_dealer;

  if v_dealer.id is null then
    raise exception 'Dealer record was not found.' using errcode = 'P0002';
  end if;
  return v_dealer;
end;
$$;

revoke all on function public.update_my_dealer_logo_locations(uuid, text, text) from public, anon;
grant execute on function public.update_my_dealer_logo_locations(uuid, text, text) to authenticated;

reset lock_timeout;
