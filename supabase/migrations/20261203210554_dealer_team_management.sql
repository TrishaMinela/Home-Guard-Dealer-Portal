-- NOT APPLIED – needs Trisha's approval.
-- Apply this one file by name on HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only.
-- Never run `supabase db push`, and never run this file twice.
--
-- Plain English: this adds one locked-down database function that the new
-- Company Profile > Team Management page calls (through the Portal server) so a
-- Dealer Admin can invite and manage Dealer Admins and Dealer Members in their
-- own dealership. It also lets the existing dealer access audit log record those
-- events. It changes no existing row, policy, grant, login setting or email
-- setting, and the Super Admin Dealer Details > Access flow is untouched.
--
-- What the function guarantees, inside one database transaction:
--   * only the server (service_role) can run it; signed-in browsers cannot;
--   * the caller must be a Dealer Admin with exactly one dealer membership, in
--     an active dealership, and no internal Home Guard or billing role;
--   * the dealership is ALWAYS the caller's own membership. There is no dealer
--     id parameter, so another dealership can never be named;
--   * only the roles dealer_admin and dealer_member can be given. Super Admin,
--     Billing Admin, HGI Representative or any other role is refused;
--   * people in another dealership, internal Home Guard users and billing
--     clients cannot be added; people outside the caller's dealership cannot be
--     changed, removed or resent (they look exactly like "not a member");
--   * the dealership's last active Dealer Admin ("active" = confirmed email,
--     has signed in, not disabled) can never be demoted or removed, checked
--     under a per-dealership lock so two simultaneous requests cannot both pass;
--   * Supabase Auth users are never created or deleted here;
--   * every change writes a credential-free row to dealer_user_access_audit_log.

alter table public.dealer_user_access_audit_log
  drop constraint dealer_user_access_audit_log_action_check;

alter table public.dealer_user_access_audit_log
  add constraint dealer_user_access_audit_log_action_check check (action in (
    'invited','granted','revoked','invite_resent','password_updated',
    'team_invited','team_granted','team_role_changed_to_admin','team_role_changed_to_member',
    'team_access_revoked','team_invite_canceled','team_invite_resent'
  ));

