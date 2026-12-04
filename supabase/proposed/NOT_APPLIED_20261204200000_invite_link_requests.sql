-- NOT APPLIED. Proposed migration: expired-invitation link requests + admin notifications.
-- Purely additive: 4 new tables, their RLS policies and grants, 3 new functions.
-- No existing table, policy, function, role, constraint or auth setting is changed.
-- Apply only with Supabase apply_migration on udbcnpjtwhmjzpjjhoph after the precheck. Never supabase db push.

-- 1. Requests: one OPEN row per invited person (dedupe), history kept after it closes.
create table public.invite_link_requests (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid not null references auth.users (id) on delete cascade,
  scope text not null,
  dealer_id uuid references public.dealers (id) on delete cascade,
  target_email text not null,
  target_role text not null,
  status text not null default 'open',
  request_count integer not null default 1,
  first_requested_at timestamptz not null default now(),
  last_requested_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  last_error text,
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_by_email text,
  -- Server lock while a resend is running, so repeated clicks (or two admins at once) send one invitation.
  resend_started_at timestamptz,
  resend_started_by uuid references auth.users (id) on delete set null,
  constraint invite_link_requests_scope_check check (scope in ('dealer', 'internal', 'billing_client')),
  constraint invite_link_requests_dealer_scope_check check ((scope = 'dealer') = (dealer_id is not null)),
  constraint invite_link_requests_status_check check (status in ('open', 'resolved', 'dismissed', 'no_longer_pending')),
  constraint invite_link_requests_count_check check (request_count >= 1)
);
create unique index invite_link_requests_one_open_per_user on public.invite_link_requests (target_user_id) where status = 'open';
create index invite_link_requests_dealer_idx on public.invite_link_requests (dealer_id, status);
create index invite_link_requests_recent_idx on public.invite_link_requests (last_requested_at desc);

-- 2. History of every request and admin action.
create table public.invite_link_request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.invite_link_requests (id) on delete cascade,
  action text not null,
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_email text,
  detail text,
  created_at timestamptz not null default now(),
  constraint invite_link_request_events_action_check check (action in ('requested', 'repeat_request', 'resend_failed', 'resent', 'dismissed', 'no_longer_pending'))
);
create index invite_link_request_events_request_idx on public.invite_link_request_events (request_id, created_at);

-- 3. Per-admin read receipts for the bell (the existing notification_reads is limited to lead/slug_request and HGI admins).
create table public.invite_link_request_reads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  request_id uuid not null references public.invite_link_requests (id) on delete cascade,
  read_at timestamptz not null default now(),
  constraint invite_link_request_reads_user_request_key unique (user_id, request_id)
);

-- 4. Rate-limit counters. Keys are server-side HMACs of the IP / email, never the raw values. Service role only.
create table public.invite_link_request_throttle (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);
create index invite_link_request_throttle_window_idx on public.invite_link_request_throttle (window_start);

-- Who may see a request: Super Admins (billing access managers) see all; Billing Admins see only
-- billing-client requests (they can already resend those on Billing Access); a dealership's active
-- Dealer Admins see only their own dealership's dealer-scope requests. Nobody else.
create function public.can_view_invite_link_request(p_scope text, p_dealer_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.billing_access_managers m where m.user_id = (select auth.uid()))
    or (p_scope = 'billing_client' and exists (
      select 1 from public.billing_internal_admins b where b.user_id = (select auth.uid())))
    or (p_scope = 'dealer' and exists (
      select 1 from public.dealer_users du join public.dealers d on d.id = du.dealer_id
      where du.user_id = (select auth.uid()) and du.dealer_id = p_dealer_id
        and du.role = 'dealer_admin' and d.is_active = true))
$$;

alter table public.invite_link_requests enable row level security;
alter table public.invite_link_request_events enable row level security;
alter table public.invite_link_request_reads enable row level security;
alter table public.invite_link_request_throttle enable row level security;

create policy "Invite requests visible to admins who may resend them"
  on public.invite_link_requests for select to authenticated
  using (public.can_view_invite_link_request(scope, dealer_id));
create policy "Invite link request history follows request visibility"
  on public.invite_link_request_events for select to authenticated
  using (exists (select 1 from public.invite_link_requests r where r.id = request_id));
create policy "Admins read their own invite request receipts"
  on public.invite_link_request_reads for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Admins mark visible invite requests read"
  on public.invite_link_request_reads for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.invite_link_requests r where r.id = request_id));
-- No insert/update/delete policies on requests, events or throttle: only the service-role functions below write them.

revoke all on public.invite_link_requests, public.invite_link_request_events, public.invite_link_request_reads, public.invite_link_request_throttle from anon, authenticated;
grant select on public.invite_link_requests, public.invite_link_request_events to authenticated;
grant select, insert on public.invite_link_request_reads to authenticated;
grant all on public.invite_link_requests, public.invite_link_request_events, public.invite_link_request_reads, public.invite_link_request_throttle to service_role;

