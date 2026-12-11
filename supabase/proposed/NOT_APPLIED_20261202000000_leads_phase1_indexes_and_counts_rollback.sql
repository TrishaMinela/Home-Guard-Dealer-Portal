-- PROPOSAL ONLY. Rollback for NOT_APPLIED_20261202000000_leads_phase1_indexes_and_counts.sql.
-- Removes only the objects that file adds. Lead data, policies and grants on tables are untouched.
-- Run after the portal no longer calls lead_contact_metrics (revert the Phase 1 code first),
-- and after Phase 2 has been rolled back (Phase 2 objects depend on lead_contact_key).
drop function if exists public.lead_contact_metrics(uuid, boolean, timestamptz, timestamptz);
drop function if exists public.lead_contact_key(uuid, text, text, text, text, uuid);
drop index if exists public.leads_created_at_id_idx;
drop index if exists public.leads_dealer_id_created_at_id_idx;
