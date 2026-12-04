-- Run through scripts/run-invite-link-requests-test.sh on a throwaway database.
-- All people and dealerships below are synthetic.
\set ON_ERROR_STOP on
\o /dev/null

create or replace function pg_temp.expect_error(p_sql text, p_code text) returns void
language plpgsql as $$
declare v_succeeded boolean := false;
begin
  begin execute p_sql; v_succeeded := true;
  exception when others then
    if position(p_code in sqlerrm) = 0 then raise exception 'EXPECTED % BUT GOT %: %', p_code, sqlerrm, p_sql; end if;
  end;
  if v_succeeded then raise exception 'EXPECTED % BUT STATEMENT SUCCEEDED: %', p_code, p_sql; end if;
end $$;
create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'CHECK FAILED: %', p_label; end if; end $$;
create or replace function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', p_user)::text, false); end $$;

-- Precheck passes on the fixture.
\o
\i supabase/proposed/NOT_APPLIED_20261204200000_invite_link_requests_precheck.sql
\o /dev/null
\i supabase/proposed/NOT_APPLIED_20261204200000_invite_link_requests.sql

\set dA '''aaaaaaaa-0000-4000-8000-000000000001'''
\set dB '''bbbbbbbb-0000-4000-8000-000000000001'''
\set dOff '''cccccccc-0000-4000-8000-000000000001'''
\set superA '''00000000-0000-4000-8000-000000000051'''
\set billingAdm '''00000000-0000-4000-8000-000000000052'''
\set rep '''00000000-0000-4000-8000-000000000053'''
\set aAdmin '''00000000-0000-4000-8000-0000000000a1'''
\set aMember '''00000000-0000-4000-8000-0000000000a2'''
\set aPending '''00000000-0000-4000-8000-0000000000a3'''
\set bAdmin '''00000000-0000-4000-8000-0000000000b1'''
\set bPending '''00000000-0000-4000-8000-0000000000b3'''
\set offPending '''00000000-0000-4000-8000-0000000000c3'''
\set intPending '''00000000-0000-4000-8000-000000000061'''
\set clientPending '''00000000-0000-4000-8000-000000000071'''
\set active '''00000000-0000-4000-8000-000000000081'''
\set stray '''00000000-0000-4000-8000-000000000091'''

insert into public.dealers (id, company_name, is_active) values
  (:dA, 'Alpha Doors (TEST)', true), (:dB, 'Bravo Doors (TEST)', true), (:dOff, 'Closed Doors (TEST)', false);
insert into auth.users (id, email, email_confirmed_at, invited_at) values
  (:superA, 'super@synthetic.test', now(), now() - interval '9 days'),
  (:billingAdm, 'billing@synthetic.test', now(), now() - interval '9 days'),
  (:rep, 'rep@synthetic.test', now(), now() - interval '9 days'),
  (:aAdmin, 'a.admin@synthetic.test', now(), now() - interval '9 days'),
  (:aMember, 'a.member@synthetic.test', now(), now() - interval '9 days'),
  (:aPending, 'a.pending@synthetic.test', null, now() - interval '2 days'),
  (:bAdmin, 'b.admin@synthetic.test', now(), now() - interval '9 days'),
  (:bPending, 'b.pending@synthetic.test', null, now() - interval '2 days'),
  (:offPending, 'off.pending@synthetic.test', null, now() - interval '2 days'),
  (:intPending, 'int.pending@synthetic.test', null, now() - interval '2 days'),
  (:clientPending, 'client.pending@synthetic.test', null, now() - interval '2 days'),
  (:active, 'active@synthetic.test', now(), now() - interval '9 days'),
  (:stray, 'stray@synthetic.test', null, now() - interval '2 days');
insert into public.billing_access_managers (user_id) values (:superA);
insert into public.home_guard_admins (user_id) values (:superA), (:billingAdm), (:rep), (:intPending);
insert into public.billing_internal_admins (user_id) values (:billingAdm);
insert into public.billing_account_users (user_id) values (:clientPending);
insert into public.dealer_users (user_id, dealer_id, role) values
  (:aAdmin, :dA, 'dealer_admin'), (:aMember, :dA, 'dealer_member'), (:aPending, :dA, 'dealer_member'),
  (:bAdmin, :dB, 'dealer_admin'), (:bPending, :dB, 'dealer_admin'), (:offPending, :dOff, 'dealer_member'),
  (:active, :dA, 'dealer_member');

