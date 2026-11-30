-- NOT APPLIED. Do not run this with supabase db push.
-- This file is outside supabase/migrations so it cannot apply by accident.
-- It does not change checklist rows, dealer records, leads, webhooks, or email settings.
--
-- The live checklist table gave every signed-in user extra rights that the page
-- does not use: empty the whole table, attach another table, or add a trigger.
-- The page only reads the table. Saving goes through set_dealer_onboarding_check,
-- which runs as the database owner and already checks for a Home Guard admin.
--
-- After approval, run this file once in the Supabase SQL editor.
-- To put the previous rights back, run
-- NOT_APPLIED_20261130180500_dealer_onboarding_checklist_tighten_grants_rollback.sql.

revoke all on table public.dealer_onboarding_checklist from public, anon, authenticated, service_role;
grant select on table public.dealer_onboarding_checklist to authenticated;

revoke all on function public.is_home_guard_admin() from public, anon, service_role;
grant execute on function public.is_home_guard_admin() to authenticated;

revoke all on function public.touch_dealer_onboarding_checklist() from public, anon, authenticated, service_role;

revoke all on function public.set_dealer_onboarding_check(uuid, text, boolean, integer) from public, anon, service_role;
grant execute on function public.set_dealer_onboarding_check(uuid, text, boolean, integer) to authenticated;
