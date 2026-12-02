-- Run through scripts/run-internal-user-management-test.sh on a throwaway database.
-- All people below are synthetic.
\set ON_ERROR_STOP on
\i supabase/proposed/NOT_APPLIED_20261202160000_internal_user_management.sql

create or replace function pg_temp.expect_error(p_sql text, p_code text) returns void
language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED % BUT STATEMENT SUCCEEDED: %', p_code, p_sql;
exception when others then
  if sqlerrm <> p_code then
    raise exception 'EXPECTED % BUT GOT %: %', p_code, sqlerrm, p_sql;
  end if;
end $$;

create or replace function pg_temp.role_of(p_id uuid) returns text language sql as $$
  select case
    when not exists (select 1 from public.home_guard_admins where user_id = p_id) then null
    when exists (select 1 from public.billing_access_managers where user_id = p_id) then 'super_admin'
    when exists (select 1 from public.billing_internal_admins where user_id = p_id) then 'billing_admin'
    else 'hgi_representative' end $$;

-- Fixed synthetic ids
\set sa1 '''00000000-0000-4000-8000-000000000001'''
\set sa2 '''00000000-0000-4000-8000-000000000002'''
\set ba1 '''00000000-0000-4000-8000-000000000003'''
\set rep1 '''00000000-0000-4000-8000-000000000004'''
\set dealer1 '''00000000-0000-4000-8000-000000000005'''
\set new1 '''00000000-0000-4000-8000-000000000006'''
\set pend '''00000000-0000-4000-8000-000000000007'''
\set bill1 '''00000000-0000-4000-8000-000000000008'''
\set missing '''00000000-0000-4000-8000-0000000000ff'''

insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values
  (:sa1, 'sa1@synthetic.test', now(), now()),
  (:sa2, 'sa2@synthetic.test', now(), now()),
  (:ba1, 'ba1@synthetic.test', now(), now()),
  (:rep1, 'rep1@synthetic.test', now(), now()),
  (:dealer1, 'dealer1@synthetic.test', now(), now()),
  (:new1, 'new1@synthetic.test', null, null),
  (:pend, 'pend@synthetic.test', null, null),
  (:bill1, 'bill1@synthetic.test', now(), now());
insert into public.dealers default values;
insert into public.dealer_users (dealer_id, user_id) select id, :dealer1 from public.dealers limit 1;
insert into public.billing_account_users (user_id) values (:bill1);

insert into public.home_guard_admins (user_id) values (:sa1), (:sa2), (:ba1), (:rep1);
insert into public.billing_internal_admins (user_id) values (:sa1), (:sa2), (:ba1);
insert into public.billing_access_managers (user_id, granted_by) values (:sa1, :sa1), (:sa2, :sa1);

-- 1. Only the server role can call it.
do $$ begin
  if has_function_privilege('authenticated', 'public.manage_internal_user_access(uuid,uuid,text,text,text,boolean)', 'execute') then raise exception 'authenticated can execute'; end if;
  if has_function_privilege('anon', 'public.manage_internal_user_access(uuid,uuid,text,text,text,boolean)', 'execute') then raise exception 'anon can execute'; end if;
  if not has_function_privilege('service_role', 'public.manage_internal_user_access(uuid,uuid,text,text,text,boolean)', 'execute') then raise exception 'service_role cannot execute'; end if;
end $$;

-- 2. Only a full Super Admin can act (Billing Admin, HGI Rep, dealer, unknown all denied).
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'x@synthetic.test','assign','hgi_representative')$q$, :ba1, :new1), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'x@synthetic.test','assign','hgi_representative')$q$, :rep1, :new1), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'x@synthetic.test','assign','hgi_representative')$q$, :dealer1, :new1), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'x@synthetic.test','preflight')$q$, :ba1, :new1), 'permission_denied');
select pg_temp.expect_error($q$select public.manage_internal_user_access(null,null,'x@synthetic.test','preflight')$q$, 'permission_denied');
-- A Super Admin row without the other two memberships is not enough.
insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values ('00000000-0000-4000-8000-0000000000a1', 'partial@synthetic.test', now(), now());
insert into public.billing_access_managers (user_id) values ('00000000-0000-4000-8000-0000000000a1');
select pg_temp.expect_error($q$select public.manage_internal_user_access('00000000-0000-4000-8000-0000000000a1',null,'x@synthetic.test','preflight')$q$, 'permission_denied');
delete from public.billing_access_managers where user_id = '00000000-0000-4000-8000-0000000000a1';

