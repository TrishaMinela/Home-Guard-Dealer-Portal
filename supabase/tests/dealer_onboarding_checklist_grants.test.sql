-- Isolated database only. Requires inactive_dealer_access_fixture.sql first.
-- Mirrors Supabase's default grants, then the live checklist migration, then the tighten file.
-- Never run this against the live Supabase project.

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create table if not exists test_results (
  name text primary key,
  ok boolean not null,
  detail text not null default ''
);

create or replace function public.test_as(p_uid uuid, p_role text, p_sql text)
returns text
language plpgsql
as $$
declare
  result text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid)::text, true);
  execute format('set local role %I', p_role);
  execute p_sql into result;
  execute 'reset role';
  return coalesce(result, '');
exception when others then
  begin
    execute 'reset role';
  exception when others then
    null;
  end;
  return sqlstate || ' ' || sqlerrm;
end;
$$;

insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222'),
  ('33333333-3333-4333-8333-333333333333');

insert into public.dealers (id, company_name, slug, is_active) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Active Doors', 'active-doors', true);

insert into public.home_guard_admins (user_id) values ('11111111-1111-4111-8111-111111111111');

insert into public.dealer_users (user_id, dealer_id, role) values
  ('22222222-2222-4222-8222-222222222222', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'dealer_admin'),
  ('33333333-3333-4333-8333-333333333333', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'dealer_member');

\ir ../migrations/20261130173253_dealer_onboarding_checklist.sql

create table checklist_acl_before as
select 'table'::text as kind, c.relname as name, ''::text as args, c.relacl::text as acl
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'dealer_onboarding_checklist'
union all
select 'function', p.proname, pg_get_function_identity_arguments(p.oid), p.proacl::text
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('is_home_guard_admin', 'touch_dealer_onboarding_checklist', 'set_dealer_onboarding_check');

insert into test_results (name, ok, detail)
select 'live-style grants include truncate for signed-in users only',
  has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'TRUNCATE')
  and has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'REFERENCES')
  and has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'TRIGGER')
  and not has_table_privilege('anon', 'public.dealer_onboarding_checklist', 'SELECT')
  and not has_table_privilege('service_role', 'public.dealer_onboarding_checklist', 'SELECT')
  and not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S' and c.relname like '%onboarding%'
  ),
  'the mirrored live grants were not what the review described';

\ir ../proposed/NOT_APPLIED_20261130180500_dealer_onboarding_checklist_tighten_grants.sql

insert into test_results (name, ok, detail) values
  ('home guard admin can read, check, uncheck, and see a conflict',
    public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select version::text || ':' || completed::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'workflows', true, 0)$q$) = '1:true'
    and public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select completed::text from public.dealer_onboarding_checklist where item_key = 'workflows'$q$) = 'true'
    and public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select version::text || ':' || completed::text || ':' || conflict::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'workflows', false, 1)$q$) = '2:false:false'
    and public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select conflict::text || ':' || completed::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'workflows', true, 1)$q$) = 'true:false',
    ''),
  ('signed-in users cannot empty or change the checklist directly',
    not has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'TRUNCATE')
    and not has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'REFERENCES')
    and not has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'TRIGGER')
    and not has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'INSERT')
    and not has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'DELETE')
    and has_table_privilege('authenticated', 'public.dealer_onboarding_checklist', 'SELECT')
    and public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$truncate table public.dealer_onboarding_checklist$q$) ilike '%permission denied%',
    ''),
  ('dealer admin, member, anon, and the server role cannot read or save checks',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select count(*)::text from public.dealer_onboarding_checklist$q$) = '0'
    and public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select completed::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'lead-routing', true, 0)$q$) ilike '%Home Guard admin%'
    and public.test_as('33333333-3333-4333-8333-333333333333', 'authenticated', $q$select count(*)::text from public.dealer_onboarding_checklist$q$) = '0'
    and public.test_as('33333333-3333-4333-8333-333333333333', 'authenticated', $q$select completed::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'lead-routing', true, 0)$q$) ilike '%Home Guard admin%'
    and public.test_as('00000000-0000-4000-8000-000000000000', 'anon', $q$select count(*)::text from public.dealer_onboarding_checklist$q$) ilike '%permission denied%'
    and public.test_as('00000000-0000-4000-8000-000000000000', 'service_role', $q$select count(*)::text from public.dealer_onboarding_checklist$q$) ilike '%permission denied%',
    '');

\ir ../proposed/NOT_APPLIED_20261130180500_dealer_onboarding_checklist_tighten_grants_rollback.sql

insert into test_results (name, ok, detail)
select 'rollback restores the exact checklist privileges',
  not exists (
    select kind, name, args, acl from checklist_acl_before
    except
    (
      select 'table', c.relname, '', c.relacl::text
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'dealer_onboarding_checklist'
      union all
      select 'function', p.proname, pg_get_function_identity_arguments(p.oid), p.proacl::text
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('is_home_guard_admin', 'touch_dealer_onboarding_checklist', 'set_dealer_onboarding_check')
    )
  )
  and not exists (
    (
      select 'table', c.relname, '', c.relacl::text
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'dealer_onboarding_checklist'
      union all
      select 'function', p.proname, pg_get_function_identity_arguments(p.oid), p.proacl::text
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('is_home_guard_admin', 'touch_dealer_onboarding_checklist', 'set_dealer_onboarding_check')
    )
    except
    select kind, name, args, acl from checklist_acl_before
  ),
  coalesce((
    select string_agg(kind || ' ' || name || ' ' || coalesce(acl, 'null'), ' | ')
    from (
      select 'table' as kind, c.relname as name, c.relacl::text as acl
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'dealer_onboarding_checklist'
    ) current_acl
  ), 'missing');

do $$
declare
  failed text;
begin
  select string_agg(name || ' :: ' || detail, E'\n' order by name)
    into failed
  from test_results
  where not ok;
  if failed is not null then
    raise exception E'checklist grant tests failed:\n%', failed;
  end if;
  raise notice 'checklist grant tests passed (% checks)', (select count(*) from test_results);
end $$;
