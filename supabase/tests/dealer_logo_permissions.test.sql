-- Isolated database only. Requires inactive_dealer_access_fixture.sql first.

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
  perform set_config('request.headers', json_build_object('host', 'example.supabase.co')::text, true);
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
  ('33333333-3333-4333-8333-333333333333'),
  ('44444444-4444-4444-8444-444444444444'),
  ('55555555-5555-4555-8555-555555555555'),
  ('66666666-6666-4666-8666-666666666666');

insert into public.dealers (id, company_name, slug, is_active) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Active Doors', 'active-doors', true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Paused Doors', 'paused-doors', false),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Other Doors', 'other-doors', true);

insert into public.home_guard_admins (user_id) values ('11111111-1111-4111-8111-111111111111');

insert into public.dealer_users (user_id, dealer_id, role) values
  ('22222222-2222-4222-8222-222222222222', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'dealer_admin'),
  ('33333333-3333-4333-8333-333333333333', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'dealer_member'),
  ('44444444-4444-4444-8444-444444444444', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'dealer_admin'),
  ('55555555-5555-4555-8555-555555555555', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'dealer_member'),
  ('66666666-6666-4666-8666-666666666666', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'dealer_admin');

insert into storage.objects (id, bucket_id, name) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11', 'dealer-logos', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/logo.png'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa12', 'dealer-logos', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/logo-light.png'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11', 'dealer-logos', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/logo.png'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccc11', 'dealer-logos', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/logo.png');

create table logo_function_before as
select pg_get_functiondef(p.oid) as def
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'update_my_dealer_profile';

create table logo_policy_before as
select schemaname, tablename, policyname, cmd, qual, with_check
from pg_policies
where schemaname = 'storage' and tablename = 'objects';

create table logo_all_policy_before as
select schemaname, tablename, policyname, cmd, qual, with_check
from pg_policies
where schemaname in ('public', 'storage');

create table logo_privilege_before as
select
  pg_get_userbyid(p.proowner) as owner,
  p.prosecdef,
  p.proconfig::text as proconfig,
  p.proacl::text as proacl,
  obj_description(p.oid, 'pg_proc') as comment
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'update_my_dealer_profile';

create table logo_relation_grant_before as
select n.nspname, c.relname, c.relacl::text as relacl
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r'
  and (
    (n.nspname = 'public' and c.relname in ('dealers', 'dealer_users', 'home_guard_admins', 'leads'))
    or (n.nspname = 'storage' and c.relname = 'objects')
  );

\ir ../proposed/NOT_APPLIED_20261130000000_dealer_logo_permissions.sql

