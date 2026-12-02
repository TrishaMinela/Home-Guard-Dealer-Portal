-- NOT APPLIED – needs Trisha's approval.
-- Apply this one file by name on HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only.
-- Never run `supabase db push`, and never run this file twice.
--
-- Plain English: this adds one locked-down database function that the new
-- Internal User Management page calls to give, change, disable and remove
-- internal Home Guard roles (Super Admin, Billing Admin, HGI Representative).
-- It also lets the audit log record those events. It changes no existing
-- table, row, policy, login setting, email setting, dealer or lead data.
--
-- What the function guarantees, inside one database transaction:
--   * only a full Super Admin (Home Guard admin + internal billing admin +
--     billing access manager) can call it, and only the server can reach it;
--   * nobody can change, disable or remove their own access;
--   * the last usable Super Admin can never be removed, demoted or disabled
--     ("usable" = confirmed email, has signed in, not disabled), checked under a
--     lock so two simultaneous requests cannot both succeed;
--   * a person never gets two internal memberships, and dealer or billing-client
--     accounts are refused;
--   * Supabase Auth users are never deleted;
--   * every change writes a credential-free row to billing_access_audit_log.

alter table public.billing_access_audit_log
  drop constraint billing_access_audit_log_action_check;

alter table public.billing_access_audit_log
  add constraint billing_access_audit_log_action_check check (action in (
    'invited','granted','revoked',
    'client_invited','client_granted','client_revoked','client_invite_resent',
    'portal_admin_invited','portal_admin_granted','portal_admin_revoked','portal_admin_invite_resent',
    'internal_user_invited','internal_role_assigned','internal_role_changed',
    'internal_access_revoked','internal_user_disabled','internal_user_reactivated',
    'internal_invite_resent','internal_invite_canceled'
  ));

