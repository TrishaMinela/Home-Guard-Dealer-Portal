-- NOT APPLIED. Rollback for NOT_APPLIED_20261216140000_dealer_embed_origins.sql.
-- Run this file by name only after the Portal build that tolerates a missing
-- dealer_embed_origins table is live. Do not run supabase db push.
--
-- Drops the two proposed tables, their policies, triggers and functions.
-- Recorded origins and the audit history are deleted. No other table, webhook,
-- lead, branding row or Door Builder setting is changed. HGI_EMBED_ORIGINS is
-- not read or written by this file. Framing on the Door Builder is unchanged.

begin;

drop trigger if exists dealer_embed_origins_audit on public.dealer_embed_origins;
drop trigger if exists dealer_embed_origins_guard on public.dealer_embed_origins;
drop function if exists public.dealer_embed_origins_audit();
drop function if exists public.dealer_embed_origins_guard();
drop table if exists public.dealer_embed_origin_audit;
drop table if exists public.dealer_embed_origins;

commit;