create or replace function public.manage_dealer_team_member(
  p_actor_user_id uuid,
  p_operation text,
  p_target_user_id uuid default null,
  p_target_email text default null,
  p_role text default null,
  p_invited boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dealer uuid;
  v_actor_role text;
  v_dealer_active boolean;
  v_membership_count integer;
  v_target_email text;
  v_target_confirmed timestamptz;
  v_target_signed_in timestamptz;
  v_target_banned timestamptz;
  v_target_role text;
  v_target_active boolean;
  v_other_active_admins integer;
  v_email text := lower(btrim(coalesce(p_target_email, '')));
begin
  if p_operation is null or p_operation not in ('preflight','add','change_role','remove','cancel_invite','resend') then
    raise exception 'unsupported_operation';
  end if;

  -- 1. Who is calling, and which single dealership do they administer?
  if p_actor_user_id is null
     or not exists (
       select 1 from auth.users u
       where u.id = p_actor_user_id
         and coalesce(u.banned_until, '-infinity'::timestamptz) <= now()
     )
     or exists (select 1 from public.home_guard_admins where user_id = p_actor_user_id)
     or exists (select 1 from public.billing_internal_admins where user_id = p_actor_user_id)
     or exists (select 1 from public.billing_access_managers where user_id = p_actor_user_id)
     or exists (select 1 from public.billing_account_users where user_id = p_actor_user_id)
  then
    raise exception 'permission_denied';
  end if;

  select count(*) into v_membership_count from public.dealer_users where user_id = p_actor_user_id;
  if v_membership_count <> 1 then
    raise exception 'permission_denied';
  end if;

  select du.dealer_id, du.role, d.is_active
    into v_dealer, v_actor_role, v_dealer_active
  from public.dealer_users du
  join public.dealers d on d.id = du.dealer_id
  where du.user_id = p_actor_user_id;

  if v_dealer is null or v_actor_role is distinct from 'dealer_admin' then
    raise exception 'permission_denied';
  end if;
  if v_dealer_active is not true then
    raise exception 'dealer_unavailable';
  end if;

  if p_role is not null and p_role not in ('dealer_admin','dealer_member') then
    raise exception 'invalid_role';
  end if;

  -- Permission check only. Changes nothing. The server calls this before it
  -- lists the team or sends any invitation email, and uses the returned id.
  if p_operation = 'preflight' then
    return v_dealer;
  end if;

  if p_target_user_id is null then raise exception 'target_required'; end if;
  if v_email = '' then raise exception 'target_email_required'; end if;

  -- 2. One team change per dealership at a time ("last admin" cannot be raced).
  perform pg_advisory_xact_lock(hashtext('public.manage_dealer_team_member'), hashtext(v_dealer::text));
  -- Re-check under the lock: the caller may have been demoted or removed a moment ago.
  if not exists (
    select 1 from public.dealer_users
    where user_id = p_actor_user_id and dealer_id = v_dealer and role = 'dealer_admin'
  ) then
    raise exception 'permission_denied';
  end if;

  select lower(u.email), u.email_confirmed_at, u.last_sign_in_at, u.banned_until
    into v_target_email, v_target_confirmed, v_target_signed_in, v_target_banned
  from auth.users u
  where u.id = p_target_user_id;
  if not found then raise exception 'target_not_found'; end if;
  if v_target_email is distinct from v_email then raise exception 'target_email_mismatch'; end if;

  v_target_active := v_target_confirmed is not null
    and v_target_signed_in is not null
    and coalesce(v_target_banned, '-infinity'::timestamptz) <= now();

  if p_operation = 'add' then
    if p_role is null then raise exception 'invalid_role'; end if;
    if exists (select 1 from public.home_guard_admins where user_id = p_target_user_id)
       or exists (select 1 from public.billing_internal_admins where user_id = p_target_user_id)
       or exists (select 1 from public.billing_access_managers where user_id = p_target_user_id)
       or exists (select 1 from public.billing_account_users where user_id = p_target_user_id)
       or exists (select 1 from public.dealer_users where user_id = p_target_user_id and dealer_id <> v_dealer)
    then
      raise exception 'incompatible_portal_role';
    end if;
    if exists (select 1 from public.dealer_users where user_id = p_target_user_id and dealer_id = v_dealer) then
      raise exception 'already_member';
    end if;

    insert into public.dealer_users (user_id, dealer_id, role)
      values (p_target_user_id, v_dealer, p_role);

    if p_invited then
      insert into public.dealer_user_access_audit_log (dealer_id, actor_user_id, target_user_id, target_email, action)
        values (v_dealer, p_actor_user_id, p_target_user_id, v_email, 'team_invited');
    end if;
    insert into public.dealer_user_access_audit_log (dealer_id, actor_user_id, target_user_id, target_email, action)
      values (v_dealer, p_actor_user_id, p_target_user_id, v_email, 'team_granted');
    return v_dealer;
  end if;

  -- Every other operation needs someone already in THIS dealership.
  select du.role into v_target_role
  from public.dealer_users du
  where du.user_id = p_target_user_id and du.dealer_id = v_dealer
  for update;
  if not found then raise exception 'not_a_member'; end if;
  v_target_role := case when v_target_role = 'dealer_admin' then 'dealer_admin' else 'dealer_member' end;

  select count(*) into v_other_active_admins
  from public.dealer_users du
  join auth.users u on u.id = du.user_id
  where du.dealer_id = v_dealer
    and du.role = 'dealer_admin'
    and du.user_id <> p_target_user_id
    and u.email_confirmed_at is not null
    and u.last_sign_in_at is not null
    and coalesce(u.banned_until, '-infinity'::timestamptz) <= now();

  if p_operation = 'change_role' then
    if p_role is null then raise exception 'invalid_role'; end if;
    if p_role = v_target_role then raise exception 'role_unchanged'; end if;
    if v_target_role = 'dealer_admin' and v_target_active and v_other_active_admins < 1 then
      raise exception 'last_active_dealer_admin';
    end if;
    update public.dealer_users set role = p_role
      where user_id = p_target_user_id and dealer_id = v_dealer;
    insert into public.dealer_user_access_audit_log (dealer_id, actor_user_id, target_user_id, target_email, action)
      values (v_dealer, p_actor_user_id, p_target_user_id, v_email,
        case when p_role = 'dealer_admin' then 'team_role_changed_to_admin' else 'team_role_changed_to_member' end);

  elsif p_operation in ('remove','cancel_invite') then
    if p_operation = 'cancel_invite' and v_target_confirmed is not null then raise exception 'not_pending'; end if;
    if v_target_role = 'dealer_admin' and v_target_active and v_other_active_admins < 1 then
      raise exception 'last_active_dealer_admin';
    end if;
    -- Removes this dealership membership only. The Supabase Auth user is kept.
    delete from public.dealer_users where user_id = p_target_user_id and dealer_id = v_dealer;
    insert into public.dealer_user_access_audit_log (dealer_id, actor_user_id, target_user_id, target_email, action)
      values (v_dealer, p_actor_user_id, p_target_user_id, v_email,
        case when p_operation = 'cancel_invite' then 'team_invite_canceled' else 'team_access_revoked' end);

  elsif p_operation = 'resend' then
    if v_target_confirmed is not null then raise exception 'not_pending'; end if;
    insert into public.dealer_user_access_audit_log (dealer_id, actor_user_id, target_user_id, target_email, action)
      values (v_dealer, p_actor_user_id, p_target_user_id, v_email, 'team_invite_resent');
  end if;

  return v_dealer;
end;
$$;

alter function public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean) owner to postgres;
revoke all on function public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean)
  from public, anon, authenticated;
grant execute on function public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean)
  to service_role;

comment on function public.manage_dealer_team_member(uuid,text,uuid,text,text,boolean) is
  'Dealer Admin team management for the caller''s own dealership only (dealer_admin / dealer_member). Server (service_role) only. Protects the last active Dealer Admin. Never creates or deletes Auth users.';
