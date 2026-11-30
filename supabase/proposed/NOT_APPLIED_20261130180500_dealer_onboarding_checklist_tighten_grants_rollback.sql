-- =============================================================================
-- RECOVERY ONLY. Do not run this unless the tighter checklist rights must be undone.
-- The forward file is APPLIED to HGI Portal Dev (udbcnpjtwhmjzpjjhoph)
-- on November 30, 2026 at 1:17:59 PM EST.
-- Live schema_migrations version: 20261130181759
-- This rollback does not delete checklist rows or dealer records.
-- =============================================================================
--
-- Puts back the checklist rights that were live before the tighten file.
--
-- Those rights are: signed-in users can read, add, change, delete, empty,
-- reference, and add triggers on the checklist table. The save function and
-- the admin check can be run by signed-in users. The database role used by
-- server jobs can also run the admin check and the trigger helper.
-- The public and anonymous roles stay without these rights.

revoke all on table public.dealer_onboarding_checklist from public, anon, authenticated, service_role;
grant all on table public.dealer_onboarding_checklist to authenticated;

revoke all on function public.is_home_guard_admin() from public, anon, authenticated, service_role;
grant execute on function public.is_home_guard_admin() to authenticated, service_role;

revoke all on function public.touch_dealer_onboarding_checklist() from public, anon, authenticated, service_role;
grant execute on function public.touch_dealer_onboarding_checklist() to authenticated, service_role;

revoke all on function public.set_dealer_onboarding_check(uuid, text, boolean, integer) from public, anon, authenticated, service_role;
grant execute on function public.set_dealer_onboarding_check(uuid, text, boolean, integer) to authenticated;