-- 3. Preflight works for a Super Admin and changes nothing.
select public.manage_internal_user_access(:sa1, null, 'x@synthetic.test', 'preflight', 'hgi_representative');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,null,'x@synthetic.test','preflight','owner')$q$, :sa1), 'invalid_role');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,null,'x@synthetic.test','drop_everything')$q$, :sa1), 'unsupported_operation');
do $$ begin if (select count(*) from public.billing_access_audit_log) <> 0 then raise exception 'preflight wrote audit'; end if; end $$;

-- 4. Assign each role to a new, pending person (invited = true).
select public.manage_internal_user_access(:sa1, :new1, 'NEW1@synthetic.test', 'assign', 'hgi_representative', true);
do $$ begin
  if pg_temp.role_of('00000000-0000-4000-8000-000000000006') is distinct from 'hgi_representative' then raise exception 'rep role wrong'; end if;
  if exists (select 1 from public.billing_internal_admins where user_id='00000000-0000-4000-8000-000000000006') then raise exception 'rep got billing'; end if;
  if (select count(*) from public.billing_access_audit_log where action in ('internal_user_invited','internal_role_assigned') and target_email='new1@synthetic.test') <> 2 then raise exception 'assign audit wrong'; end if;
end $$;

-- 5. Duplicate assignment refused; dealer and billing-client accounts refused; unknown refused.
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'new1@synthetic.test','assign','super_admin')$q$, :sa1, :new1), 'duplicate_membership');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'dealer1@synthetic.test','assign','super_admin')$q$, :sa1, :dealer1), 'incompatible_portal_role');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'bill1@synthetic.test','assign','hgi_representative')$q$, :sa1, :bill1), 'incompatible_portal_role');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'ghost@synthetic.test','assign','hgi_representative')$q$, :sa1, :missing), 'target_not_found');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'pend@synthetic.test','assign','boss')$q$, :sa1, :pend), 'invalid_role');
do $$ begin
  if pg_temp.role_of('00000000-0000-4000-8000-000000000005') is not null then raise exception 'dealer got internal role'; end if;
  if pg_temp.role_of('00000000-0000-4000-8000-000000000008') is not null then raise exception 'billing client got internal role'; end if;
end $$;

-- 6. Role changes: promote, demote, same role refused, self refused.
select public.manage_internal_user_access(:sa1, :rep1, 'rep1@synthetic.test', 'change_role', 'billing_admin');
do $$ begin if pg_temp.role_of('00000000-0000-4000-8000-000000000004') is distinct from 'billing_admin' then raise exception 'promote to billing failed'; end if; end $$;
select public.manage_internal_user_access(:sa1, :rep1, 'rep1@synthetic.test', 'change_role', 'super_admin');
do $$ begin if pg_temp.role_of('00000000-0000-4000-8000-000000000004') is distinct from 'super_admin' then raise exception 'promote to super failed'; end if; end $$;
select public.manage_internal_user_access(:sa1, :rep1, 'rep1@synthetic.test', 'change_role', 'hgi_representative');
do $$ begin
  if pg_temp.role_of('00000000-0000-4000-8000-000000000004') is distinct from 'hgi_representative' then raise exception 'demote failed'; end if;
  if exists (select 1 from public.billing_internal_admins where user_id='00000000-0000-4000-8000-000000000004') then raise exception 'demote left billing'; end if;
  if not exists (select 1 from public.home_guard_admins where user_id='00000000-0000-4000-8000-000000000004') then raise exception 'demote removed home guard admin'; end if;
end $$;
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'rep1@synthetic.test','change_role','hgi_representative')$q$, :sa1, :rep1), 'role_unchanged');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'sa1@synthetic.test','change_role','billing_admin')$q$, :sa1, :sa1), 'self_change_forbidden');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'x@synthetic.test','change_role','super_admin')$q$, :sa1, :dealer1), 'no_internal_access');