create temp table snapshot_before as
  select (select count(*) from auth.users) users,
         (select string_agg(user_id::text || dealer_id::text || role, ',' order by user_id) from public.dealer_users) memberships,
         (select string_agg(user_id::text, ',' order by user_id) from public.home_guard_admins) hga,
         (select string_agg(user_id::text, ',' order by user_id) from public.billing_internal_admins) bia,
         (select string_agg(user_id::text, ',' order by user_id) from public.billing_access_managers) bam,
         (select string_agg(id::text || coalesce(email_confirmed_at::text, '-'), ',' order by id) from auth.users) confirmations;

-- 1. Only the server may call the write functions.
set role anon;
select pg_temp.expect_error($q$select public.submit_invite_link_request('a.pending@synthetic.test','ip:0000000000','email:000000000')$q$, 'permission denied for function');
select pg_temp.expect_error($q$select * from public.invite_link_requests$q$, 'permission denied');
reset role;
set role authenticated;
select pg_temp.as_user(:superA);
select pg_temp.expect_error($q$select public.submit_invite_link_request('a.pending@synthetic.test','ip:0000000000','email:000000000')$q$, 'permission denied for function');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(gen_random_uuid(), %L, 'dismissed')$q$, :superA), 'permission denied for function');
select pg_temp.expect_error($q$insert into public.invite_link_requests (target_user_id, scope, target_email, target_role) values ('00000000-0000-4000-8000-000000000061','internal','x@synthetic.test','x')$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.invite_link_request_throttle$q$, 'permission denied');
reset role;

-- 2. Submit outcomes (internal statuses; the API returns one generic message for all of them).
set role service_role;
select pg_temp.check(public.submit_invite_link_request('A.Pending@Synthetic.test ', 'ip:aaaaaaaaaa', 'email:a-pending') = 'created', 'pending dealer member creates a request (case/space insensitive)');
select pg_temp.check(public.submit_invite_link_request('a.pending@synthetic.test', 'ip:aaaaaaaaaa', 'email:a-pending') = 'deduped', 'second request dedupes');
select pg_temp.check(public.submit_invite_link_request('nobody@synthetic.test', 'ip:aaaaaaaaaa', 'email:nobody00') = 'ignored', 'unknown email ignored');
select pg_temp.check(public.submit_invite_link_request('active@synthetic.test', 'ip:aaaaaaaaaa', 'email:active00') = 'ignored', 'confirmed user ignored');
select pg_temp.check(public.submit_invite_link_request('stray@synthetic.test', 'ip:aaaaaaaaaa', 'email:stray000') = 'ignored', 'pending user without membership ignored');
select pg_temp.check(public.submit_invite_link_request('off.pending@synthetic.test', 'ip:aaaaaaaaaa', 'email:offpend0') = 'ignored', 'inactive dealership ignored');
select pg_temp.check(public.submit_invite_link_request('not-an-email', 'ip:aaaaaaaaaa', 'email:garbage0') = 'ignored', 'malformed email ignored');
select pg_temp.check(public.submit_invite_link_request('b.pending@synthetic.test', 'ip:bbbbbbbbbb', 'email:b-pending') = 'created', 'dealer B pending admin');
select pg_temp.check(public.submit_invite_link_request('int.pending@synthetic.test', 'ip:bbbbbbbbbb', 'email:int-pend') = 'created', 'internal pending');
select pg_temp.check(public.submit_invite_link_request('client.pending@synthetic.test', 'ip:bbbbbbbbbb', 'email:clientpe') = 'created', 'billing client pending');
select pg_temp.expect_error($q$select public.submit_invite_link_request('a.pending@synthetic.test', null, 'email:a-pending')$q$, 'invalid_keys');
reset role;
select pg_temp.check((select count(*) from public.invite_link_requests where target_user_id = :aPending) = 1, 'one row per user');
select pg_temp.check((select request_count from public.invite_link_requests where target_user_id = :aPending) = 2, 'repeat counted');
select pg_temp.check((select string_agg(action, ',' order by created_at, action desc) from public.invite_link_request_events e join public.invite_link_requests r on r.id = e.request_id where r.target_user_id = :aPending) = 'requested,repeat_request', 'history kept');
select pg_temp.check((select scope || '/' || dealer_id || '/' || target_role from public.invite_link_requests where target_user_id = :aPending) = 'dealer/' || :dA || '/dealer_member', 'dealer scope snapshot');
select pg_temp.check((select scope || '/' || target_role from public.invite_link_requests where target_user_id = :intPending) = 'internal/hgi_representative', 'internal scope');
select pg_temp.check((select scope from public.invite_link_requests where target_user_id = :clientPending) = 'billing_client', 'client scope');
select pg_temp.check(not exists (select 1 from public.invite_link_request_throttle where key like '%@%'), 'no raw emails in throttle');

