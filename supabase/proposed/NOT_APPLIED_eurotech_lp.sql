-- Review only. No seed, trigger or automatic delivery.
begin;
create table public.lp_settings (
  dealer_id uuid primary key references public.dealers(id)
    check (dealer_id = 'f465dcd5-018b-4f48-a814-aa6072893144'),
  enabled boolean not null default false,
  srs_id integer not null check (srs_id > 0),
  utm_content text not null check (length(trim(utm_content)) between 1 and 1000),
  utm_term text not null check (length(trim(utm_term)) between 1 and 1000),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);
create table public.lp_deliveries (
  submission_id uuid primary key,
  dealer_id uuid not null references public.lp_settings(dealer_id),
  status text not null default 'pending' check (status in ('pending','invalid','review','failed','succeeded')),
  lead_id text,
  http_status integer,
  created_at timestamptz not null default now(),
  check ((status = 'succeeded') = (lead_id is not null))
);
alter table public.lp_settings enable row level security;
alter table public.lp_deliveries enable row level security;
revoke all on public.lp_settings, public.lp_deliveries from public, anon, authenticated, service_role;
grant select,insert,update on public.lp_settings to service_role;
grant select,insert on public.lp_deliveries to service_role;
grant update(status,lead_id,http_status) on public.lp_deliveries to service_role;
commit;
