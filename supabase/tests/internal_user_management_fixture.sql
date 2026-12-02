-- Throwaway database only. Never run against a live Supabase project.
-- Minimal copies of the real tables, taken from the repo migrations.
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

create table public.dealers (id uuid primary key default gen_random_uuid());
create table public.dealer_users (
  id uuid primary key default gen_random_uuid(),
  dealer_id uuid references public.dealers (id),
  user_id uuid not null references auth.users (id) on delete cascade
);
create table public.billing_account_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade
);
create table public.home_guard_admins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint home_guard_admins_user_id_key unique (user_id)
);
create table public.billing_internal_admins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id)
);
create table public.billing_access_managers (
  user_id uuid primary key references auth.users(id) on delete restrict,
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.billing_access_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  target_email text not null,
  action text not null check (action in (
    'invited','granted','revoked',
    'client_invited','client_granted','client_revoked','client_invite_resent',
    'portal_admin_invited','portal_admin_granted','portal_admin_revoked','portal_admin_invite_resent'
  )),
  created_at timestamptz not null default now()
);