insert into test_results (name, ok, detail) values
  ('active admin deletes only their own logo',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$delete from storage.objects where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/logo.png' returning 'deleted'$q$) = 'deleted'
    and public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$delete from storage.objects where name = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/logo.png' returning 'deleted'$q$) = ''
    and exists (select 1 from storage.objects where name = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/logo.png'),
    ''),
  ('member cannot delete a logo',
    public.test_as('33333333-3333-4333-8333-333333333333', 'authenticated', $q$delete from storage.objects where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/logo-light.png' returning 'deleted'$q$) = ''
    and exists (select 1 from storage.objects where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/logo-light.png'),
    ''),
  ('paused admin cannot delete a logo',
    public.test_as('44444444-4444-4444-8444-444444444444', 'authenticated', $q$delete from storage.objects where name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/logo.png' returning 'deleted'$q$) = ''
    and exists (select 1 from storage.objects where name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/logo.png'),
    ''),
  ('home guard admin can delete a logo',
    public.test_as('11111111-1111-4111-8111-111111111111', 'authenticated', $q$delete from storage.objects where name = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/logo.png' returning 'deleted'$q$) = 'deleted',
    ''),
  ('own logo url is accepted',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select (public.update_my_dealer_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Active Doors', null, null, null, null, null, null, null, null, null, null, 'https://example.supabase.co/storage/v1/object/public/dealer-logos/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/logo.png', '')).logo_url$q$) = 'https://example.supabase.co/storage/v1/object/public/dealer-logos/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/logo.png',
    ''),
  ('external logo url is rejected',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select (public.update_my_dealer_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Active Doors', null, null, null, null, null, null, null, null, null, null, 'https://evil.example/logo.png', '')).company_name$q$) ilike '%logo folder%',
    ''),
  ('another dealer logo url is rejected',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select (public.update_my_dealer_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Active Doors', null, null, null, null, null, null, null, null, null, null, 'https://example.supabase.co/storage/v1/object/public/dealer-logos/cccccccc-cccc-4ccc-8ccc-cccccccccccc/logo.png', '')).company_name$q$) ilike '%logo folder%',
    ''),
  ('member cannot save a logo url',
    public.test_as('33333333-3333-4333-8333-333333333333', 'authenticated', $q$select (public.update_my_dealer_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Nope', null, null, null, null, null, null, null, null, null, null, '', '')).company_name$q$) ilike '%Dealer Admin%',
    ''),
  ('paused admin cannot save a logo url',
    public.test_as('44444444-4444-4444-8444-444444444444', 'authenticated', $q$select (public.update_my_dealer_profile('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Paused Doors', null, null, null, null, null, null, null, null, null, null, '', '')).company_name$q$) ilike '%unavailable%',
    ''),
  ('clearing the logo url is allowed',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select coalesce((public.update_my_dealer_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Active Doors', null, null, null, null, null, null, null, null, null, null, '', '')).logo_url, 'cleared')$q$) = 'cleared',
    '');

\ir ../proposed/NOT_APPLIED_20261130000000_dealer_logo_permissions_rollback.sql

insert into test_results (name, ok, detail)
select 'logo rollback restores the profile function',
  (select def from logo_function_before) = (
    select pg_get_functiondef(p.oid)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_my_dealer_profile'
  ),
  'function text differs';

insert into test_results (name, ok, detail)
select 'logo rollback restores profile privileges',
  exists (
    select 1
    from logo_privilege_before before
    join pg_proc p on p.proname = 'update_my_dealer_profile'
    join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
    where pg_get_userbyid(p.proowner) = before.owner
      and p.prosecdef = before.prosecdef
      and p.proconfig::text is not distinct from before.proconfig
      and p.proacl::text is not distinct from before.proacl
      and obj_description(p.oid, 'pg_proc') is not distinct from before.comment
      and p.proacl::text like '%anon=%'
      and p.proacl::text like '%authenticated=%'
      and p.proacl::text like '%service_role=%'
      and p.proacl::text !~ '(^|[{,])='
  ),
  coalesce((
    select p.proacl::text
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_my_dealer_profile'
  ), 'missing profile privileges');

insert into test_results (name, ok, detail)
select 'logo rollback restores table and storage grants',
  not exists (
    select nspname, relname, relacl from logo_relation_grant_before
    except
    select n.nspname, c.relname, c.relacl::text
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r'
      and (
        (n.nspname = 'public' and c.relname in ('dealers', 'dealer_users', 'home_guard_admins', 'leads'))
        or (n.nspname = 'storage' and c.relname = 'objects')
      )
  )
  and not exists (
    select n.nspname, c.relname, c.relacl::text
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r'
      and (
        (n.nspname = 'public' and c.relname in ('dealers', 'dealer_users', 'home_guard_admins', 'leads'))
        or (n.nspname = 'storage' and c.relname = 'objects')
      )
    except
    select nspname, relname, relacl from logo_relation_grant_before
  ),
  'table or storage grants differ';

insert into test_results (name, ok, detail)
select 'logo rollback removes the dealer delete policy and restores the others',
  not exists (select 1 from pg_policies where policyname = 'Dealer admins can delete their own dealer logo')
  and not exists (
    select schemaname, tablename, policyname, cmd, qual, with_check from logo_policy_before
    except
    select schemaname, tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'storage'
  ),
  'storage policies differ';

insert into test_results (name, ok, detail) values
  ('after rollback an external logo url is accepted again',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select (public.update_my_dealer_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Active Doors', null, null, null, null, null, null, null, null, null, null, 'https://evil.example/logo.png', '')).logo_url$q$) = 'https://evil.example/logo.png',
    '');

\ir ../proposed/NOT_APPLIED_20261130000000_dealer_logo_permissions.sql

insert into test_results (name, ok, detail) values
  ('second apply rejects an external logo url again',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select (public.update_my_dealer_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Active Doors', null, null, null, null, null, null, null, null, null, null, 'https://evil.example/logo.png', '')).company_name$q$) ilike '%logo folder%',
    '');

-- Return to the fixture, then apply A and B in that order.
\ir ../proposed/NOT_APPLIED_20261130000000_dealer_logo_permissions_rollback.sql
\ir ../proposed/NOT_APPLIED_20261127000000_block_inactive_dealer_portal_access.sql
\ir ../proposed/NOT_APPLIED_20261130000000_dealer_logo_permissions.sql

insert into test_results (name, ok, detail) values
  ('both proposals together still let an active admin delete only their own logo',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$delete from storage.objects where name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/logo-light.png' returning 'deleted'$q$) = 'deleted'
    and public.test_as('44444444-4444-4444-8444-444444444444', 'authenticated', $q$delete from storage.objects where name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/logo.png' returning 'deleted'$q$) = ''
    and exists (select 1 from storage.objects where name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/logo.png'),
    '');

\ir ../proposed/NOT_APPLIED_20261130000000_dealer_logo_permissions_rollback.sql
\ir ../proposed/NOT_APPLIED_20261127000000_block_inactive_dealer_portal_access_rollback.sql

insert into test_results (name, ok, detail)
select 'after A then B, rolling back B then A restores profile privileges',
  exists (
    select 1
    from logo_privilege_before before
    join pg_proc p on p.proname = 'update_my_dealer_profile'
    join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
    where pg_get_userbyid(p.proowner) = before.owner
      and p.prosecdef = before.prosecdef
      and p.proconfig::text is not distinct from before.proconfig
      and p.proacl::text is not distinct from before.proacl
      and obj_description(p.oid, 'pg_proc') is not distinct from before.comment
      and p.proacl::text like '%anon=%'
      and p.proacl::text like '%authenticated=%'
      and p.proacl::text like '%service_role=%'
      and p.proacl::text !~ '(^|[{,])='
  ),
  coalesce((
    select p.proacl::text
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_my_dealer_profile'
  ), 'missing profile privileges');

insert into test_results (name, ok, detail)
select 'after A then B, rolling back B then A restores table and storage grants',
  not exists (
    select nspname, relname, relacl from logo_relation_grant_before
    except
    select n.nspname, c.relname, c.relacl::text
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r'
      and (
        (n.nspname = 'public' and c.relname in ('dealers', 'dealer_users', 'home_guard_admins', 'leads'))
        or (n.nspname = 'storage' and c.relname = 'objects')
      )
  )
  and not exists (
    select n.nspname, c.relname, c.relacl::text
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r'
      and (
        (n.nspname = 'public' and c.relname in ('dealers', 'dealer_users', 'home_guard_admins', 'leads'))
        or (n.nspname = 'storage' and c.relname = 'objects')
      )
    except
    select nspname, relname, relacl from logo_relation_grant_before
  ),
  'table or storage grants differ';

insert into test_results (name, ok, detail)
select 'after A then B, rolling back B then A restores every policy',
  not exists (
    select schemaname, tablename, policyname, cmd, qual, with_check from logo_all_policy_before
    except
    select schemaname, tablename, policyname, cmd, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
  )
  and not exists (
    select schemaname, tablename, policyname, cmd, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
    except
    select schemaname, tablename, policyname, cmd, qual, with_check from logo_all_policy_before
  ),
  'policies differ';

\ir ../proposed/NOT_APPLIED_20261127000000_block_inactive_dealer_portal_access.sql
\ir ../proposed/NOT_APPLIED_20261130000000_dealer_logo_permissions.sql

insert into test_results (name, ok, detail) values
  ('reapplying A then B rejects an external logo and hides a paused dealership',
    public.test_as('22222222-2222-4222-8222-222222222222', 'authenticated', $q$select (public.update_my_dealer_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Active Doors', null, null, null, null, null, null, null, null, null, null, 'https://evil.example/logo.png', '')).company_name$q$) ilike '%logo folder%'
    and public.test_as('44444444-4444-4444-8444-444444444444', 'authenticated', 'select count(*)::text from public.dealers') = '0',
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
    raise exception E'dealer logo permission tests failed:\n%', failed;
  end if;
  raise notice 'dealer logo permission tests passed (% checks)', (select count(*) from test_results);
end $$;
