-- Isolated database only. Requires inactive_dealer_access_fixture.sql first.
-- Never run this against the live Supabase project.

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

\ir ../proposed/NOT_APPLIED_20261130010000_dealer_onboarding_checklist.sql

insert into test_results (name, ok, detail) values
  ('home guard admin can save and read a manual check',
    public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select version::text || ':' || completed::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'workflows', true, 0)$q$) = '1:true'
    and public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select completed::text from public.dealer_onboarding_checklist where item_key = 'workflows'$q$) = 'true',
    ''),
  ('a stale version does not overwrite the saved check',
    public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select conflict::text || ':' || completed::text || ':' || version::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'workflows', false, 0)$q$) = 'true:true:1'
    and public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select completed::text from public.dealer_onboarding_checklist where item_key = 'workflows'$q$) = 'true',
    ''),
  ('the same admin can change the check with the current version',
    public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select version::text || ':' || completed::text || ':' || conflict::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'workflows', false, 1)$q$) = '2:false:false',
    ''),
  ('dealer admin cannot read or save the checklist',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select count(*)::text from public.dealer_onboarding_checklist$q$) = '0'
    and public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select completed::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'lead-routing', true, 0)$q$) ilike '%Home Guard admin%',
    ''),
  ('dealer member cannot read or save the checklist',
    public.test_as('33333333-3333-4333-8333-333333333333', 'authenticated', $q$select count(*)::text from public.dealer_onboarding_checklist$q$) = '0'
    and public.test_as('33333333-3333-4333-8333-333333333333', 'authenticated', $q$select completed::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'lead-routing', true, 0)$q$) ilike '%Home Guard admin%',
    ''),
  ('anonymous visitors cannot read the checklist',
    public.test_as('00000000-0000-4000-8000-000000000000', 'anon', $q$select count(*)::text from public.dealer_onboarding_checklist$q$) ilike '%permission denied%',
    ''),
  ('a dealer field name cannot be stored as a manual check',
    public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select completed::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'company-details', true, 0)$q$) ilike '%cannot be saved%',
    '');

\ir ../proposed/NOT_APPLIED_20261130010000_dealer_onboarding_checklist_rollback.sql

insert into test_results (name, ok, detail) values
  ('rollback removes the shared checklist',
    to_regclass('public.dealer_onboarding_checklist') is null
    and to_regprocedure('public.set_dealer_onboarding_check(uuid, text, boolean, integer)') is null
    and to_regprocedure('public.is_home_guard_admin()') is null,
    '');

\ir ../proposed/NOT_APPLIED_20261130010000_dealer_onboarding_checklist.sql

insert into test_results (name, ok, detail) values
  ('the checklist can be created again after rollback',
    public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$select completed::text from public.set_dealer_onboarding_check('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'lead-routing', true, 0)$q$) = 'true',
    '');

do $$
declare
  failed text;
begin
  select string_agg(name || ' :: ' || detail, E'\n' order by name)
    into failed
  from test_results
  where not ok;
  if failed is not null then
    raise exception E'dealer onboarding checklist tests failed:\n%', failed;
  end if;
  raise notice 'dealer onboarding checklist tests passed (% checks)', (select count(*) from test_results);
end $$;
