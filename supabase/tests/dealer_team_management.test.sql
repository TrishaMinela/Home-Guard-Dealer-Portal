-- Run through scripts/run-dealer-team-management-test.sh on a throwaway database.
-- All people and dealerships below are synthetic.
\set ON_ERROR_STOP on
\o /dev/null

create or replace function pg_temp.expect_error(p_sql text, p_code text) returns void
language plpgsql as $$
declare
  v_succeeded boolean := false;
begin
  begin
    execute p_sql;
    v_succeeded := true;
  exception when others then
    if position(p_code in sqlerrm) = 0 then
      raise exception 'EXPECTED % BUT GOT %: %', p_code, sqlerrm, p_sql;
    end if;
  end;
  if v_succeeded then
    raise exception 'EXPECTED % BUT STATEMENT SUCCEEDED: %', p_code, p_sql;
  end if;
end $$;
create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'CHECK FAILED: %', p_label; end if; end $$;

\set dA '''aaaaaaaa-0000-4000-8000-000000000001'''
\set dB '''bbbbbbbb-0000-4000-8000-000000000001'''
\set dC '''cccccccc-0000-4000-8000-000000000001'''
\set dD '''dddddddd-0000-4000-8000-000000000001'''
\set dE '''eeeeeeee-0000-4000-8000-000000000001'''
\set dF '''ffffffff-0000-4000-8000-000000000001'''
\set aAdmin1 '''00000000-0000-4000-8000-0000000000a1'''
\set aAdmin2 '''00000000-0000-4000-8000-0000000000a2'''
\set aMember '''00000000-0000-4000-8000-0000000000a3'''
\set aPending '''00000000-0000-4000-8000-0000000000a4'''
\set aPendAdmin '''00000000-0000-4000-8000-0000000000a5'''
\set aLegacy '''00000000-0000-4000-8000-0000000000a6'''
\set bAdmin '''00000000-0000-4000-8000-0000000000b1'''
\set bMember '''00000000-0000-4000-8000-0000000000b2'''
\set cAdmin '''00000000-0000-4000-8000-0000000000c1'''
\set dAdmin '''00000000-0000-4000-8000-0000000000d1'''
\set dBanned '''00000000-0000-4000-8000-0000000000d2'''
\set sa '''00000000-0000-4000-8000-0000000000e1'''
\set client '''00000000-0000-4000-8000-0000000000e2'''
\set hybrid '''00000000-0000-4000-8000-0000000000e3'''
\set multi '''00000000-0000-4000-8000-0000000000e4'''
\set free1 '''00000000-0000-4000-8000-0000000000f1'''
\set free2 '''00000000-0000-4000-8000-0000000000f2'''
\set new1 '''00000000-0000-4000-8000-0000000000f3'''
\set missing '''00000000-0000-4000-8000-0000000000ff'''

insert into public.dealers (id, company_name, is_active) values
  (:dA, 'Alpha Doors (TEST)', true), (:dB, 'Bravo Doors (TEST)', true),
  (:dC, 'Charlie Doors (TEST, inactive)', false), (:dD, 'Delta Doors (TEST)', true), (:dE, 'Echo Doors (TEST)', true), (:dF, 'Foxtrot Doors (TEST)', true);
insert into auth.users (id, email, email_confirmed_at, last_sign_in_at, banned_until) values
  (:aAdmin1, 'a.admin1@synthetic.test', now(), now(), null),
  (:aAdmin2, 'a.admin2@synthetic.test', now(), now(), null),
  (:aMember, 'a.member@synthetic.test', now(), now(), null),
  (:aPending, 'a.pending@synthetic.test', null, null, null),
  (:aPendAdmin, 'a.pendadmin@synthetic.test', null, null, null),
  (:aLegacy, 'a.legacy@synthetic.test', now(), now(), null),
  (:bAdmin, 'b.admin@synthetic.test', now(), now(), null),
  (:bMember, 'b.member@synthetic.test', now(), now(), null),
  (:cAdmin, 'c.admin@synthetic.test', now(), now(), null),
  (:dAdmin, 'd.admin@synthetic.test', now(), now(), null),
  (:dBanned, 'd.banned@synthetic.test', now(), now(), now() + interval '100 years'),
  (:sa, 'sa@synthetic.test', now(), now(), null),
  (:client, 'client@synthetic.test', now(), now(), null),
  (:hybrid, 'hybrid@synthetic.test', now(), now(), null),
  (:free1, 'free1@synthetic.test', now(), now(), null),
  (:free2, 'free2@synthetic.test', now(), now(), null),
  (:new1, 'new1@synthetic.test', null, null, null),
  (:multi, 'multi@synthetic.test', now(), now(), null);
