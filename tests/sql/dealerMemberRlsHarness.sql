-- Local ephemeral harness only. Never run this against HGI Portal Dev or any shared database.
-- The Node test creates a throwaway database, runs this file, and drops the database.
-- The policies and helper functions below are copied verbatim from a read-only pg_policies /
-- pg_get_functiondef review of the live project (2 Dec 2026). Synthetic rows only.
\set ON_ERROR_STOP on

create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;

create table public.home_guard_admins (id uuid primary key default gen_random_uuid(), user_id uuid not null unique);
create table public.dealers (
  id uuid primary key, company_name text not null, slug text not null unique,
  primary_color text, logo_url text, is_active boolean not null default true
);
create table public.dealer_users (
  id uuid primary key default gen_random_uuid(), user_id uuid not null,
  dealer_id uuid not null references public.dealers(id), role text not null
);
create table public.leads (
  id uuid primary key default gen_random_uuid(), dealer_id uuid references public.dealers(id),
  first_name text, status text not null default 'new'
);

create or replace function public.is_active_dealer_member(p_dealer_id uuid)
 returns boolean language sql stable security definer set search_path to '' set row_security to 'off'
as $function$
  select exists (
    select 1
    from public.dealer_users
    join public.dealers on dealers.id = dealer_users.dealer_id
    where dealer_users.user_id = (select auth.uid())
      and dealer_users.dealer_id = p_dealer_id
      and dealers.is_active is true
  );
$function$;

alter table public.home_guard_admins enable row level security;
alter table public.dealers enable row level security;
alter table public.dealer_users enable row level security;
alter table public.leads enable row level security;

create policy "Home Guard admins can read their own admin record" on public.home_guard_admins for select to authenticated using (user_id = (select auth.uid()));
create policy "Authenticated users can read their own dealer memberships" on public.dealer_users for select to authenticated using (user_id = (select auth.uid()));
create policy "Authenticated users can read their associated dealers" on public.dealers for select to authenticated using (public.is_active_dealer_member(id));
create policy "Home Guard admins can read all dealers" on public.dealers for select to authenticated using (exists (select 1 from public.home_guard_admins where home_guard_admins.user_id = (select auth.uid())));
create policy "Home Guard admins can create dealers" on public.dealers for insert to authenticated with check (exists (select 1 from public.home_guard_admins where home_guard_admins.user_id = (select auth.uid())));
create policy "Home Guard admins can update dealers" on public.dealers for update to authenticated using (exists (select 1 from public.home_guard_admins where home_guard_admins.user_id = (select auth.uid()))) with check (exists (select 1 from public.home_guard_admins where home_guard_admins.user_id = (select auth.uid())));
create policy "Authenticated dealer users can read their dealer leads" on public.leads for select to authenticated using (public.is_active_dealer_member(dealer_id));
create policy "Home Guard admins can read all leads" on public.leads for select to authenticated using (exists (select 1 from public.home_guard_admins where home_guard_admins.user_id = (select auth.uid())));

grant usage on schema public, auth to authenticated;
grant select, insert, update, delete on public.home_guard_admins, public.dealers, public.dealer_users, public.leads to authenticated;
grant execute on function public.is_active_dealer_member(uuid) to authenticated;

-- Synthetic data: dealership A (member + admin), dealership B, one HGI admin.
insert into public.dealers (id, company_name, slug, primary_color) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Sample Doors A (TEST ONLY)', 'sample-a', '#0d666c'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'Sample Doors B (TEST ONLY)', 'sample-b', '#123456');
insert into public.dealer_users (user_id, dealer_id, role) values
  ('11111111-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-000000000001', 'member'),
  ('22222222-0000-4000-8000-00000000000b', 'aaaaaaaa-0000-4000-8000-000000000001', 'dealer_admin'),
  ('33333333-0000-4000-8000-00000000000c', 'bbbbbbbb-0000-4000-8000-000000000002', 'dealer_admin');