-- 3. Rate limits: 3 per email per hour, 10 per IP per 15 minutes. Throttled calls write nothing.
set role service_role;
select pg_temp.check(public.submit_invite_link_request('a.pending@synthetic.test', 'ip:cccccccccc', 'email:a-pending') = 'deduped', 'third email hit allowed');
select pg_temp.check(public.submit_invite_link_request('a.pending@synthetic.test', 'ip:cccccccccc', 'email:a-pending') = 'throttled', 'fourth email hit throttled');
select pg_temp.check(public.submit_invite_link_request('nobody' || g || '@synthetic.test', 'ip:dddddddddd', 'email:n' || g || '-0000000') <> 'throttled', 'ip under limit') from generate_series(1, 10) g;
select pg_temp.check(public.submit_invite_link_request('b.pending@synthetic.test', 'ip:dddddddddd', 'email:b-fresh00') = 'throttled', 'eleventh ip hit throttled');
reset role;
select pg_temp.check((select request_count from public.invite_link_requests where target_user_id = :aPending) = 3, 'throttled hit not counted');
select pg_temp.check((select request_count from public.invite_link_requests where target_user_id = :bPending) = 1, 'throttled ip wrote nothing');

-- 4. Visibility (RLS): Super Admin sees all; Dealer Admin sees own dealer only; others see nothing.
set role authenticated;
select pg_temp.as_user(:superA);
select pg_temp.check((select count(*) from public.invite_link_requests) = 4, 'super admin sees all');
select pg_temp.check((select count(*) from public.invite_link_request_events) >= 4, 'super admin sees history');
select pg_temp.as_user(:aAdmin);
select pg_temp.check((select count(*) from public.invite_link_requests) = 1, 'dealer A admin sees one');
select pg_temp.check((select target_user_id from public.invite_link_requests) = :aPending, 'dealer A admin sees only dealer A');
select pg_temp.check(not exists (select 1 from public.invite_link_request_events e where not exists (select 1 from public.invite_link_requests r where r.id = e.request_id)), 'events follow visibility');
select pg_temp.as_user(:bAdmin);
select pg_temp.check((select count(*) from public.invite_link_requests) = 1 and (select target_user_id from public.invite_link_requests) = :bPending, 'dealer B admin sees only dealer B');
select pg_temp.as_user(:aMember);
select pg_temp.check((select count(*) from public.invite_link_requests) = 0, 'dealer member sees none');
select pg_temp.check((select count(*) from public.invite_link_request_events) = 0, 'dealer member sees no history');
select pg_temp.as_user(:billingAdm);
select pg_temp.check((select count(*) from public.invite_link_requests) = 1 and (select scope from public.invite_link_requests) = 'billing_client', 'billing admin sees only billing-client requests');
select pg_temp.as_user(:rep);
select pg_temp.check((select count(*) from public.invite_link_requests) = 0, 'hgi rep sees none');
select pg_temp.as_user(:aPending);
select pg_temp.check((select count(*) from public.invite_link_requests) = 0, 'requester sees none');

-- 5. Read receipts: own rows only, only for visible requests.
select pg_temp.as_user(:aAdmin);
insert into public.invite_link_request_reads (request_id) select id from public.invite_link_requests;
select pg_temp.check((select count(*) from public.invite_link_request_reads) = 1, 'dealer admin marked read');
reset role;
create temp table b_req as select id from public.invite_link_requests where target_user_id = :bPending;
create temp table a_req as select id from public.invite_link_requests where target_user_id = :aPending;
create temp table int_req as select id from public.invite_link_requests where target_user_id = :intPending;
create temp table client_req as select id from public.invite_link_requests where target_user_id = :clientPending;
grant select on b_req, a_req, int_req, client_req to authenticated, service_role;
set role authenticated;
select pg_temp.as_user(:aAdmin);
select pg_temp.expect_error($q$insert into public.invite_link_request_reads (request_id) select id from b_req$q$, 'row-level security');
select pg_temp.expect_error(format($q$insert into public.invite_link_request_reads (user_id, request_id) select %L, id from a_req$q$, '00000000-0000-4000-8000-0000000000b1'), 'row-level security');
select pg_temp.expect_error($q$update public.invite_link_requests set status = 'dismissed'$q$, 'permission denied');
select pg_temp.expect_error($q$delete from public.invite_link_request_events$q$, 'permission denied');
select pg_temp.as_user(:superA);
select pg_temp.check((select count(*) from public.invite_link_request_reads) = 0, 'super admin does not see dealer admin receipts');
reset role;

