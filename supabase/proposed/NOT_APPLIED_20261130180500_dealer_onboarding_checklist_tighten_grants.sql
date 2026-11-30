-- =============================================================================
-- APPLIED to HGI Portal Dev (udbcnpjtwhmjzpjjhoph) on November 30, 2026 at 1:17:59 PM EST.
-- Live schema_migrations version: 20261130181759
-- Source commit: a21171e
-- Applied file sha256: f39d669437fe16686712bf20ced4a0e80b9adfbace8b8b4d89b0d085d8663718
-- Rollback file sha256: cff88fc3ed0836c1991e7350b9b7c042f227ba10a5d65d9a9fb70468f9d151c8
-- DO NOT REAPPLY. This version is already in the live migration history.
-- The rollback file is only for recovery. It puts the previous rights back and does not delete checks:
-- supabase/proposed/NOT_APPLIED_20261130180500_dealer_onboarding_checklist_tighten_grants_rollback.sql
-- =============================================================================
--
-- It does not change checklist rows, dealer records, leads, webhooks, or email settings.
--
-- The live checklist table gave every signed-in user extra rights that the page
-- does not use: empty the whole table, attach another table, or add a trigger.
-- The page only reads the table. Saving goes through set_dealer_onboarding_check,
-- which runs as the database owner and already checks for a Home Guard admin.

revoke all on table public.dealer_onboarding_checklist from public, anon, authenticated, service_role;
grant select on table public.dealer_onboarding_checklist to authenticated;

revoke all on function public.is_home_guard_admin() from public, anon, service_role;
grant execute on function public.is_home_guard_admin() to authenticated;

revoke all on function public.touch_dealer_onboarding_checklist() from public, anon, authenticated, service_role;

revoke all on function public.set_dealer_onboarding_check(uuid, text, boolean, integer) from public, anon, service_role;
grant execute on function public.set_dealer_onboarding_check(uuid, text, boolean, integer) to authenticated;
