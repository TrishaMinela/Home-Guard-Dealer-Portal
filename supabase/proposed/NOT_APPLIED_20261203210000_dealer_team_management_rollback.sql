-- ROLLBACK for NOT_APPLIED_20261203210000_dealer_team_management.sql.
-- Run this one file by name (never `supabase db push`) only if the forward file
-- was applied and you want it gone.
--
-- It removes the function and puts the dealer access audit-log check back to the
-- earlier list of actions. It does not touch any dealer_users rows that Dealer
-- Admins already added, changed or removed. Undo those from Super Admin >
-- Dealer Details > Access if needed.
--
-- Audit rows written with the new team_* actions stay in the table (history is
-- kept). The restored check is NOT VALID, which means Postgres enforces it for
-- new rows only and does not reject the existing team_* history rows.
--
-- Until the forward file is applied again, Team Management shows the team
-- read-only and sends nothing.

drop function if exists public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean);

alter table public.dealer_user_access_audit_log
  drop constraint dealer_user_access_audit_log_action_check;

alter table public.dealer_user_access_audit_log
  add constraint dealer_user_access_audit_log_action_check check (
    action in ('invited','granted','revoked','invite_resent','password_updated')
  ) not valid;
