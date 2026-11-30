-- NOT APPLIED. Undoes the shared Home Guard setup checklist.
-- That checklist is already live on HGI Portal Dev as migration 20261130173253.
-- Run this in the Supabase SQL editor only if that checklist should be removed.
-- It deletes the checklist table and the checks stored there.
-- It does not change dealer records, leads, webhooks, CRM, Zapier, Opta, or email settings.

drop trigger if exists dealer_onboarding_checklist_touch on public.dealer_onboarding_checklist;
drop function if exists public.touch_dealer_onboarding_checklist();
drop function if exists public.set_dealer_onboarding_check(uuid, text, boolean, integer);
drop policy if exists "Home Guard admins manage onboarding checklist" on public.dealer_onboarding_checklist;
drop table if exists public.dealer_onboarding_checklist;
drop function if exists public.is_home_guard_admin();