insert into public.dealer_users (user_id, dealer_id, role) values
  (:aAdmin1, :dA, 'dealer_admin'), (:aAdmin2, :dA, 'dealer_admin'), (:aMember, :dA, 'dealer_member'),
  (:aPending, :dA, 'dealer_member'), (:aPendAdmin, :dA, 'dealer_admin'), (:aLegacy, :dA, 'member'),
  (:bAdmin, :dB, 'dealer_admin'), (:bMember, :dB, 'dealer_member'),
  (:cAdmin, :dC, 'dealer_admin'),
  (:dAdmin, :dD, 'dealer_admin'), (:dBanned, :dD, 'dealer_admin'),
  (:hybrid, :dE, 'dealer_admin'), (:multi, :dE, 'dealer_admin'), (:multi, :dF, 'dealer_admin');
insert into public.home_guard_admins (user_id) values (:sa), (:hybrid);
insert into public.billing_internal_admins (user_id) values (:sa);
insert into public.billing_access_managers (user_id, granted_by) values (:sa, :sa);
insert into public.billing_account_users (user_id) values (:client);
-- Existing history written by the Super Admin flow before this change.
insert into public.dealer_user_access_audit_log (dealer_id, actor_user_id, target_user_id, target_email, action)
  values (:dA, :sa, :aAdmin1, 'a.admin1@synthetic.test', 'granted'), (:dB, :sa, :bAdmin, 'b.admin@synthetic.test', 'password_updated');

create temp table snapshot_before as select (select count(*) from auth.users) users, (select count(*) from public.dealer_user_access_audit_log) audit;
grant select on snapshot_before to public;

-- ===== Apply the forward file =====
\i supabase/proposed/NOT_APPLIED_20261203210000_dealer_team_management.sql
select pg_temp.check((select count(*) from public.dealer_user_access_audit_log) = 2, 'existing audit history kept by the constraint swap');

-- 1. Only the server role can call it. Signed-in browsers and anon cannot.
select pg_temp.check(not has_function_privilege('authenticated', 'public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean)', 'execute'), 'authenticated cannot execute');
select pg_temp.check(not has_function_privilege('anon', 'public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean)', 'execute'), 'anon cannot execute');
select pg_temp.check(not has_function_privilege('public', 'public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean)', 'execute'), 'public cannot execute');
select pg_temp.check(has_function_privilege('service_role', 'public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean)', 'execute'), 'service_role can execute');
select pg_temp.check((select prosecdef from pg_proc where proname = 'manage_dealer_team_member'), 'security definer');
select pg_temp.check((select 'search_path=""' = any(proconfig) from pg_proc where proname = 'manage_dealer_team_member'), 'empty search_path');
-- The function has no dealer id parameter at all.
select pg_temp.check((select pg_get_function_arguments(oid) from pg_proc where proname = 'manage_dealer_team_member') !~ 'dealer', 'no dealer id parameter');

-- 2. The dealership always comes from the caller's own membership.
select pg_temp.check(public.manage_dealer_team_member(:aAdmin1, 'preflight') = :dA, 'admin A resolves to dealer A');
select pg_temp.check(public.manage_dealer_team_member(:bAdmin, 'preflight') = :dB, 'admin B resolves to dealer B');
set role service_role;
select pg_temp.check(public.manage_dealer_team_member(:aAdmin2, 'preflight') = :dA, 'service_role call works');
reset role;

-- 3. Who may NOT act: members, legacy members, pending/banned, internal staff, billing clients, hybrids, strangers, inactive dealerships.
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :aMember), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'free1@synthetic.test','dealer_member')$q$, :aMember, :free1), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :aLegacy), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :dBanned), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :sa), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :client), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :hybrid), 'permission_denied');
-- Two dealer memberships (the Portal itself refuses these): never pick one silently.
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :multi), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :free1), 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :missing), 'permission_denied');
select pg_temp.expect_error($q$select public.manage_dealer_team_member(null,'preflight')$q$, 'permission_denied');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'preflight')$q$, :cAdmin), 'dealer_unavailable');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'drop_table')$q$, :aAdmin1), 'unsupported_operation');

