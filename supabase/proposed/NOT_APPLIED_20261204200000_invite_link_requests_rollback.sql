-- Rollback for NOT_APPLIED_20261204200000_invite_link_requests.sql. Removes only the objects it created.
drop function if exists public.record_invite_link_request_outcome(uuid, uuid, text, text);
drop function if exists public.submit_invite_link_request(text, text, text);
drop table if exists public.invite_link_request_reads;
drop table if exists public.invite_link_request_events;
drop table if exists public.invite_link_request_throttle;
drop table if exists public.invite_link_requests;
drop function if exists public.can_view_invite_link_request(text, uuid);
