-- =============================================================================
-- APPLIED to HGI Portal Dev (udbcnpjtwhmjzpjjhoph) on November 30, 2026 at 12:32 PM EST.
-- Live schema_migrations version: 20261130173253
-- Source commit: 08baac1
-- DO NOT REAPPLY. This version is already in the live migration history.
-- The rollback file is only for recovery. Running it deletes the saved checks:
-- supabase/proposed/NOT_APPLIED_20261130010000_dealer_onboarding_checklist_rollback.sql
-- =============================================================================
--
-- It does not change dealer records, leads, webhooks, CRM, Zapier, Opta, or email settings.
-- It does not depend on the inactive-dealer file or the logo-permission file.
--
-- In plain language: Home Guard staff can save the manual setup checks, such as
-- Zapier and lead routing, so every Home Guard admin sees the same checks for a dealer.
-- A dealer admin, a dealer member, and the public cannot see or change those checks.
-- Running this file does not edit any existing row.

create or replace function public.is_home_guard_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.home_guard_admins
    where home_guard_admins.user_id = (select auth.uid())
  );
$$;

alter function public.is_home_guard_admin() owner to postgres;
revoke all on function public.is_home_guard_admin() from public, anon;
grant execute on function public.is_home_guard_admin() to authenticated;

create table if not exists public.dealer_onboarding_checklist (
  dealer_id uuid not null references public.dealers (id) on delete cascade,
  item_key text not null,
  completed boolean not null,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  primary key (dealer_id, item_key)
);

alter table public.dealer_onboarding_checklist add column if not exists completed boolean;
alter table public.dealer_onboarding_checklist add column if not exists updated_by uuid;
alter table public.dealer_onboarding_checklist add column if not exists updated_at timestamptz not null default now();
alter table public.dealer_onboarding_checklist add column if not exists version integer not null default 1;

alter table public.dealer_onboarding_checklist drop constraint if exists dealer_onboarding_checklist_item_key_check;
alter table public.dealer_onboarding_checklist
  add constraint dealer_onboarding_checklist_item_key_check
  check (item_key in ('dealer-admin', 'marketing', 'workflows', 'crm', 'lead-routing'));

create or replace function public.touch_dealer_onboarding_checklist()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
  elsif new.version is null or new.version < 1 then
    new.version := 1;
  end if;
  return new;
end;
$$;

alter function public.touch_dealer_onboarding_checklist() owner to postgres;
revoke all on function public.touch_dealer_onboarding_checklist() from public, anon;

drop trigger if exists dealer_onboarding_checklist_touch on public.dealer_onboarding_checklist;
create trigger dealer_onboarding_checklist_touch
before insert or update on public.dealer_onboarding_checklist
for each row execute function public.touch_dealer_onboarding_checklist();

alter table public.dealer_onboarding_checklist enable row level security;
alter table public.dealer_onboarding_checklist force row level security;

drop policy if exists "Home Guard admins manage onboarding checklist" on public.dealer_onboarding_checklist;
create policy "Home Guard admins manage onboarding checklist"
on public.dealer_onboarding_checklist
for all
to authenticated
using (public.is_home_guard_admin())
with check (public.is_home_guard_admin());

revoke all on table public.dealer_onboarding_checklist from public, anon, service_role;
grant select, insert, update, delete on table public.dealer_onboarding_checklist to authenticated;

-- One save either stores the check or returns the newer check another admin just saved.
-- The version check happens in the database so two people cannot overwrite each other.
create or replace function public.set_dealer_onboarding_check(
  p_dealer_id uuid,
  p_item_key text,
  p_completed boolean,
  p_expected_version integer
)
returns table (
  item_key text,
  completed boolean,
  version integer,
  conflict boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.dealer_onboarding_checklist;
begin
  if auth.uid() is null or not public.is_home_guard_admin() then
    raise exception 'Home Guard admin access is required.' using errcode = '42501';
  end if;
  if p_item_key not in ('dealer-admin', 'marketing', 'workflows', 'crm', 'lead-routing') then
    raise exception 'That checklist item cannot be saved.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.dealers where dealers.id = p_dealer_id) then
    raise exception 'Dealer record was not found.' using errcode = 'P0002';
  end if;

  if p_expected_version = 0 then
    begin
      insert into public.dealer_onboarding_checklist (dealer_id, item_key, completed)
      values (p_dealer_id, p_item_key, p_completed)
      returning * into v_row;
      return query select v_row.item_key, v_row.completed, v_row.version, false;
      return;
    exception when unique_violation then
      select * into v_row
      from public.dealer_onboarding_checklist checklist
      where checklist.dealer_id = p_dealer_id and checklist.item_key = p_item_key;
      return query select v_row.item_key, v_row.completed, v_row.version, true;
      return;
    end;
  end if;

  update public.dealer_onboarding_checklist checklist
  set completed = p_completed
  where checklist.dealer_id = p_dealer_id
    and checklist.item_key = p_item_key
    and checklist.version = p_expected_version
  returning * into v_row;

  if found then
    return query select v_row.item_key, v_row.completed, v_row.version, false;
    return;
  end if;

  select * into v_row
  from public.dealer_onboarding_checklist checklist
  where checklist.dealer_id = p_dealer_id and checklist.item_key = p_item_key;

  if not found then
    return query select p_item_key, false, 0, true;
    return;
  end if;

  return query select v_row.item_key, v_row.completed, v_row.version, true;
end;
$$;

alter function public.set_dealer_onboarding_check(uuid, text, boolean, integer) owner to postgres;
revoke all on function public.set_dealer_onboarding_check(uuid, text, boolean, integer) from public, anon, service_role;
grant execute on function public.set_dealer_onboarding_check(uuid, text, boolean, integer) to authenticated;