-- 4. Global roles can never be assigned (invite or role change).
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'free1@synthetic.test',%L)$q$, :aAdmin1, :free1, r), 'invalid_role')
  from unnest(array['super_admin','billing_admin','hgi_representative','member','owner','service_role','']) r;
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'change_role',%L,'a.member@synthetic.test','super_admin')$q$, :aAdmin1, :aMember), 'invalid_role');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'free1@synthetic.test',null)$q$, :aAdmin1, :free1), 'invalid_role');

-- 5. Another dealership's people are invisible: no change, removal, resend or cancel.
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,%L,%L,'b.member@synthetic.test',%L)$q$, :aAdmin1, op, :bMember, rl), 'not_a_member')
  from (values ('change_role','dealer_admin'), ('remove', null), ('resend', null), ('cancel_invite', null)) v(op, rl);
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'remove',%L,'b.admin@synthetic.test')$q$, :aAdmin1, :bAdmin), 'not_a_member');
select pg_temp.check((select role from public.dealer_users where user_id = :bMember) = 'dealer_member', 'B member unchanged');

-- 6. Who may NOT be added: other-dealer people, internal staff, billing clients, existing members.
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'b.member@synthetic.test','dealer_member')$q$, :aAdmin1, :bMember), 'incompatible_portal_role');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'sa@synthetic.test','dealer_member')$q$, :aAdmin1, :sa), 'incompatible_portal_role');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'client@synthetic.test','dealer_admin')$q$, :aAdmin1, :client), 'incompatible_portal_role');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'a.member@synthetic.test','dealer_admin')$q$, :aAdmin1, :aMember), 'already_member');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'someone.else@synthetic.test','dealer_member')$q$, :aAdmin1, :free1), 'target_email_mismatch');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'ghost@synthetic.test','dealer_member')$q$, :aAdmin1, :missing), 'target_not_found');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',null,'x@synthetic.test','dealer_member')$q$, :aAdmin1), 'target_required');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'  ','dealer_member')$q$, :aAdmin1, :free1), 'target_email_required');

-- 7. Valid invites: a Dealer Admin and a Dealer Member, always into the caller's dealership.
select public.manage_dealer_team_member(:aAdmin1, 'add', :new1, 'New1@Synthetic.test', 'dealer_admin', true);
select public.manage_dealer_team_member(:aAdmin1, 'add', :free1, 'free1@synthetic.test', 'dealer_member', false);
select pg_temp.check((select dealer_id from public.dealer_users where user_id = :new1) = :dA and (select role from public.dealer_users where user_id = :new1) = 'dealer_admin', 'invited admin is in dealer A');
select pg_temp.check((select dealer_id from public.dealer_users where user_id = :free1) = :dA and (select role from public.dealer_users where user_id = :free1) = 'dealer_member', 'existing account added to dealer A as member');
select pg_temp.check((select count(*) from public.dealer_users where user_id = :free1) = 1, 'one membership, no duplicate');
select pg_temp.check((select array_agg(action order by action) from public.dealer_user_access_audit_log where target_user_id = :new1) = array['team_granted','team_invited'], 'invite audited');
select pg_temp.check((select array_agg(action) from public.dealer_user_access_audit_log where target_user_id = :free1) = array['team_granted'], 'existing-account grant audited');
-- B's admin adding the same person now fails: they belong to dealer A.
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'free1@synthetic.test','dealer_member')$q$, :bAdmin, :free1), 'incompatible_portal_role');

-- 8. Role changes between Dealer Admin and Dealer Member only.
select public.manage_dealer_team_member(:aAdmin1, 'change_role', :aMember, 'a.member@synthetic.test', 'dealer_admin');
select pg_temp.check((select role from public.dealer_users where user_id = :aMember) = 'dealer_admin', 'member promoted');
select public.manage_dealer_team_member(:aAdmin1, 'change_role', :aMember, 'a.member@synthetic.test', 'dealer_member');
select pg_temp.check((select role from public.dealer_users where user_id = :aMember) = 'dealer_member', 'admin demoted');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'change_role',%L,'a.member@synthetic.test','dealer_member')$q$, :aAdmin1, :aMember), 'role_unchanged');
select public.manage_dealer_team_member(:aAdmin1, 'change_role', :aLegacy, 'a.legacy@synthetic.test', 'dealer_admin');
select pg_temp.check((select role from public.dealer_users where user_id = :aLegacy) = 'dealer_admin', 'legacy member promoted');
select public.manage_dealer_team_member(:aAdmin1, 'change_role', :aLegacy, 'a.legacy@synthetic.test', 'dealer_member');
select pg_temp.check((select count(*) from public.dealer_user_access_audit_log where target_user_id = :aMember and action in ('team_role_changed_to_admin','team_role_changed_to_member')) = 2, 'role changes audited');