-- 6. Outcomes: authority, cross-dealer refusal, server lock, failure keeps it open, success resolves.
set role service_role;
select pg_temp.check(public.record_invite_link_request_outcome((select id from a_req), :aAdmin, 'check') = 'dealer_admin', 'dealer A admin may act on A');
select pg_temp.check(public.record_invite_link_request_outcome((select id from a_req), :superA, 'check') = 'super_admin', 'super admin may act on A');
select pg_temp.check(public.record_invite_link_request_outcome((select id from int_req), :superA, 'check') = 'super_admin', 'super admin may act on internal');
select pg_temp.check(public.record_invite_link_request_outcome((select id from client_req), :billingAdm, 'check') = 'billing_admin', 'billing admin may act on billing client');
select pg_temp.check(public.record_invite_link_request_outcome((select id from client_req), :superA, 'check') = 'super_admin', 'super admin may act on billing client');
-- Denied: another dealership, a Dealer Member, a Billing Admin outside billing clients, an HGI Rep, a Dealer Admin on internal/billing.
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, %L)$q$, (select id from a_req), :bAdmin, o), 'permission_denied') from unnest(array['check','claim','dismissed','resent','resend_failed']) o;
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, %L)$q$, (select id from a_req), :aMember, o), 'permission_denied') from unnest(array['check','claim','dismissed','resent']) o;
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, %L)$q$, (select id from a_req), :billingAdm, o), 'permission_denied') from unnest(array['check','claim','dismissed']) o;
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'claim')$q$, (select id from int_req), :billingAdm), 'permission_denied');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'claim')$q$, (select id from b_req), :billingAdm), 'permission_denied');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, %L)$q$, r, :rep, 'claim'), 'permission_denied') from (select id r from a_req union all select id from int_req union all select id from client_req) x;
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'claim')$q$, (select id from int_req), :aAdmin), 'permission_denied');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'claim')$q$, (select id from client_req), :aAdmin), 'permission_denied');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'check')$q$, gen_random_uuid(), :superA), 'not_found');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'approve')$q$, (select id from a_req), :superA), 'unsupported_outcome');
reset role;
select pg_temp.check((select bool_and(resend_started_at is null) from public.invite_link_requests), 'denied calls took no lock');
-- A result without a claim is refused (only the server path that took the lock can resolve).
set role service_role;
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'resent')$q$, (select id from a_req), :aAdmin), 'not_claimed');
-- Double click / two admins: the first claim wins, everyone else gets in_progress until it finishes.
select pg_temp.check(public.record_invite_link_request_outcome((select id from a_req), :aAdmin, 'claim') = 'dealer_admin', 'first claim takes the lock');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'claim')$q$, (select id from a_req), :aAdmin), 'in_progress');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'claim')$q$, (select id from a_req), :superA), 'in_progress');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'dismissed')$q$, (select id from a_req), :superA), 'in_progress');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'resent')$q$, (select id from a_req), :superA), 'not_claimed');
select pg_temp.check(public.record_invite_link_request_outcome((select id from a_req), :aAdmin, 'resend_failed', 'Email provider unavailable') = 'ok', 'failure recorded');
reset role;
select pg_temp.check((select status = 'open' and last_error = 'Email provider unavailable' and resend_started_at is null and resolved_at is null from public.invite_link_requests where id = (select id from a_req)), 'failure keeps it open with error and frees the lock');
set role service_role;
select pg_temp.check(public.record_invite_link_request_outcome((select id from a_req), :aAdmin, 'claim') = 'dealer_admin', 'retry may claim again');
select pg_temp.check(public.record_invite_link_request_outcome((select id from a_req), :aAdmin, 'resent') = 'ok', 'retry succeeded');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, %L)$q$, (select id from a_req), :aAdmin, o), 'not_open') from unnest(array['claim','resent','dismissed','check']) o;
reset role;
-- A lock left behind by a crashed resend expires after two minutes.
update public.invite_link_requests set resend_started_at = now() - interval '3 minutes', resend_started_by = :superA where id = (select id from client_req);
set role service_role;
select pg_temp.check(public.record_invite_link_request_outcome((select id from client_req), :billingAdm, 'claim') = 'billing_admin', 'stale lock can be reclaimed');
select pg_temp.check(public.record_invite_link_request_outcome((select id from client_req), :billingAdm, 'resent') = 'ok', 'billing admin resent billing client');
select pg_temp.check(public.record_invite_link_request_outcome((select id from int_req), :superA, 'dismissed') = 'ok', 'super admin dismissed internal');
reset role;
select pg_temp.check((select status = 'resolved' and resolved_by = :aAdmin and resolved_by_email = 'a.admin@synthetic.test' and resolved_at is not null and last_error is null and resend_started_at is null from public.invite_link_requests where id = (select id from a_req)), 'resolved after success, with who and when');
select pg_temp.check((select string_agg(action, ',' order by created_at, action) from public.invite_link_request_events where request_id = (select id from a_req)) like 'requested,repeat_request,repeat_request,resend_failed,resent', 'full history');
-- Audit log: who resent and when.
select pg_temp.check((select actor_user_id = :aAdmin and actor_email = 'a.admin@synthetic.test' and created_at is not null from public.invite_link_request_events where request_id = (select id from a_req) and action = 'resent'), 'resend logged with actor and time');
select pg_temp.check((select actor_email from public.invite_link_request_events where request_id = (select id from client_req) and action = 'resent') = 'billing@synthetic.test', 'billing admin resend logged');
select pg_temp.check((select status from public.invite_link_requests where id = (select id from int_req)) = 'dismissed', 'dismissed');
select pg_temp.check((select actor_email from public.invite_link_request_events where request_id = (select id from int_req) and action = 'dismissed') = 'super@synthetic.test', 'dismiss logged');
-- Dealer A's admin can read the history of its request, including who acted; Dealer B's cannot.
set role authenticated;
select pg_temp.as_user(:aAdmin);
select pg_temp.check((select count(*) from public.invite_link_request_events where action = 'resent') = 1, 'dealer admin sees own audit');
select pg_temp.as_user(:bAdmin);
select pg_temp.check((select count(*) from public.invite_link_request_events where action = 'resent') = 0, 'other dealership sees no audit');
reset role;

