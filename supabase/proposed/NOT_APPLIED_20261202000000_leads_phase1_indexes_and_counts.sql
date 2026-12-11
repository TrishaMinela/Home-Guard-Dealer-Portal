-- PROPOSAL ONLY. NOT APPLIED. Do not run `supabase db push` with this file in place.
-- Needs Trisha's explicit approval. To apply later, move it to supabase/migrations/ unchanged.
--
-- Phase 1 of the leads row-limit plan:
--   1. Two indexes that match the portal's lead reads (newest first, id tie-break),
--      one per dealership and one across all leads.
--   2. public.lead_contact_key(): the database twin of contactKeyFor() in
--      src/utils/leadContacts.ts (same email / phone+name / single rules, per dealership).
--   3. public.lead_contact_metrics(): the dashboard numbers (contacts, submissions,
--      new contacts this month / last 30 days) computed in the database.
--
-- Safety:
--   - Additive only. No table, column, policy, trigger or data change.
--   - lead_contact_metrics is SECURITY INVOKER: it reads public.leads as the caller, so
--     the existing RLS policies decide which leads count (dealer: own active dealership;
--     Home Guard admin: all; anyone else: none).
--   - The live default privileges grant EXECUTE on new public functions to anon, so every
--     function revokes PUBLIC and anon explicitly and grants authenticated only.
--   - Plain CREATE INDEX (not CONCURRENTLY, which cannot run inside a migration
--     transaction). On today's 161-row table this takes milliseconds.

create index if not exists leads_dealer_id_created_at_id_idx
  on public.leads (dealer_id, created_at desc, id desc);

create index if not exists leads_created_at_id_idx
  on public.leads (created_at desc, id desc);

-- Same rules as contactKeyFor() in src/utils/leadContacts.ts:
--   scope  = dealer id, or 'hgi' for HGI direct
--   email  = trimmed, lower-cased email                     -> '<scope>|email:<email>'
--   else   = 10-digit phone (a leading 1 dropped) + name    -> '<scope>|phone-name:<phone>|<name>'
--   else   = the submission on its own                      -> '<scope>|lead:<id>'
create or replace function public.lead_contact_key(
  p_dealer_id uuid, p_email text, p_phone text, p_first_name text, p_last_name text, p_id uuid
) returns text
language sql
immutable
parallel safe
security invoker
set search_path = ''
as $$
  select case
    when email <> '' then scope || '|email:' || email
    when phone <> '' and name <> '' then scope || '|phone-name:' || phone || '|' || name
    else scope || '|lead:' || p_id::text
  end
  from (
    select
      coalesce(lower(p_dealer_id::text), 'hgi') as scope,
      lower(pg_catalog.btrim(coalesce(p_email, ''), E' \t\n\r\f\v')) as email,
      case
        when length(digits) = 11 and left(digits, 1) = '1' then substr(digits, 2)
        when length(digits) = 10 then digits
        else ''
      end as phone,
      lower(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_first_name, '') || ' ' || coalesce(p_last_name, ''), '\s+', ' ', 'g'), E' \t\n\r\f\v')) as name
    from (select pg_catalog.regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as digits) d
  ) k
$$;

comment on function public.lead_contact_key(uuid, text, text, text, text, uuid) is
  'Contact grouping key for a lead; must stay identical to contactKeyFor() in src/utils/leadContacts.ts.';

-- Dashboard numbers for the leads the caller may read (RLS), optionally narrowed to one
-- dealership (p_dealer_id) or to HGI direct (p_hgi_only). A contact is "new" in a period
-- when its first submission falls in that period. The browser passes its own month start,
-- as the dashboards do today.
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

comment on function public.lead_contact_metrics(uuid, boolean, timestamptz, timestamptz) is
  'Lead dashboard counts over the leads the caller can read (RLS). SECURITY INVOKER.';

revoke all on function public.lead_contact_key(uuid, text, text, text, text, uuid) from public, anon;
revoke all on function public.lead_contact_metrics(uuid, boolean, timestamptz, timestamptz) from public, anon;
grant execute on function public.lead_contact_key(uuid, text, text, text, text, uuid) to authenticated, service_role;
grant execute on function public.lead_contact_metrics(uuid, boolean, timestamptz, timestamptz) to authenticated, service_role;
