-- =============================================================================
-- NOT APPLIED. Prepared for review on December 1, 2026.
-- Revision 3 (stage62, after the t232u security and compatibility review). Needs Trisha's approval first.
-- Target: HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only. Apply this one file by name
-- (Supabase apply_migration, which runs it in one transaction). Do not run supabase db push.
-- Rollback: NOT_APPLIED_20261201180000_add_dealer_logo_widths_rollback.sql
--
-- Changes from revision 2 (stage61):
-- * The two save functions (update_my_dealer_logo_widths, update_my_dealer_logo_locations) are replaced by ONE
--   function, update_my_dealer_logo_layout, so the Studio saves the logo choices, widths, variations, homepage
--   spot and Logo 2 display in a single statement: all of it is saved or none of it is.
-- * It returns nothing (void) instead of the full dealer record, so no dealer column is ever sent back by it.
-- * It writes only the keys the Studio sends; every other column, including unchanged logo settings, is untouched.
-- * EXECUTE is revoked from PUBLIC and anon, and granted to authenticated and service_role only.
-- The six columns and two CHECK constraints are unchanged from revision 2.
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
--    Null = automatic (today's size).
--
-- Safety: only ADD COLUMN (nullable, no default: catalog-only, no table rewrite, no backfill), two CHECK
-- constraints (every existing row is null, so they validate instantly; dealers has 6 rows), comments, and one
-- SECURITY DEFINER function for Dealer Admins. No RLS policy, table grant, trigger, view or existing function
-- changes. It does not update, insert, or delete any dealer, user, lead, webhook, CRM or integration row, and it
-- does not touch auth or email settings. ALTER TABLE takes a brief ACCESS EXCLUSIVE lock on dealers;
-- lock_timeout makes it give up (and change nothing) instead of queueing behind a long transaction.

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

-- Revision 2 proposed these two functions. They were never applied; dropping them keeps a re-run safe.
drop function if exists public.update_my_dealer_logo_widths(uuid, integer, integer, integer, integer);
drop function if exists public.update_my_dealer_logo_locations(uuid, text, text);

-- Dealer Admins cannot update dealers directly (RLS allows UPDATE to Home Guard admins only).
-- This saves the Studio's logo layout for one ACTIVE dealership the caller administers, in one UPDATE:
-- either every sent key is saved or nothing is. Only these keys are accepted; a key that is not sent keeps
-- its saved value. Returns nothing.
--   logo_header_choice, logo_hero_choice                      'primary' | 'secondary' | 'both' | 'none' | null
--   logo_header_width, logo_hero_width,
--   logo_secondary_header_width, logo_secondary_hero_width    whole number 16..720 | null
--   logo_header_variant, logo_pages_variant,
--   logo_secondary_header_variant, logo_secondary_pages_variant  'original' | 'white' | 'black' | null
--   logo_placement                                            'header' | 'hero'
--   logo_display                                              'single' | 'dual'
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

  -- Validate every key and value before anything is written.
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

  -- The caller must be a Dealer Admin of this dealership, and the dealership must be active.
  -- The row lock keeps the check and the write together.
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

reset lock_timeout;