-- 7. After resolution a new request opens a fresh row (history stays).
set role service_role;
select pg_temp.check(public.submit_invite_link_request('int.pending@synthetic.test', 'ip:eeeeeeeeee', 'email:int-pend') = 'created', 'new request after dismissal');
reset role;
select pg_temp.check((select count(*) from public.invite_link_requests where target_user_id = :intPending) = 2, 'old row kept as history');
select pg_temp.expect_error(format($q$insert into public.invite_link_requests (target_user_id, scope, target_email, target_role) values (%L,'internal','int.pending@synthetic.test','x')$q$, :intPending), 'invite_link_requests_one_open_per_user');
select pg_temp.expect_error(format($q$insert into public.invite_link_requests (target_user_id, scope, target_email, target_role) values (%L,'dealer','x@synthetic.test','x')$q$, :stray), 'invite_link_requests_dealer_scope_check');

-- 8. No role, membership, confirmation or account changed.
select pg_temp.check((select users from snapshot_before) = (select count(*) from auth.users), 'auth.users count unchanged');
select pg_temp.check((select memberships from snapshot_before) = (select string_agg(user_id::text || dealer_id::text || role, ',' order by user_id) from public.dealer_users), 'memberships unchanged');
select pg_temp.check((select hga from snapshot_before) = (select string_agg(user_id::text, ',' order by user_id) from public.home_guard_admins), 'hgi roles unchanged');
select pg_temp.check((select bia from snapshot_before) = (select string_agg(user_id::text, ',' order by user_id) from public.billing_internal_admins), 'billing admins unchanged');
select pg_temp.check((select bam from snapshot_before) = (select string_agg(user_id::text, ',' order by user_id) from public.billing_access_managers), 'super admins unchanged');
select pg_temp.check((select confirmations from snapshot_before) = (select string_agg(id::text || coalesce(email_confirmed_at::text, '-'), ',' order by id) from auth.users), 'nobody confirmed (no session)');
-- Existing policies untouched: the only policies on the fixture tables are the ones the fixture made.
select pg_temp.check((select count(*) from pg_policies where schemaname = 'public' and tablename not like 'invite_link_request%') = 2, 'no existing policy changed');

