-- NOT APPLIED. Puts back the checklist rights that were live before the tighten file.
-- It does not change checklist rows or dealer records.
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
