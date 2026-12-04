-- Isolated stand-in for the objects the Main HGI branding file touches. Not the live database.
-- Run only through scripts/run-main-hgi-branding-test.sh.
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid;
$$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table public.home_guard_admins (id uuid primary key default gen_random_uuid(), user_id uuid not null unique, created_at timestamptz not null default now());
create table public.billing_access_managers (user_id uuid primary key, granted_by uuid null);
grant select on public.home_guard_admins to authenticated; -- live: readable (own row) for the RLS checks

create or replace function public.is_home_guard_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.home_guard_admins where home_guard_admins.user_id = (select auth.uid()));
$$;
create or replace function public.is_billing_access_manager() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.billing_access_managers where user_id = (select auth.uid()));
$$;
grant execute on function public.is_home_guard_admin(), public.is_billing_access_manager() to authenticated;

-- Live validator (with the accentColor key from 20261202230717).
create or replace function public.door_builder_appearance_is_valid(config jsonb) returns boolean language sql immutable set search_path to 'pg_catalog' as $function$
  select config is null or (jsonb_typeof(config) = 'object' and octet_length(config::text) <= 8000 and not exists (
    select 1 from jsonb_each(config) as entry(key, value)
    where entry.key not in (
      'headerBackground', 'headerText', 'headerIcon', 'headerButtonBackground', 'headerButtonText', 'headerButtonBorder', 'headerAccent',
      'bodyBackground', 'headingText', 'bodyText', 'sectionDivider', 'stepNavBackground', 'stepNavText', 'activeStep',
      'cardBackground', 'cardTitle', 'cardDescription', 'cardBorder', 'cardSelectedBorder', 'cardHoverAccent',
      'previewBackground', 'previewText', 'previewLabel', 'previewDivider', 'previewControlsBackground', 'previewControlsText',
      'primaryButtonBackground', 'primaryButtonText', 'primaryButtonBorder', 'primaryButtonHover',
      'secondaryButtonBackground', 'secondaryButtonText', 'secondaryButtonBorder', 'secondaryButtonHover',
      'footerBackground', 'footerText', 'footerLink', 'footerIcon', 'footerAccent', 'accentColor')
      or jsonb_typeof(entry.value) is distinct from 'string'
      or ((entry.value #>> '{}') not in ('primary', 'secondary') and (entry.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$')));
$function$;

-- home_guard_settings exactly as the 20260903 files leave it (live: same 15 columns, 2 policies, default grants).
create table public.home_guard_settings (
  id uuid primary key default gen_random_uuid(), company_name text not null default 'Home Guard Industries',
  logo_url text null, logo_light_url text null, email text null, phone text null, website text null, address text null,
  city text null, state text null, zip text null, primary_color text null, secondary_color text null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index home_guard_settings_singleton_key on public.home_guard_settings ((true));
insert into public.home_guard_settings (company_name) values ('Home Guard Industries');
alter table public.home_guard_settings enable row level security;
create policy "Home Guard admins can read global settings" on public.home_guard_settings for select to authenticated
  using (exists (select 1 from public.home_guard_admins where home_guard_admins.user_id = (select auth.uid())));
create policy "Home Guard admins can update global settings" on public.home_guard_settings for update to authenticated
  using (exists (select 1 from public.home_guard_admins where home_guard_admins.user_id = (select auth.uid())))
  with check (exists (select 1 from public.home_guard_admins where home_guard_admins.user_id = (select auth.uid())));
grant all on table public.home_guard_settings to anon, authenticated, service_role;

-- A dealer row, to prove the file never touches dealers.
create table public.dealers (id uuid primary key, slug text not null, logo_url text, primary_color text, secondary_color text, door_builder_appearance jsonb);
insert into public.dealers values ('9f2c6160-4f8a-4709-b851-811d9bd726d0', 'test-dealer-qa', 'https://x.supabase.co/storage/v1/object/public/dealer-logos/9f2c6160-4f8a-4709-b851-811d9bd726d0/logo.png', '#2456a6', '#f0b429', '{"accentColor":"#1b7f3a"}');
grant all on table public.dealers to service_role;

-- Synthetic users: Super Admin (admin + access manager), Billing Admin / HGI Representative (admin only), dealer user.
insert into public.home_guard_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000b2');
insert into public.billing_access_managers (user_id) values ('00000000-0000-4000-8000-0000000000a1');
create table public.test_results (name text primary key);
grant all on public.test_results to anon, authenticated, service_role;
