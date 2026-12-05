-- PROPOSAL ONLY. Rollback for NOT_APPLIED_20261202010000_leads_phase2_server_contacts.sql.
-- Removes only the objects that file adds; lead data and RLS are untouched.
-- Revert the Phase 2 portal code first so nothing calls these functions.
drop function if exists public.lead_contacts_export(uuid, boolean, text, text, text, integer, boolean);
drop function if exists public.lead_submissions_export(uuid, boolean, text, text, timestamptz, uuid, integer, boolean);
drop function if exists public.lead_contact_history(uuid, integer);
drop function if exists public.lead_contacts_page(uuid, boolean, text, text, text, jsonb, integer, boolean);
drop index if exists public.leads_contact_key_created_at_id_idx;
-- Restore Phase 1's lead_contact_metrics (it must stop reading contact_key before the column goes).
create or replace function public.lead_contact_metrics(
  p_dealer_id uuid default null,
  p_hgi_only boolean default false,
  p_month_start timestamptz default null,
  p_since timestamptz default null
) returns table (
  total_contacts bigint,
  total_submissions bigint,
  new_contacts_this_month bigint,
  new_contacts_last_30_days bigint,
  submissions_this_month bigint,
  submissions_last_30_days bigint,
  submissions_marked_new bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select coalesce(p_month_start, date_trunc('month', now())) as month_start,
           coalesce(p_since, now() - interval '30 days') as since
  ), visible as (
    select l.created_at,
           lower(pg_catalog.btrim(replace(l.status, '_', ' '))) as status,
           public.lead_contact_key(l.dealer_id, l.email, l.phone, l.first_name, l.last_name, l.id) as contact_key
    from public.leads l
    where (p_dealer_id is null or l.dealer_id = p_dealer_id)
      and (not coalesce(p_hgi_only, false) or l.dealer_id is null)
  ), contacts as (
    select min(created_at) as first_at from visible group by contact_key
  )
  select
    (select count(*) from contacts),
    (select count(*) from visible),
    (select count(*) from contacts, params where first_at >= params.month_start),
    (select count(*) from contacts, params where first_at >= params.since),
    (select count(*) from visible, params where created_at >= params.month_start),
    (select count(*) from visible, params where created_at >= params.since),
    (select count(*) from visible where status = 'new')
$$;

-- The column is derived from each row, so dropping it loses no data.
alter table public.leads drop column if exists contact_key;