-- Public request (called only by the server). Always safe to call; the server returns the same
-- generic message whatever this returns. Never creates users, memberships or sessions.
create function public.submit_invite_link_request(p_email text, p_ip_key text, p_email_key text)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ip_hits integer;
  v_email_hits integer;
  v_user record;
  v_scope text;
  v_dealer uuid;
  v_role text;
  v_id uuid;
  v_inserted boolean;
begin
  if p_ip_key is null or p_email_key is null or length(p_ip_key) < 8 or length(p_email_key) < 8 then
    raise exception 'invalid_keys';
  end if;
  delete from public.invite_link_request_throttle where window_start < now() - interval '1 day';
  insert into public.invite_link_request_throttle as t (key, window_start, hits)
    values (p_ip_key, date_bin('15 minutes', now(), timestamptz '2000-01-01'), 1)
    on conflict (key, window_start) do update set hits = t.hits + 1
    returning hits into v_ip_hits;
  insert into public.invite_link_request_throttle as t (key, window_start, hits)
    values (p_email_key, date_bin('1 hour', now(), timestamptz '2000-01-01'), 1)
    on conflict (key, window_start) do update set hits = t.hits + 1
    returning hits into v_email_hits;
  if v_ip_hits > 10 or v_email_hits > 3 then return 'throttled'; end if;
  if v_email !~ '^\S+@\S+\.\S+$' or length(v_email) > 320 then return 'ignored'; end if;

  select u.id, u.email, u.email_confirmed_at, u.invited_at, u.banned_until into v_user
    from auth.users u where lower(u.email) = v_email limit 1;
  if v_user.id is null or v_user.email_confirmed_at is not null or v_user.invited_at is null
     or (v_user.banned_until is not null and v_user.banned_until > now()) then
    return 'ignored';
  end if;

  select du.dealer_id, du.role into v_dealer, v_role from public.dealer_users du
    join public.dealers d on d.id = du.dealer_id and d.is_active = true
    where du.user_id = v_user.id order by du.created_at limit 1;
  if v_dealer is not null then
    v_scope := 'dealer';
  elsif exists (select 1 from public.billing_access_managers where user_id = v_user.id) then
    v_scope := 'internal'; v_role := 'super_admin';
  elsif exists (select 1 from public.billing_internal_admins where user_id = v_user.id) then
    v_scope := 'internal'; v_role := 'billing_admin';
  elsif exists (select 1 from public.home_guard_admins where user_id = v_user.id) then
    v_scope := 'internal'; v_role := 'hgi_representative';
  elsif exists (select 1 from public.billing_account_users where user_id = v_user.id) then
    v_scope := 'billing_client'; v_role := 'billing_client';
  else
    return 'ignored';
  end if;

  insert into public.invite_link_requests as r (target_user_id, scope, dealer_id, target_email, target_role)
    values (v_user.id, v_scope, v_dealer, v_email, v_role)
    on conflict (target_user_id) where status = 'open'
    do update set request_count = r.request_count + 1, last_requested_at = now()
    returning r.id, (xmax = 0) into v_id, v_inserted;
  insert into public.invite_link_request_events (request_id, action)
    values (v_id, case when v_inserted then 'requested' else 'repeat_request' end);
  return case when v_inserted then 'created' else 'deduped' end;
end;
$$;

-- Admin actions (called only by the server). p_outcome:
--   'check'         authority + still-pending check (used when an admin views a request).
--   'claim'         same, then takes the resend lock. Raises in_progress while another resend is running.
--   'resent'        the existing resend endpoint returned success: resolve and release the lock.
--   'resend_failed' it did not: keep the request open with the error, release the lock (retry allowed).
--   'dismissed'     close without sending anything.
-- 'check' / 'claim' return 'super_admin' / 'billing_admin' / 'dealer_admin', or 'no_longer_pending' after
-- closing a request whose person finished setup or lost the invited access (logged, nothing is sent).
-- Others return 'ok'. Raises permission_denied, not_found, not_open, in_progress, not_claimed.
create function public.record_invite_link_request_outcome(p_request_id uuid, p_actor_user_id uuid, p_outcome text, p_detail text default null)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_req public.invite_link_requests%rowtype;
  v_actor text;
  v_actor_email text;
  v_confirmed_at timestamptz;
  v_still_invited boolean;
  v_lock_held boolean;