insert into public.home_guard_admins (user_id) values ('44444444-0000-4000-8000-00000000000d');
insert into public.leads (dealer_id, first_name) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Alex'), ('bbbbbbbb-0000-4000-8000-000000000002', 'Blair');

create table public.harness_results (check_name text primary key, value text not null);
grant insert on public.harness_results to authenticated;
-- results are written by the superuser after each probe

-- ---- Dealer Member of A ----
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-0000-4000-8000-00000000000a', false) as jwt_sub \gset
create temporary table member_probe as
select
  (select count(*) from public.dealers)::text as dealers_visible,
  (select string_agg(slug, ',' order by slug) from public.dealers) as dealer_slugs,
  (select count(*) from public.leads)::text as leads_visible,
  (select string_agg(first_name, ',') from public.leads) as lead_names,
  (select count(*) from public.dealer_users)::text as memberships_visible;
with updated as (update public.dealers set primary_color = '#ff0000', company_name = 'hacked' returning 1)
  select count(*)::text as member_dealer_updates from updated \gset
with updated as (update public.dealers set primary_color = '#ff0000' where id = 'bbbbbbbb-0000-4000-8000-000000000002' returning 1)
  select count(*)::text as member_other_dealer_updates from updated \gset
with removed as (delete from public.leads returning 1) select count(*)::text as member_lead_deletes from removed \gset
with changed as (update public.leads set status = 'closed' returning 1) select count(*)::text as member_lead_updates from changed \gset
with changed as (update public.dealer_users set role = 'dealer_admin' returning 1) select count(*)::text as member_role_escalations from changed \gset
do $$ begin
  begin
    insert into public.dealers (id, company_name, slug) values (gen_random_uuid(), 'x', 'x-member');
    raise exception 'member dealer insert was accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
insert into public.harness_results select 'member_dealers_visible', dealers_visible from member_probe;
insert into public.harness_results select 'member_dealer_slugs', dealer_slugs from member_probe;
insert into public.harness_results select 'member_leads_visible', leads_visible from member_probe;
insert into public.harness_results select 'member_lead_names', lead_names from member_probe;
insert into public.harness_results select 'member_memberships_visible', memberships_visible from member_probe;
insert into public.harness_results values
  ('member_dealer_updates', :'member_dealer_updates'),
  ('member_other_dealer_updates', :'member_other_dealer_updates'),
  ('member_lead_deletes', :'member_lead_deletes'),
  ('member_lead_updates', :'member_lead_updates'),
  ('member_role_escalations', :'member_role_escalations'),
  ('member_dealer_insert', 'rejected');

-- ---- Dealer Admin of A: still cannot write the dealers table directly (writes go through the gated RPCs) ----
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-0000-4000-8000-00000000000b', false) as jwt_sub \gset
with updated as (update public.dealers set primary_color = '#ff0000' returning 1) select count(*)::text as admin_direct_updates from updated \gset
reset role;
insert into public.harness_results values ('dealer_admin_direct_updates', :'admin_direct_updates');

-- ---- HGI admin: keeps full read and update ----
set role authenticated;
select set_config('request.jwt.claim.sub', '44444444-0000-4000-8000-00000000000d', false) as jwt_sub \gset
select (select count(*) from public.dealers)::text as hgi_dealers, (select count(*) from public.leads)::text as hgi_leads \gset
begin;
with updated as (update public.dealers set primary_color = '#00ff00' returning 1) select count(*)::text as hgi_updates from updated \gset
rollback;
reset role;
insert into public.harness_results values ('hgi_dealers_visible', :'hgi_dealers'), ('hgi_leads_visible', :'hgi_leads'), ('hgi_updates', :'hgi_updates');

-- Nothing was changed by the member or the dealer admin.
insert into public.harness_results select 'dealer_colors_after', string_agg(slug || '=' || primary_color || '/' || company_name, ',' order by slug) from public.dealers;
insert into public.harness_results select 'roles_after', string_agg(role, ',' order by user_id) from public.dealer_users;

\pset format unaligned
\pset tuples_only on
select check_name || '=' || value from public.harness_results order by check_name;