-- 9. Resend and cancel apply only to pending invitations.
select public.manage_dealer_team_member(:aAdmin1, 'resend', :aPending, 'a.pending@synthetic.test');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'resend',%L,'a.member@synthetic.test')$q$, :aAdmin1, :aMember), 'not_pending');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'cancel_invite',%L,'a.member@synthetic.test')$q$, :aAdmin1, :aMember), 'not_pending');
select public.manage_dealer_team_member(:aAdmin1, 'cancel_invite', :aPending, 'a.pending@synthetic.test');
select pg_temp.check(not exists (select 1 from public.dealer_users where user_id = :aPending), 'pending invitation canceled');
select pg_temp.check(exists (select 1 from auth.users where id = :aPending), 'auth user kept after cancel');

-- 10. Remove access keeps the sign-in account.
select public.manage_dealer_team_member(:aAdmin1, 'remove', :aMember, 'a.member@synthetic.test');
select pg_temp.check(not exists (select 1 from public.dealer_users where user_id = :aMember), 'member removed');
select pg_temp.check(exists (select 1 from auth.users where id = :aMember), 'auth user kept after remove');

-- 11. The last ACTIVE Dealer Admin can never be demoted or removed.
-- Dealer D: d.admin is the only active admin (d.banned is a disabled admin).
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'change_role',%L,'d.admin@synthetic.test','dealer_member')$q$, :dAdmin, :dAdmin), 'last_active_dealer_admin');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'remove',%L,'d.admin@synthetic.test')$q$, :dAdmin, :dAdmin), 'last_active_dealer_admin');
-- Dealer B: b.admin is alone.
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'change_role',%L,'b.admin@synthetic.test','dealer_member')$q$, :bAdmin, :bAdmin), 'last_active_dealer_admin');
-- A disabled admin can be removed; that does not touch the active one.
select public.manage_dealer_team_member(:dAdmin, 'remove', :dBanned, 'd.banned@synthetic.test');
select pg_temp.check((select role from public.dealer_users where user_id = :dAdmin) = 'dealer_admin', 'D admin still admin');
-- A pending admin is not "active", so removing them never trips the guard.
select public.manage_dealer_team_member(:aAdmin1, 'remove', :aPendAdmin, 'a.pendadmin@synthetic.test');
select public.manage_dealer_team_member(:aAdmin1, 'remove', :new1, 'new1@synthetic.test');
-- Now A has exactly two active admins (a.admin1, a.admin2). One may step down (self-demotion allowed while another active admin exists)...
select public.manage_dealer_team_member(:aAdmin2, 'change_role', :aAdmin2, 'a.admin2@synthetic.test', 'dealer_member');
-- ...after which a.admin2 is a member and can no longer act at all...
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'change_role',%L,'a.admin1@synthetic.test','dealer_member')$q$, :aAdmin2, :aAdmin1), 'permission_denied');
-- ...and a.admin1, now the last active admin, is protected from both demotion and removal.
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'change_role',%L,'a.admin1@synthetic.test','dealer_member')$q$, :aAdmin1, :aAdmin1), 'last_active_dealer_admin');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'remove',%L,'a.admin1@synthetic.test')$q$, :aAdmin1, :aAdmin1), 'last_active_dealer_admin');
-- A second ACTIVE admin can be removed by the first.
select public.manage_dealer_team_member(:aAdmin1, 'change_role', :aAdmin2, 'a.admin2@synthetic.test', 'dealer_admin');
select public.manage_dealer_team_member(:aAdmin1, 'remove', :aAdmin2, 'a.admin2@synthetic.test');
select pg_temp.check((select count(*) from public.dealer_users where dealer_id = :dA and role = 'dealer_admin') = 1, 'A keeps exactly one admin');