begin
  if p_outcome is null or p_outcome not in ('check', 'claim', 'resent', 'resend_failed', 'dismissed') then raise exception 'unsupported_outcome'; end if;
  select * into v_req from public.invite_link_requests where id = p_request_id for update;
  if v_req.id is null then raise exception 'not_found'; end if;
  if exists (select 1 from public.billing_access_managers where user_id = p_actor_user_id) then
    v_actor := 'super_admin';
  elsif v_req.scope = 'billing_client' and exists (select 1 from public.billing_internal_admins where user_id = p_actor_user_id) then
    v_actor := 'billing_admin';
  elsif v_req.scope = 'dealer' and exists (
      select 1 from public.dealer_users du join public.dealers d on d.id = du.dealer_id
      where du.user_id = p_actor_user_id and du.dealer_id = v_req.dealer_id and du.role = 'dealer_admin' and d.is_active = true) then
    v_actor := 'dealer_admin';
  else
    raise exception 'permission_denied';
  end if;
  if v_req.status <> 'open' then raise exception 'not_open'; end if;
  select u.email into v_actor_email from auth.users u where u.id = p_actor_user_id;
  v_lock_held := v_req.resend_started_at is not null and v_req.resend_started_at > now() - interval '2 minutes';

  if p_outcome in ('resent', 'resend_failed') then
    if v_req.resend_started_by is distinct from p_actor_user_id then raise exception 'not_claimed'; end if;
    if p_outcome = 'resent' then
      update public.invite_link_requests
        set status = 'resolved', resolved_at = now(), resolved_by = p_actor_user_id, resolved_by_email = v_actor_email,
            last_attempt_at = now(), last_error = null, resend_started_at = null, resend_started_by = null
        where id = v_req.id;
    else
      update public.invite_link_requests
        set last_attempt_at = now(), last_error = left(coalesce(p_detail, 'Resend failed.'), 300), resend_started_at = null, resend_started_by = null
        where id = v_req.id;
    end if;
    insert into public.invite_link_request_events (request_id, action, actor_user_id, actor_email, detail)
      values (v_req.id, p_outcome, p_actor_user_id, v_actor_email, left(p_detail, 300));
    return 'ok';
  end if;

  if p_outcome = 'dismissed' then
    if v_lock_held then raise exception 'in_progress'; end if;
    update public.invite_link_requests
      set status = 'dismissed', resolved_at = now(), resolved_by = p_actor_user_id, resolved_by_email = v_actor_email,
          last_error = null, resend_started_at = null, resend_started_by = null
      where id = v_req.id;
    insert into public.invite_link_request_events (request_id, action, actor_user_id, actor_email, detail)
      values (v_req.id, 'dismissed', p_actor_user_id, v_actor_email, left(p_detail, 300));
    return 'ok';
  end if;

  -- check / claim: is the person still a pending invitee with the access they were invited to?
  select u.email_confirmed_at into v_confirmed_at from auth.users u where u.id = v_req.target_user_id;
  v_still_invited := case v_req.scope
    when 'dealer' then exists (select 1 from public.dealer_users du where du.user_id = v_req.target_user_id and du.dealer_id = v_req.dealer_id)
    when 'internal' then exists (select 1 from public.billing_access_managers where user_id = v_req.target_user_id)
      or exists (select 1 from public.billing_internal_admins where user_id = v_req.target_user_id)
      or exists (select 1 from public.home_guard_admins where user_id = v_req.target_user_id)
    else exists (select 1 from public.billing_account_users where user_id = v_req.target_user_id)
  end;
  if v_confirmed_at is not null or not v_still_invited then
    update public.invite_link_requests
      set status = 'no_longer_pending', resolved_at = now(), resolved_by = p_actor_user_id, resolved_by_email = v_actor_email,
          last_error = null, resend_started_at = null, resend_started_by = null
      where id = v_req.id;
    insert into public.invite_link_request_events (request_id, action, actor_user_id, actor_email, detail)
      values (v_req.id, 'no_longer_pending', p_actor_user_id, v_actor_email,
              case when v_confirmed_at is not null then 'Account setup already completed.' else 'Invited access was removed.' end);
    return 'no_longer_pending';
  end if;
  if p_outcome = 'check' then return v_actor; end if;

  if v_lock_held then raise exception 'in_progress'; end if;
  update public.invite_link_requests
    set resend_started_at = now(), resend_started_by = p_actor_user_id, last_attempt_at = now()
    where id = v_req.id;
  return v_actor;
end;
$$;

alter function public.can_view_invite_link_request(text, uuid) owner to postgres;
alter function public.submit_invite_link_request(text, text, text) owner to postgres;
alter function public.record_invite_link_request_outcome(uuid, uuid, text, text) owner to postgres;
revoke all on function public.can_view_invite_link_request(text, uuid) from public, anon;
grant execute on function public.can_view_invite_link_request(text, uuid) to authenticated, service_role;
revoke all on function public.submit_invite_link_request(text, text, text) from public, anon, authenticated;
grant execute on function public.submit_invite_link_request(text, text, text) to service_role;
revoke all on function public.record_invite_link_request_outcome(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_invite_link_request_outcome(uuid, uuid, text, text) to service_role;

comment on table public.invite_link_requests is 'Expired-invitation link requests. Written only by submit_invite_link_request / record_invite_link_request_outcome (service role). Never changes users, roles or memberships.';