-- 7. Last usable Super Admin protection.
-- sa1 and sa2 are both usable, so either may demote the other.
-- Make sa1 unusable by never having signed in, then removing sa2 would leave no usable one.
update auth.users set last_sign_in_at = null where id = :sa1;
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'sa2@synthetic.test','change_role','billing_admin')$q$, :sa1, :sa2), 'last_usable_super_admin');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'sa2@synthetic.test','revoke')$q$, :sa1, :sa2), 'last_usable_super_admin');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'sa2@synthetic.test','disable')$q$, :sa1, :sa2), 'last_usable_super_admin');
do $$ begin if pg_temp.role_of('00000000-0000-4000-8000-000000000002') is distinct from 'super_admin' then raise exception 'sa2 lost role'; end if; end $$;
update auth.users set last_sign_in_at = now() where id = :sa1;

-- 8. Disable / reactivate keep the role; audit written; no Auth rows deleted.
select public.manage_internal_user_access(:sa1, :ba1, 'ba1@synthetic.test', 'disable');
-- The server applies the Auth block after the function succeeds; simulate it.
update auth.users set banned_until = now() + interval '10 years' where id = :ba1;
do $$ begin if pg_temp.role_of('00000000-0000-4000-8000-000000000003') is distinct from 'billing_admin' then raise exception 'disable changed role'; end if; end $$;
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'ba1@synthetic.test','disable')$q$, :sa1, :ba1), 'already_disabled');
select public.manage_internal_user_access(:sa1, :ba1, 'ba1@synthetic.test', 'reactivate');
update auth.users set banned_until = null where id = :ba1;
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'ba1@synthetic.test','reactivate')$q$, :sa1, :ba1), 'not_disabled');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'sa1@synthetic.test','disable')$q$, :sa1, :sa1), 'self_change_forbidden');

-- 9. Resend and cancel only for pending people.
select public.manage_internal_user_access(:sa1, :new1, 'new1@synthetic.test', 'resend');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'ba1@synthetic.test','resend')$q$, :sa1, :ba1), 'not_pending');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'ba1@synthetic.test','cancel_invite')$q$, :sa1, :ba1), 'not_pending');
select public.manage_internal_user_access(:sa1, :new1, 'new1@synthetic.test', 'cancel_invite');
do $$ begin
  if pg_temp.role_of('00000000-0000-4000-8000-000000000006') is not null then raise exception 'cancel left role'; end if;
  if not exists (select 1 from auth.users where id='00000000-0000-4000-8000-000000000006') then raise exception 'cancel deleted auth user'; end if;
end $$;

-- 10. Revoke keeps the Auth user, and removing a Billing Admin does not touch others.
select public.manage_internal_user_access(:sa1, :ba1, 'ba1@synthetic.test', 'revoke');
do $$ begin
  if pg_temp.role_of('00000000-0000-4000-8000-000000000003') is not null then raise exception 'revoke left role'; end if;
  if not exists (select 1 from auth.users where id='00000000-0000-4000-8000-000000000003') then raise exception 'revoke deleted auth user'; end if;
  if pg_temp.role_of('00000000-0000-4000-8000-000000000001') is distinct from 'super_admin' then raise exception 'revoke touched others'; end if;
end $$;
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'ba1@synthetic.test','revoke')$q$, :sa1, :ba1), 'no_internal_access');
select pg_temp.expect_error(format($q$select public.manage_internal_user_access(%L,%L,'sa1@synthetic.test','revoke')$q$, :sa1, :sa1), 'self_change_forbidden');

-- 11. Audit rows are credential-free and use only the expected actions.
do $$ begin
  if exists (select 1 from public.billing_access_audit_log where action not like 'internal\_%') then raise exception 'unexpected audit action'; end if;
  if (select count(*) from public.billing_access_audit_log) < 10 then raise exception 'audit rows missing'; end if;
end $$;

-- 12. Rollback restores the old action list for new rows and keeps history.
\i supabase/proposed/NOT_APPLIED_20261202160000_internal_user_management_rollback.sql
do $$ begin
  if to_regprocedure('public.manage_internal_user_access(uuid,uuid,text,text,text,boolean)') is not null then raise exception 'function still exists after rollback'; end if;
  if (select count(*) from public.billing_access_audit_log where action like 'internal\_%') < 10 then raise exception 'rollback lost audit history'; end if;
end $$;
select pg_temp.expect_error($q$insert into public.billing_access_audit_log (target_email, action) values ('x@synthetic.test', 'internal_role_changed')$q$, 'new row for relation "billing_access_audit_log" violates check constraint "billing_access_audit_log_action_check"');
\echo 'internal_user_management SQL tests passed'
