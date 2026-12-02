-- ROLLBACK for NOT_APPLIED_20261202160000_internal_user_management.sql.
-- Run this one file by name (never `supabase db push`) only if the forward file
-- was applied and you want it gone.
--
-- It removes the function and puts the audit-log check back to the earlier list
-- of actions. It does not touch any role rows that were already changed. Undo
-- those from the Billing Access page, or with the function before dropping it.
--
-- Audit rows written with the new actions stay in the table (history is kept).
-- The restored check is NOT VALID, which means Postgres enforces it for new rows
-- only and does not reject the existing internal_* history rows.

drop function if exists public.manage_internal_user_access(uuid,uuid,text,text,text,boolean);

alter table public.billing_access_audit_log
  drop constraint billing_access_audit_log_action_check;

alter table public.billing_access_audit_log
  add constraint billing_access_audit_log_action_check check (action in (
    'invited','granted','revoked',
    'client_invited','client_granted','client_revoked','client_invite_resent',
    'portal_admin_invited','portal_admin_granted','portal_admin_revoked','portal_admin_invite_resent'
  )) not valid;
