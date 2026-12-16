-- Disable both switches first. Preserve any real delivery ledger for reconciliation.
begin;
lock table public.lp_deliveries, public.lp_settings in access exclusive mode;
do $$ begin
  if exists (select from public.lp_deliveries) or exists (select from public.lp_settings where enabled) then
    raise exception 'Disable delivery and preserve existing claims before rollback';
  end if;
end $$;
drop view public.lp_reconciliation;
drop table public.lp_deliveries;
drop function public.lp_guard_claim();
drop table public.lp_settings;
alter table public.leads drop column if exists quote_contact_consent;
commit;
