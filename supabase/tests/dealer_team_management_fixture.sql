-- Throwaway database only. Never run against a live Supabase project.
-- Minimal copies of the real tables, policies and grants, taken from the repo
-- migrations and a read-only catalog read of HGI Portal Dev (Dec 3, 2026).
create extension if not exists pgcrypto;
create schema if not exists auth;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
end $$;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid
$$;
grant usage on schema auth to authenticated, anon, service_role;
grant usage on schema public to authenticated, anon, service_role;

create table public.dealers (id uuid primary key default gen_random_uuid(), company_name text, is_active boolean not null default true);

-- Same shape, constraints, RLS policy and (broad) table grants as live public.dealer_users.
create table public.dealer_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  dealer_id uuid not null references public.dealers(id) on delete cascade,
  role text not null default 'dealer_admin',
  created_at timestamptz not null default now(),
  unique (user_id, dealer_id)
);
create index dealer_users_dealer_id_idx on public.dealer_users (dealer_id);
alter table public.dealer_users enable row level security;
create policy "Authenticated users can read their own dealer memberships"
  on public.dealer_users for select to authenticated using (user_id = (select auth.uid()));
grant all on public.dealer_users to anon, authenticated;
grant all on public.dealer_users to service_role;

create table public.home_guard_admins (id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users(id) on delete cascade);
create table public.billing_internal_admins (id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users(id) on delete cascade);
create table public.billing_access_managers (user_id uuid primary key references auth.users(id) on delete restrict, granted_by uuid);
create table public.billing_account_users (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade);

create or replace function public.is_billing_access_manager() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.billing_access_managers where user_id = (select auth.uid()))
$$;

-- Same as live after 20261030000100 + 20261105000000.
create table public.dealer_user_access_audit_log (
  id uuid primary key default gen_random_uuid(),
  dealer_id uuid not null references public.dealers(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  target_email text not null,
  action text not null,
  created_at timestamptz not null default now(),
  constraint dealer_user_access_audit_log_action_check check (action in ('invited','granted','revoked','invite_resent','password_updated'))
);
alter table public.dealer_user_access_audit_log enable row level security;
revoke all on public.dealer_user_access_audit_log from anon, authenticated;
create policy "Access managers can read dealer-user access audit history"
  on public.dealer_user_access_audit_log for select to authenticated using (public.is_billing_access_manager());
grant select on public.dealer_user_access_audit_log to authenticated;
grant all on public.dealer_user_access_audit_log to service_role;