create or replace function public.manage_internal_user_access(
  p_actor_user_id uuid,
  p_target_user_id uuid,
  p_target_email text,
  p_operation text,
  p_role text default null,
  p_invited boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current text;
  v_confirmed timestamptz;
  v_banned timestamptz;
  v_other_usable integer;
  v_email text := lower(coalesce(p_target_email, ''));
begin
  -- Only a full Super Admin may use this function.
  if p_actor_user_id is null or not exists (
    select 1
    from public.billing_access_managers m
    join public.home_guard_admins h on h.user_id = m.user_id
    join public.billing_internal_admins b on b.user_id = m.user_id
    where m.user_id = p_actor_user_id
  ) then
    raise exception 'permission_denied';
  end if;

  if p_operation not in ('preflight','assign','change_role','revoke','disable','reactivate','resend','cancel_invite') then
    raise exception 'unsupported_operation';
  end if;

  if p_role is not null and p_role not in ('super_admin','billing_admin','hgi_representative') then
    raise exception 'invalid_role';
  end if;

  -- Permission and role check only. Changes nothing. The server calls this
  -- before it sends any invitation email.
  if p_operation = 'preflight' then
    return;
  end if;

  if p_target_user_id is null then
    raise exception 'target_required';
  end if;
  if v_email = '' then
    raise exception 'target_email_required';
  end if;

  -- One internal-access change at a time, so "last Super Admin" cannot be raced.
  perform pg_advisory_xact_lock(hashtext('public.manage_internal_user_access'));

  select u.email_confirmed_at, u.banned_until
    into v_confirmed, v_banned
  from auth.users u
  where u.id = p_target_user_id;
  if not found then
    raise exception 'target_not_found';
  end if;

  select case
    when not exists (select 1 from public.home_guard_admins where user_id = p_target_user_id) then null
    when exists (select 1 from public.billing_access_managers where user_id = p_target_user_id) then 'super_admin'
    when exists (select 1 from public.billing_internal_admins where user_id = p_target_user_id) then 'billing_admin'
    else 'hgi_representative'
  end into v_current;

  select count(*) into v_other_usable
  from public.billing_access_managers m
  join public.home_guard_admins h on h.user_id = m.user_id
  join public.billing_internal_admins b on b.user_id = m.user_id
  join auth.users u on u.id = m.user_id
  where m.user_id <> p_target_user_id
    and u.email_confirmed_at is not null
    and u.last_sign_in_at is not null
    and coalesce(u.banned_until, '-infinity'::timestamptz) <= now();

  if p_operation = 'assign' then
    if p_role is null then raise exception 'invalid_role'; end if;
    if v_current is not null then raise exception 'duplicate_membership'; end if;
    if exists (select 1 from public.dealer_users where user_id = p_target_user_id)
       or exists (select 1 from public.billing_account_users where user_id = p_target_user_id) then
      raise exception 'incompatible_portal_role';
    end if;

    insert into public.home_guard_admins (user_id) values (p_target_user_id)
      on conflict (user_id) do nothing;
    if p_role in ('super_admin','billing_admin') then
      insert into public.billing_internal_admins (user_id) values (p_target_user_id)
        on conflict (user_id) do nothing;
    end if;
    if p_role = 'super_admin' then
      insert into public.billing_access_managers (user_id, granted_by)
        values (p_target_user_id, p_actor_user_id)
        on conflict (user_id) do nothing;
    end if;

    if p_invited then
      insert into public.billing_access_audit_log (actor_user_id, target_user_id, target_email, action)
        values (p_actor_user_id, p_target_user_id, v_email, 'internal_user_invited');
    end if;
    insert into public.billing_access_audit_log (actor_user_id, target_user_id, target_email, action)
      values (p_actor_user_id, p_target_user_id, v_email, 'internal_role_assigned');
    return;
  end if;

  -- Every other operation needs an existing internal person who is not the caller.
  if v_current is null then raise exception 'no_internal_access'; end if;
  if p_target_user_id = p_actor_user_id then raise exception 'self_change_forbidden'; end if;

  if p_operation = 'change_role' then
    if p_role is null then raise exception 'invalid_role'; end if;
    if p_role = v_current then raise exception 'role_unchanged'; end if;
    if v_current = 'super_admin' and p_role <> 'super_admin' and v_other_usable < 1 then
      raise exception 'last_usable_super_admin';
    end if;

    if p_role = 'super_admin' then
      insert into public.billing_internal_admins (user_id) values (p_target_user_id)
        on conflict (user_id) do nothing;
      insert into public.billing_access_managers (user_id, granted_by)
        values (p_target_user_id, p_actor_user_id)
        on conflict (user_id) do nothing;
    elsif p_role = 'billing_admin' then
      insert into public.billing_internal_admins (user_id) values (p_target_user_id)
        on conflict (user_id) do nothing;
      delete from public.billing_access_managers where user_id = p_target_user_id;
    else
      delete from public.billing_access_managers where user_id = p_target_user_id;
      delete from public.billing_internal_admins where user_id = p_target_user_id;
    end if;

    insert into public.billing_access_audit_log (actor_user_id, target_user_id, target_email, action)
      values (p_actor_user_id, p_target_user_id, v_email, 'internal_role_changed');

  elsif p_operation in ('revoke','cancel_invite') then
    if p_operation = 'cancel_invite' and v_confirmed is not null then raise exception 'not_pending'; end if;
    if v_current = 'super_admin' and v_other_usable < 1 then
      raise exception 'last_usable_super_admin';
    end if;

    -- Removes internal memberships only. The Supabase Auth user is kept.
    delete from public.billing_access_managers where user_id = p_target_user_id;
    delete from public.billing_internal_admins where user_id = p_target_user_id;
    delete from public.home_guard_admins where user_id = p_target_user_id;

    insert into public.billing_access_audit_log (actor_user_id, target_user_id, target_email, action)
      values (p_actor_user_id, p_target_user_id, v_email,
        case when p_operation = 'cancel_invite' then 'internal_invite_canceled' else 'internal_access_revoked' end);

  elsif p_operation = 'disable' then
    if v_banned is not null and v_banned > now() then raise exception 'already_disabled'; end if;
    if v_current = 'super_admin' and v_other_usable < 1 then
      raise exception 'last_usable_super_admin';
    end if;
    -- The server applies the Supabase Auth block after this succeeds.
    insert into public.billing_access_audit_log (actor_user_id, target_user_id, target_email, action)
      values (p_actor_user_id, p_target_user_id, v_email, 'internal_user_disabled');

  elsif p_operation = 'reactivate' then
    if v_banned is null or v_banned <= now() then raise exception 'not_disabled'; end if;
    insert into public.billing_access_audit_log (actor_user_id, target_user_id, target_email, action)
      values (p_actor_user_id, p_target_user_id, v_email, 'internal_user_reactivated');

  elsif p_operation = 'resend' then
    if v_confirmed is not null then raise exception 'not_pending'; end if;
    insert into public.billing_access_audit_log (actor_user_id, target_user_id, target_email, action)
      values (p_actor_user_id, p_target_user_id, v_email, 'internal_invite_resent');
  end if;
end;
$$;

revoke all on function public.manage_internal_user_access(uuid,uuid,text,text,text,boolean)
  from public, anon, authenticated;
grant execute on function public.manage_internal_user_access(uuid,uuid,text,text,text,boolean)
  to service_role;

comment on function public.manage_internal_user_access(uuid,uuid,text,text,text,boolean) is
  'Atomic, audited internal Home Guard role management for Super Admins. Server (service_role) only. Never deletes Auth users.';