-- 12. Direct table writes through PostgREST as a signed-in Dealer Admin are blocked by the existing RLS.
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :bAdmin, 'role', 'authenticated')::text, false);
select pg_temp.check((select count(*) from public.dealer_users) = 1, 'a dealer admin sees only their own membership row');
select pg_temp.expect_error(format($q$insert into public.dealer_users (user_id, dealer_id, role) values (%L, %L, 'dealer_admin')$q$, :free2, :dB), 'row-level security');
select pg_temp.expect_error(format($q$insert into public.dealer_users (user_id, dealer_id, role) values (%L, %L, 'dealer_admin')$q$, :free2, :dA), 'row-level security');
select pg_temp.expect_error(format($q$insert into public.dealer_users (user_id, dealer_id, role) values (%L, %L, 'super_admin')$q$, :bAdmin, :dA), 'row-level security');
do $$ declare n integer; begin
  update public.dealer_users set role = 'dealer_admin' where dealer_id = 'bbbbbbbb-0000-4000-8000-000000000001';
  get diagnostics n = row_count; if n <> 0 then raise exception 'update touched % rows', n; end if;
  update public.dealer_users set dealer_id = 'aaaaaaaa-0000-4000-8000-000000000001' where user_id = (select auth.uid());
  get diagnostics n = row_count; if n <> 0 then raise exception 'self move touched % rows', n; end if;
  delete from public.dealer_users where dealer_id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics n = row_count; if n <> 0 then raise exception 'delete touched % rows', n; end if;
end $$;
select pg_temp.expect_error($q$select public.manage_dealer_team_member('00000000-0000-4000-8000-0000000000b1','preflight')$q$, 'permission denied for function');
select pg_temp.expect_error(format($q$select public.manage_dealer_team_member(%L,'add',%L,'free2@synthetic.test','dealer_admin')$q$, :bAdmin, :free2), 'permission denied for function');
select pg_temp.expect_error(format($q$insert into public.dealer_user_access_audit_log (dealer_id, target_email, action) values (%L,'x@synthetic.test','team_granted')$q$, :dB), 'permission denied');
select pg_temp.check((select count(*) from public.dealer_user_access_audit_log) = 0, 'dealer admin cannot read the audit log');
reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
select pg_temp.expect_error($q$select public.manage_dealer_team_member('00000000-0000-4000-8000-0000000000b1','preflight')$q$, 'permission denied for function');
select pg_temp.check((select count(*) from public.dealer_users) = 0, 'anon sees no memberships');
reset role;
select pg_temp.check(not exists (select 1 from public.dealer_users where user_id = :free2), 'no direct write landed');
select pg_temp.check((select role from public.dealer_users where user_id = :bMember) = 'dealer_member', 'B untouched');

-- 13. No Auth user was ever created or deleted, and B/C/E were never changed.
select pg_temp.check((select count(*) from auth.users) = (select users from snapshot_before), 'auth.users count unchanged');
select pg_temp.check((select count(*) from public.dealer_users where dealer_id in (:dB, :dC, :dE, :dF)) = 6, 'other dealerships untouched');
select pg_temp.check(not exists (select 1 from public.dealer_user_access_audit_log where action like 'team_%' and dealer_id <> :dA and dealer_id <> :dD), 'team audit only for the actors own dealerships');
select pg_temp.check((select count(*) from public.dealer_user_access_audit_log where action not like 'team_%') = 2, 'old history intact');

-- 14. Concurrency: the per-dealer lock exists in the function body.
select pg_temp.check(pg_get_functiondef('public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean)'::regprocedure) like '%pg_advisory_xact_lock%', 'per-dealer advisory lock');

-- ===== Rollback, then re-apply =====
create temp table audit_before_rollback as select count(*) n from public.dealer_user_access_audit_log;
\i supabase/proposed/NOT_APPLIED_20261203210000_dealer_team_management_rollback.sql
select pg_temp.check(to_regprocedure('public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean)') is null, 'rollback drops the function');
select pg_temp.check((select count(*) from public.dealer_user_access_audit_log) = (select n from audit_before_rollback), 'rollback keeps audit history');
select pg_temp.check((select not convalidated from pg_constraint where conname = 'dealer_user_access_audit_log_action_check'), 'restored check is NOT VALID');
select pg_temp.expect_error(format($q$insert into public.dealer_user_access_audit_log (dealer_id, target_email, action) values (%L,'x@synthetic.test','team_granted')$q$, :dA), 'dealer_user_access_audit_log_action_check');
insert into public.dealer_user_access_audit_log (dealer_id, target_email, action) values (:dA, 'x@synthetic.test', 'granted');
delete from public.dealer_user_access_audit_log where target_email = 'x@synthetic.test';
\i supabase/proposed/NOT_APPLIED_20261203210000_dealer_team_management.sql
select pg_temp.check(public.manage_dealer_team_member(:aAdmin1, 'preflight') = :dA, 're-applied forward file works');

\o
select 'dealer team management SQL test: all checks passed' as result;