-- 9. Auto-close: a person who finished setup or lost the invited access is closed as no_longer_pending
--    on view ('check') or resend ('claim'), logged, and nothing can be sent for it.
set role service_role;
select pg_temp.check(public.submit_invite_link_request('client.pending@synthetic.test', 'ip:9999999991', 'email:client-2') = 'created', 'client asks again');
select pg_temp.check(public.submit_invite_link_request('a.pending@synthetic.test', 'ip:9999999992', 'email:a-pend-2') = 'created', 'dealer A person asks again');
reset role;
create temp table client_req2 as select id from public.invite_link_requests where target_user_id = :clientPending and status = 'open';
create temp table a_req2 as select id from public.invite_link_requests where target_user_id = :aPending and status = 'open';
create temp table b_req2 as select id from public.invite_link_requests where target_user_id = :bPending and status = 'open';
grant select on client_req2, a_req2, b_req2 to service_role;
-- Setup completed (confirmed) -> closed on resend; no lock left, nothing to resend.
update auth.users set email_confirmed_at = now() where id = :clientPending;
set role service_role;
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'claim')$q$, (select id from client_req2), :rep), 'permission_denied');
select pg_temp.check(public.record_invite_link_request_outcome((select id from client_req2), :billingAdm, 'claim') = 'no_longer_pending', 'resend on a finished setup auto-closes');
select pg_temp.expect_error(format($q$select public.record_invite_link_request_outcome(%L, %L, 'resent')$q$, (select id from client_req2), :billingAdm), 'not_open');
reset role;
select pg_temp.check((select status = 'no_longer_pending' and resolved_by = :billingAdm and resend_started_at is null from public.invite_link_requests where id = (select id from client_req2)), 'closed as no longer pending, no lock');
select pg_temp.check((select actor_email || '|' || detail from public.invite_link_request_events where request_id = (select id from client_req2) and action = 'no_longer_pending') = 'billing@synthetic.test|Account setup already completed.', 'auto-close logged');
-- Membership removed -> closed on view.
delete from public.dealer_users where user_id = :aPending and dealer_id = :dA;
set role service_role;
select pg_temp.check(public.record_invite_link_request_outcome((select id from a_req2), :aAdmin, 'check') = 'no_longer_pending', 'view after removal auto-closes');
reset role;
select pg_temp.check((select detail from public.invite_link_request_events where request_id = (select id from a_req2) and action = 'no_longer_pending') = 'Invited access was removed.', 'removal logged');
-- Still pending -> stays open.
set role service_role;
select pg_temp.check(public.record_invite_link_request_outcome((select id from b_req2), :bAdmin, 'check') = 'dealer_admin', 'still pending stays open');
reset role;
select pg_temp.check((select status from public.invite_link_requests where id = (select id from b_req2)) = 'open', 'b open');
select pg_temp.check((select count(*) from auth.users where id = :aPending) = 1 and (select email_confirmed_at is null from auth.users where id = :aPending), 'auto-close never touches the account');
-- Put the synthetic fixture back for the rollback checks below.
insert into public.dealer_users (user_id, dealer_id, role) values (:aPending, :dA, 'dealer_member');
update auth.users set email_confirmed_at = null where id = :clientPending;

-- ===== Rollback, then re-apply =====
\i supabase/proposed/NOT_APPLIED_20261204200000_invite_link_requests_rollback.sql
select pg_temp.check(to_regclass('public.invite_link_requests') is null and to_regclass('public.invite_link_request_throttle') is null
  and to_regprocedure('public.submit_invite_link_request(text,text,text)') is null and to_regprocedure('public.can_view_invite_link_request(text,uuid)') is null, 'rollback removes everything');
select pg_temp.check((select memberships from snapshot_before) = (select string_agg(user_id::text || dealer_id::text || role, ',' order by user_id) from public.dealer_users), 'rollback keeps memberships');
\i supabase/proposed/NOT_APPLIED_20261204200000_invite_link_requests.sql
set role service_role;
select pg_temp.check(public.submit_invite_link_request('b.pending@synthetic.test', 'ip:ffffffffff', 'email:b-pending') = 'created', 're-applied forward file works');
reset role;

\o
select 'invite link requests SQL test: all checks passed' as result;
