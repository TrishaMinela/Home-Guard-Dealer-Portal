-- NOT APPLIED. Needs Trisha's approval.
-- Apply this one file by name on HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only.
-- Do not run supabase db push.
--
-- Records the exact HTTPS origins a Super Admin has approved for a dealer's
-- visualizer embed. This does not change Door Builder framing. The Door Builder
-- allows a parent page only when that origin is listed for the dealer slug in
-- the server-only setting HGI_EMBED_ORIGINS, then that project is redeployed.
-- There is no "active" status. Every row stays pending_release, which means
-- "recorded in the Portal, not enforced." Enforcement is HGI_EMBED_ORIGINS
-- plus a Door Builder redeploy. Dealer foreign keys use ON DELETE RESTRICT,
-- the same as the live webhook tables on HGI Portal Dev.
--
-- Additive only: two new tables, two trigger functions, and policies on those
-- tables. No existing table, row, policy, grant, function, webhook or lead changes.
-- Until it is applied, the Portal reports that domain storage is not set up and
-- writes nothing.
--
-- Rollback: NOT_APPLIED_20261216140000_dealer_embed_origins_rollback.sql

begin;

create table public.dealer_embed_origins (
  id uuid primary key default gen_random_uuid(),
  dealer_id uuid not null references public.dealers(id) on delete restrict,
  origin text not null,
  status text not null default 'pending_release',
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint dealer_embed_origins_status_check check (status = 'pending_release'),
  -- Port, when present, is 1–65535 and not the default 443. Door Builder
  -- rejects a port above 65535 and then denies framing for the whole dealer.
  -- Port 0 and leading zeros fail the pattern ([1-9]…).
  constraint dealer_embed_origins_origin_check check (
    char_length(origin) between 12 and 200
    and origin ~ '^https://[a-z0-9.-]+(:[1-9][0-9]{0,4})?$'
    and origin !~ ':443$'
    and origin !~ '\*'
    and origin !~ '@'
    and (
      origin !~ ':[0-9]+$'
      or (substring(origin from ':([0-9]+)$'))::integer between 1 and 65535
    )
    and split_part(substring(origin from 9), ':', 1) !~ '^\.'
    and split_part(substring(origin from 9), ':', 1) !~ '\.$'
    and split_part(substring(origin from 9), ':', 1) !~ '\.\.'
  ),
  constraint dealer_embed_origins_one_origin unique (dealer_id, origin)
);

create index dealer_embed_origins_dealer_idx
  on public.dealer_embed_origins (dealer_id, created_at);

create table public.dealer_embed_origin_audit (
  id uuid primary key default gen_random_uuid(),
  dealer_id uuid not null references public.dealers(id) on delete restrict,
  origin text not null,
  action text not null check (action in ('recorded', 'removed')),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index dealer_embed_origin_audit_dealer_idx
  on public.dealer_embed_origin_audit (dealer_id, created_at desc);

-- At most 32 origins per dealer, matching the Door Builder middleware limit.
-- A bad row denies framing for the whole dealer, so the status cannot change.
create function public.dealer_embed_origins_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform pg_advisory_xact_lock(hashtextextended('dealer-embed-origins:' || new.dealer_id::text, 0));
  if new.status is distinct from 'pending_release' then
    raise exception 'EMBED_ORIGIN_STATUS' using errcode = '23514';
  end if;
  if (select count(*) from public.dealer_embed_origins where dealer_id = new.dealer_id) >= 32 then
    raise exception 'EMBED_ORIGIN_LIMIT' using errcode = '23514';
  end if;
  return new;
end;
$fn$;

create trigger dealer_embed_origins_guard
  before insert on public.dealer_embed_origins
  for each row execute function public.dealer_embed_origins_guard();

create function public.dealer_embed_origins_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if tg_op = 'INSERT' then
    insert into public.dealer_embed_origin_audit (dealer_id, origin, action, actor_user_id)
    values (new.dealer_id, new.origin, 'recorded', auth.uid());
    return new;
  end if;
  insert into public.dealer_embed_origin_audit (dealer_id, origin, action, actor_user_id)
  values (old.dealer_id, old.origin, 'removed', auth.uid());
  return old;
end;
$fn$;

create trigger dealer_embed_origins_audit
  after insert or delete on public.dealer_embed_origins
  for each row execute function public.dealer_embed_origins_audit();

alter table public.dealer_embed_origins enable row level security;
alter table public.dealer_embed_origin_audit enable row level security;

revoke all on public.dealer_embed_origins, public.dealer_embed_origin_audit from public, anon, authenticated;
grant select, insert, delete on public.dealer_embed_origins to authenticated;
grant select on public.dealer_embed_origin_audit to authenticated;
grant all on public.dealer_embed_origins, public.dealer_embed_origin_audit to service_role;

revoke all on function public.dealer_embed_origins_guard() from public, anon;
revoke all on function public.dealer_embed_origins_audit() from public, anon;
grant execute on function public.dealer_embed_origins_guard() to authenticated;
grant execute on function public.dealer_embed_origins_audit() to authenticated;

-- Super Admin only: a Home Guard admin who is also a billing access manager.
-- Dealer Admins, Dealer Members, HGI Representatives and Billing Admins get no rows.
create policy dealer_embed_origins_super_admin_select
  on public.dealer_embed_origins for select to authenticated
  using (public.is_home_guard_admin() and public.is_billing_access_manager());
create policy dealer_embed_origins_super_admin_insert
  on public.dealer_embed_origins for insert to authenticated
  with check (public.is_home_guard_admin() and public.is_billing_access_manager());
create policy dealer_embed_origins_super_admin_delete
  on public.dealer_embed_origins for delete to authenticated
  using (public.is_home_guard_admin() and public.is_billing_access_manager());
create policy dealer_embed_origin_audit_super_admin_select
  on public.dealer_embed_origin_audit for select to authenticated
  using (public.is_home_guard_admin() and public.is_billing_access_manager());

commit;
