-- Disposable local Postgres ONLY. A replica of the live objects the lead proposals read:
-- roles, auth.uid(), dealers/dealer_users/home_guard_admins, leads (same columns), the two
-- live SELECT policies on leads, is_active_dealer_member() (same body), and the live
-- default privileges (new public objects are granted to anon unless revoked).
-- Read from live catalogs (SELECT only) on 2026-12-01. No customer data.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create extension if not exists pgcrypto;
grant usage on schema public to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create table public.dealers (id uuid primary key default gen_random_uuid(), company_name text not null, is_active boolean not null default true);
create table public.dealer_users (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), dealer_id uuid not null references public.dealers(id), role text not null);
create table public.home_guard_admins (user_id uuid primary key);
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  dealer_id uuid references public.dealers(id),
  first_name text not null, last_name text not null, email text not null,
  phone text, address text, city text, state text, zip text,
  preferred_contact_method text, project_timeline text, comments text,
  status text not null default 'new', source text, visualizer_url text,
  utm_source text, utm_medium text, utm_campaign text, utm_content text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  submission_id uuid unique, door_configuration jsonb,
  unique (id, dealer_id)
);
-- the live non-unique indexes on leads
create index leads_dealer_id_idx on public.leads (dealer_id);
create index leads_created_at_idx on public.leads (created_at desc);
create index leads_status_idx on public.leads (status);

alter table public.dealers enable row level security;
alter table public.dealer_users enable row level security;
alter table public.home_guard_admins enable row level security;
alter table public.leads enable row level security;

create function public.is_active_dealer_member(p_dealer_id uuid) returns boolean language sql stable security definer set search_path = '' set row_security = off as $f$
  select exists (select 1 from public.dealer_users join public.dealers on dealers.id = dealer_users.dealer_id
    where dealer_users.user_id = (select auth.uid()) and dealer_users.dealer_id = p_dealer_id and dealers.is_active is true);
$f$;
revoke execute on function public.is_active_dealer_member(uuid) from anon, public;

create policy "Authenticated users can read their own dealer memberships" on public.dealer_users for select to authenticated using (user_id = (select auth.uid()));
create policy "Authenticated users can read their associated dealers" on public.dealers for select to authenticated using (is_active_dealer_member(id));
create policy "Home Guard admins can read all dealers" on public.dealers for select to authenticated using (exists (select 1 from home_guard_admins where home_guard_admins.user_id = (select auth.uid())));
create policy hga_self on public.home_guard_admins for select to authenticated using (user_id = (select auth.uid()));
create policy "Authenticated dealer users can read their dealer leads" on public.leads for select to authenticated using (is_active_dealer_member(dealer_id));
create policy "Home Guard admins can read all leads" on public.leads for select to authenticated using (exists (select 1 from home_guard_admins where home_guard_admins.user_id = (select auth.uid())));
