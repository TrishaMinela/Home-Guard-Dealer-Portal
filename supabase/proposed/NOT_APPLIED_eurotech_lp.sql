-- NOT APPLIED. Do not run this file against HGI Portal Dev (udbcnpjtwhmjzpjjhoph)
-- or any hosted project as part of this change. No row is inserted and delivery stays off.
-- Applying it later, after a separate approval, would only:
--   * create lp_settings, lp_deliveries, lp_guard_claim, and lp_reconciliation
--   * allow lp_settings for Euro-Tech f465dcd5-018b-4f48-a814-aa6072893144 only
--   * default srs_id to 710 and reject every other source id (confirmed by Pedro at Eurotech)
--   * leave utm_content and utm_term empty (null). Blank placeholders are rejected.
--   * grant the service role the same limited rights as before
--   * add nullable leads.quote_contact_consent (no default). Null means not captured.
--     true means the quote checkbox was checked. false means it was unchecked.
--     This is contact about the quote. It is not marketing consent.
-- The first Super Admin save is what writes the Euro-Tech settings row (source 710, delivery off).
-- That save cannot turn delivery on. The enable action is refused in the API.
begin;
create table public.lp_settings (
  dealer_id uuid primary key references public.dealers(id)
    check (dealer_id = 'f465dcd5-018b-4f48-a814-aa6072893144'),
  enabled boolean not null default false,
  srs_id integer not null default 710 check (srs_id = 710),
  utm_content text check (utm_content is null or (length(utm_content) between 1 and 1000 and utm_content ~ '[^[:space:]]')),
  utm_term text check (utm_term is null or (length(utm_term) between 1 and 1000 and utm_term ~ '[^[:space:]]')),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);
create table public.lp_deliveries (
  submission_id uuid primary key,
  dealer_id uuid not null references public.lp_settings(dealer_id),
  status text not null default 'pending' check (status in ('pending','invalid','review','failed','succeeded')),
  lead_id text check (lead_id ~ '^[0-9]+$'),
  updated_at timestamptz not null default now(),
  http_status integer check (http_status between 100 and 599),
  created_at timestamptz not null default now(),
  check ((status = 'succeeded') = (lead_id is not null))
);
alter table public.lp_settings enable row level security;
alter table public.lp_deliveries enable row level security;
revoke all on public.lp_settings, public.lp_deliveries from public, anon, authenticated, service_role;
grant select,insert,update on public.lp_settings to service_role;
grant select,insert(submission_id,dealer_id) on public.lp_deliveries to service_role;
grant update(status,lead_id,http_status) on public.lp_deliveries to service_role;
-- A claim must refer to this dealer's saved Builder lead, and cannot be reopened.
create function public.lp_guard_claim() returns trigger language plpgsql
set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.leads where submission_id = new.submission_id
      and dealer_id = new.dealer_id and source = 'door_builder') then
      raise exception 'Missing matching Builder lead' using errcode = '23514';
    end if;
  elsif old.status <> 'pending' or new.status = 'pending' then
    raise exception 'Invalid LP outcome transition' using errcode = '23514';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function public.lp_guard_claim() from public, anon, authenticated;
create trigger lp_guard_claim before insert or update on public.lp_deliveries
for each row execute function public.lp_guard_claim();

create view public.lp_reconciliation with (security_invoker = true) as
select l.submission_id, l.created_at as saved_at, d.created_at as claimed_at,
       d.updated_at, coalesce(d.status, 'missing') as status, d.lead_id
from public.leads l left join public.lp_deliveries d
  on d.submission_id = l.submission_id and d.dealer_id = l.dealer_id
where l.dealer_id = 'f465dcd5-018b-4f48-a814-aa6072893144'
  and l.source = 'door_builder';
revoke all on public.lp_reconciliation from public, anon, authenticated, service_role;
grant select on public.lp_reconciliation to service_role;
-- Existing rows stay null (not captured). Do not default this to true or false.
alter table public.leads add column if not exists quote_contact_consent boolean;
comment on column public.leads.quote_contact_consent is
  'Door Builder quote checkbox: true checked, false unchecked, null not captured. Not marketing consent.';
commit;
