-- Rollback for NOT_APPLIED_20261201180000_add_dealer_logo_widths.sql. Recovery only.
-- Removes the per-location logo choices and the saved logo widths.
--
-- Steps:
-- 1. Optional but recommended: deploy (or keep) Portal and Door Builder builds that read these columns
--    optionally. Both fall back on their own when the columns are gone: the Door Builder repeats its dealer
--    lookup without them, and the Portal turns the location and width controls off.
-- 2. Run this file once, by name, on HGI Portal Dev (udbcnpjtwhmjzpjjhoph). Never through supabase db push.
-- 3. Effect: every dealer goes back to logo_placement + logo_display and the automatic size. The Studio keeps
--    those two columns in step with each saved choice (placement = hero when the hero shows a logo, else
--    header; display = dual when any location shows Logo 2), so a dealer who saved choices keeps the
--    closest legacy look. Nothing else (variations, files, links, colors, leads) is touched.

set lock_timeout = '5s';

-- drop function also drops its grants, and if exists keeps a partly applied state safe to roll back.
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
