-- NOT APPLIED. Rollback for NOT_APPLIED_20261202150000_revoke_anon_dealer_rpc_execute.sql.
-- Restores the exact grants seen on 2 Dec 2026 (anon=X on all five functions).
begin;
grant execute on function public.request_my_dealer_slug(uuid, text) to anon;
grant execute on function public.update_my_dealer_logo_placement(uuid, text) to anon;
grant execute on function public.update_my_dealer_typography(uuid, text, integer, integer, text, integer, integer, text, text, integer, text, text, integer) to anon;
grant execute on function public.approve_dealer_slug_request(uuid) to anon;
grant execute on function public.reject_dealer_slug_request(uuid) to anon;
commit;
