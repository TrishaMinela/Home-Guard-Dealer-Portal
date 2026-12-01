-- Rollback for NOT_APPLIED_20261201180000_add_dealer_logo_widths.sql (revision 3, stage62). Recovery only.
-- Removes the per-location logo choices, the saved logo widths and the logo layout save function.
--
-- Steps:
-- 1. Keep (or deploy) Portal and Door Builder builds that read these columns optionally. Both fall back on their
--    own when the columns are gone: the Door Builder repeats its dealer lookup without them, and the Portal turns
--    the Header/Hero logo and width controls off and saves the homepage spot, Logo 2 display and variations with
--    the existing functions.
-- 2. Run this file once, by name, on HGI Portal Dev (udbcnpjtwhmjzpjjhoph), in one transaction (apply_migration).
--    Never through supabase db push.
-- 3. What is lost: every saved value in logo_header_choice, logo_hero_choice, logo_header_width, logo_hero_width,
--    logo_secondary_header_width and logo_secondary_hero_width. Nothing else.
--    What dealers see afterwards: every dealer goes back to logo_placement + logo_display and the automatic
--    logo size. The Studio keeps those two columns in step with each saved choice (placement = hero when the hero
--    shows a logo, else header; display = dual when any location shows Logo 2), and variations stay in their
--    existing columns, so a dealer who saved choices keeps the closest legacy look. A dealer who chose None for a
--    location, or a different logo for Header and Hero, gets the legacy single-spot layout instead.
--    Variations, logo files, links, colors, typography, leads, webhooks, CRM, Zapier and Opta are not touched.
-- Optional, before step 2 (read-only), to record what will be lost:
--   select slug, logo_header_choice, logo_hero_choice, logo_header_width, logo_hero_width,
--          logo_secondary_header_width, logo_secondary_hero_width
--   from public.dealers
--   where num_nonnulls(logo_header_choice, logo_hero_choice, logo_header_width, logo_hero_width,
--                      logo_secondary_header_width, logo_secondary_hero_width) > 0;

set lock_timeout = '5s';

-- drop function also drops its grants; if exists keeps a partly applied state safe to roll back.
drop function if exists public.update_my_dealer_logo_layout(uuid, jsonb);
drop function if exists public.update_my_dealer_logo_locations(uuid, text, text);
drop function if exists public.update_my_dealer_logo_widths(uuid, integer, integer, integer, integer);

alter table public.dealers drop constraint if exists dealers_logo_location_choices_check;
alter table public.dealers drop constraint if exists dealers_logo_widths_check;
alter table public.dealers
  drop column if exists logo_header_choice,
  drop column if exists logo_hero_choice,
  drop column if exists logo_header_width,
  drop column if exists logo_hero_width,
  drop column if exists logo_secondary_header_width,
  drop column if exists logo_secondary_hero_width;

reset lock_timeout;
