-- Rollback for NOT_APPLIED_20261201180000_add_dealer_logo_widths.sql. Recovery only.
-- Removes the saved logo widths. Every dealer goes back to the automatic size.
-- Deploy order for a rollback: put the Portal and Door Builder back first, or keep them;
-- both read these columns optionally and fall back to the automatic size when they are gone.

revoke all on function public.update_my_dealer_logo_widths(uuid, integer, integer, integer, integer) from public, anon, authenticated;
drop function if exists public.update_my_dealer_logo_widths(uuid, integer, integer, integer, integer);

alter table public.dealers drop constraint if exists dealers_logo_widths_check;
alter table public.dealers
  drop column if exists logo_header_width,
  drop column if exists logo_hero_width,
  drop column if exists logo_secondary_header_width,
  drop column if exists logo_secondary_hero_width;
