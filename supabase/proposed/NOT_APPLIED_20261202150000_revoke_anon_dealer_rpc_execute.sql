-- NOT APPLIED. Optional hardening proposal from the Dealer Member access review (t243u, 2 Dec 2026).
-- Do not use supabase db push and do not replay migrations. Apply only after Trisha approves, by hand,
-- on the HGI project, then record it like the other proposals.
--
-- Why: these five SECURITY DEFINER functions are executable by the `anon` role. Each one already
-- refuses callers without a signed-in user (auth.uid() is null for anon) and checks the Dealer Admin or
-- Home Guard admin role, so this is NOT exploitable today. Removing anon EXECUTE is defense in depth:
-- a future edit that forgets the role check could not be reached without signing in.
-- Signed-in users (`authenticated`) and `service_role` keep EXECUTE, so the Portal is unaffected.
-- Rollback: NOT_APPLIED_20261202150000_revoke_anon_dealer_rpc_execute_rollback.sql

begin;
revoke execute on function public.request_my_dealer_slug(uuid, text) from anon;
revoke execute on function public.update_my_dealer_logo_placement(uuid, text) from anon;
revoke execute on function public.update_my_dealer_typography(uuid, text, integer, integer, text, integer, integer, text, text, integer, text, text, integer) from anon;
revoke execute on function public.approve_dealer_slug_request(uuid) from anon;
revoke execute on function public.reject_dealer_slug_request(uuid) from anon;

-- Verify (expect five rows with anon_exec = false and authenticated_exec = true):
select p.oid::regprocedure as function,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_exec
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('request_my_dealer_slug', 'update_my_dealer_logo_placement', 'update_my_dealer_typography', 'approve_dealer_slug_request', 'reject_dealer_slug_request');
commit;
