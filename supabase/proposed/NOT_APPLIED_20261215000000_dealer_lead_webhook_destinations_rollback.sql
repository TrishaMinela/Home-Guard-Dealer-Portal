-- NOT APPLIED. Recovery only, for NOT_APPLIED_20261215000000_dealer_lead_webhook_destinations.sql.
-- Run by name on HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only. Never a database push.
-- Turn the Door Builder switch off first (remove DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED or set it to false).
-- This deletes the saved HubSpot URL and the delivery history. Leads, the
-- Zapier hooks and every other table are untouched.
begin;
drop function if exists public.claim_dealer_lead_webhook_resend(uuid, text, uuid, integer);
drop table if exists public.dealer_lead_webhook_destination_deliveries;
drop table if exists public.dealer_lead_webhook_destination_audit;
drop table if exists public.dealer_lead_webhook_destinations;
commit;
