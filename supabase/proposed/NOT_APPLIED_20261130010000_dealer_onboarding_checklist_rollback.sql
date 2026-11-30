-- =============================================================================
-- RECOVERY ONLY. Do not run this unless the shared checklist must be removed.
-- The forward file is APPLIED to HGI Portal Dev (udbcnpjtwhmjzpjjhoph)
-- on November 30, 2026 at 12:32 PM EST.
-- Live schema_migrations version: 20261130173253
-- Running this deletes the checklist table and the checks stored there.
-- It does not change dealer records, leads, webhooks, CRM, Zapier, Opta, or email settings.
-- =============================================================================

drop trigger if exists dealer_onboarding_checklist_touch on public.dealer_onboarding_checklist;
drop function if exists public.touch_dealer_onboarding_checklist();
drop function if exists public.set_dealer_onboarding_check(uuid, text, boolean, integer);
drop policy if exists "Home Guard admins manage onboarding checklist" on public.dealer_onboarding_checklist;
drop table if exists public.dealer_onboarding_checklist;
drop function if exists public.is_home_guard_admin();
