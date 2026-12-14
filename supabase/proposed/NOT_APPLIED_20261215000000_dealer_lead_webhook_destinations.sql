-- NOT APPLIED. Needs Trisha's approval.
-- Apply this one file by name on HGI Portal Dev (udbcnpjtwhmjzpjjhoph) only.
-- Do not run supabase db push.
--
-- Direct (non-Zapier) dealer lead webhooks. First user: Prairie Home Alliance /
-- Peoria Siding & Window (dealer slug psw) and its HubSpot webhook, which takes
-- the 11-field 'hubspot_pha_v1' payload built by the Door Builder.
--
-- Additive only: three new tables and one new service-role-only function
-- (claim_dealer_lead_webhook_resend). No existing table, row, policy, grant,
-- function, Zapier hook (dealer_door_builder_webhooks) or lead changes.
-- Applying it sends nothing: every destination row starts with enabled = false,
-- and the Door Builder also needs DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED=true.
-- Until it is applied the Door Builder treats the tables as absent and sends nothing.
--
-- Rollback: NOT_APPLIED_20261215000000_dealer_lead_webhook_destinations_rollback.sql

begin;

create table public.dealer_lead_webhook_destinations (
  id uuid primary key default gen_random_uuid(),
  dealer_id uuid not null references public.dealers(id) on delete restrict,
  destination_type text not null,
  payload_format text not null,
  enabled boolean not null default false,
  masked_url text not null,
  -- Exact host pinned when a Super Admin saved the URL. The Door Builder refuses
  -- to send when the decrypted URL's host differs.
  webhook_host text not null,
  webhook_ciphertext text not null,
  webhook_iv text not null,
  webhook_auth_tag text not null,
  credential_key_version smallint not null,
  enabled_at timestamptz,
  enabled_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz,
  last_success_http_status smallint,
  last_failure_at timestamptz,
  last_failure_http_status smallint,
  last_failure_error_code text,
  constraint dealer_lead_webhook_destinations_one_per_type unique (dealer_id, destination_type),
  constraint dealer_lead_webhook_destinations_type_check check (destination_type in ('hubspot_webhook')),
  constraint dealer_lead_webhook_destinations_format_check check (payload_format in ('hubspot_pha_v1')),
  constraint dealer_lead_webhook_destinations_masked_url_check check (
    char_length(masked_url) between 12 and 200
    and masked_url like 'https://%'
    and position('••••' in masked_url) > 0
    and masked_url not like '%@%'
  ),
  constraint dealer_lead_webhook_destinations_host_check check (
    char_length(webhook_host) between 4 and 253
    and webhook_host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
  ),
  constraint dealer_lead_webhook_destinations_ciphertext_check check (
    char_length(webhook_ciphertext) between 1 and 16384
    and webhook_ciphertext not like 'https://%'
    and webhook_ciphertext not like 'http://%'
  ),
  constraint dealer_lead_webhook_destinations_iv_check check (char_length(webhook_iv) = 16),
  constraint dealer_lead_webhook_destinations_tag_check check (char_length(webhook_auth_tag) = 24),
  constraint dealer_lead_webhook_destinations_key_version_check check (credential_key_version > 0),
  constraint dealer_lead_webhook_destinations_success_status_check check (last_success_http_status is null or last_success_http_status between 100 and 599),
  constraint dealer_lead_webhook_destinations_failure_status_check check (last_failure_http_status is null or last_failure_http_status between 100 and 599),
  constraint dealer_lead_webhook_destinations_error_check check (last_failure_error_code is null or last_failure_error_code ~ '^[A-Z0-9_]{1,80}$')
);

create table public.dealer_lead_webhook_destination_audit (
  id uuid primary key default gen_random_uuid(),
  destination_id uuid,
  dealer_id uuid not null references public.dealers(id) on delete restrict,
  destination_type text not null check (destination_type in ('hubspot_webhook')),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('saved', 'replaced', 'removed', 'enabled', 'disabled', 'resent')),
  masked_url text check (masked_url is null or (char_length(masked_url) between 12 and 200 and position('••••' in masked_url) > 0)),
  created_at timestamptz not null default now()
);

-- One row per delivery attempt. The unique indexes are the duplicate guard:
-- one success and one in-flight attempt per dealer + destination type + submission ID,
-- and each attempt number once.
-- needs_review = the request may have reached HubSpot (timeout or reset after
-- sending, 5xx, 408, 425). Never retried automatically; a Super Admin may resend
-- through claim_dealer_lead_webhook_resend after confirming.
create table public.dealer_lead_webhook_destination_deliveries (
  id uuid primary key default gen_random_uuid(),
  destination_id uuid,
  dealer_id uuid not null references public.dealers(id) on delete restrict,
  submission_id uuid not null,
  destination_type text not null check (destination_type in ('hubspot_webhook')),
  payload_format text not null check (payload_format in ('hubspot_pha_v1')),
  destination_fingerprint text not null check (destination_fingerprint ~ '^[a-f0-9]{64}$'),
  payload jsonb,
  delivery_status text not null check (delivery_status in ('attempting', 'succeeded', 'failed', 'needs_review')),
  attempt_number integer not null check (attempt_number > 0),
  http_status smallint check (http_status is null or http_status between 100 and 599),
  error_code text check (error_code is null or error_code ~ '^[A-Z0-9_]{1,80}$'),
  attempted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lease_expires_at timestamptz,
  resent_from_delivery_id uuid,
  requested_by uuid references auth.users(id) on delete set null,
  constraint dealer_lead_webhook_destination_deliveries_attempt_once unique (dealer_id, destination_type, submission_id, attempt_number),
  constraint dealer_lead_webhook_destination_deliveries_payload_check check (
    payload is null or (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 65536)
  )
);

create unique index dealer_lead_webhook_destination_deliveries_succeeded_once
  on public.dealer_lead_webhook_destination_deliveries (dealer_id, destination_type, submission_id)
  where delivery_status = 'succeeded';
create unique index dealer_lead_webhook_destination_deliveries_one_attempt
  on public.dealer_lead_webhook_destination_deliveries (dealer_id, destination_type, submission_id)
  where delivery_status = 'attempting';
create index dealer_lead_webhook_destination_deliveries_dealer_idx
  on public.dealer_lead_webhook_destination_deliveries (dealer_id, attempted_at desc);
create index dealer_lead_webhook_destination_deliveries_review_idx
  on public.dealer_lead_webhook_destination_deliveries (dealer_id, attempted_at desc)
  where delivery_status = 'needs_review';
create index dealer_lead_webhook_destination_audit_dealer_idx
  on public.dealer_lead_webhook_destination_audit (dealer_id, created_at desc);

alter table public.dealer_lead_webhook_destinations enable row level security;
alter table public.dealer_lead_webhook_destination_audit enable row level security;
alter table public.dealer_lead_webhook_destination_deliveries enable row level security;

revoke all on public.dealer_lead_webhook_destinations, public.dealer_lead_webhook_destination_audit,
  public.dealer_lead_webhook_destination_deliveries from public, anon, authenticated;
grant all on public.dealer_lead_webhook_destinations, public.dealer_lead_webhook_destination_audit,
  public.dealer_lead_webhook_destination_deliveries to service_role;

-- Signed-in Super Admins (home_guard_admins) only may read status columns directly.
-- Door Builder integration managers, dealer users and anon get no rows. Ciphertext,
-- IV, auth tag and delivery payloads (lead details) are never granted.
grant select (
  id, dealer_id, destination_type, payload_format, enabled, masked_url, webhook_host, enabled_at, enabled_by,
  created_at, updated_at, last_success_at, last_success_http_status, last_failure_at, last_failure_http_status, last_failure_error_code
) on public.dealer_lead_webhook_destinations to authenticated;
grant select (id, destination_id, dealer_id, destination_type, actor_user_id, action, masked_url, created_at)
  on public.dealer_lead_webhook_destination_audit to authenticated;
grant select (id, destination_id, dealer_id, submission_id, destination_type, delivery_status, attempt_number, http_status, error_code, attempted_at, updated_at, resent_from_delivery_id, requested_by)
  on public.dealer_lead_webhook_destination_deliveries to authenticated;

create policy "Super Admins can read lead webhook destinations"
on public.dealer_lead_webhook_destinations for select to authenticated
using (public.is_home_guard_admin());
create policy "Super Admins can read lead webhook destination audit"
on public.dealer_lead_webhook_destination_audit for select to authenticated
using (public.is_home_guard_admin());
create policy "Super Admins can read lead webhook destination deliveries"
on public.dealer_lead_webhook_destination_deliveries for select to authenticated
using (public.is_home_guard_admin());

-- Manual resend claim (Portal Super Admin, service role only). Under a
-- per-submission advisory lock it refuses when the submission already has a
-- succeeded or in-flight attempt, a newer attempt, an over-long payload, or a
-- different destination fingerprint (the URL changed). Otherwise it inserts the
-- next attempt as 'attempting' and returns the stored payload to send once.
-- An 'attempting' row whose lease expired (the sender died) becomes needs_review.
create function public.claim_dealer_lead_webhook_resend(
  p_delivery_id uuid,
  p_destination_fingerprint text,
  p_requested_by uuid,
  p_lease_seconds integer default 120
)
returns table (new_delivery_id uuid, resend_attempt_number integer, resend_submission_id uuid, resend_payload jsonb)
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  src public.dealer_lead_webhook_destination_deliveries%rowtype;
  next_attempt integer;
  inserted uuid;
begin
  select * into src from public.dealer_lead_webhook_destination_deliveries d where d.id = p_delivery_id;
  if not found then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(src.dealer_id::text || ':' || src.destination_type || ':' || src.submission_id::text, 0));
  select * into src from public.dealer_lead_webhook_destination_deliveries d where d.id = p_delivery_id for update;
  if src.delivery_status = 'attempting' and src.lease_expires_at is not null and src.lease_expires_at < now() then
    update public.dealer_lead_webhook_destination_deliveries d
      set delivery_status = 'needs_review', error_code = coalesce(d.error_code, 'LEASE_EXPIRED'), lease_expires_at = null, updated_at = now()
      where d.id = src.id;
    src.delivery_status := 'needs_review';
  end if;
  if src.delivery_status not in ('needs_review', 'failed')
    or src.payload is null
    or coalesce(src.error_code, '') = 'FIELD_TOO_LONG'
    or src.destination_fingerprint is distinct from p_destination_fingerprint then
    return;
  end if;
  if exists (
    select 1 from public.dealer_lead_webhook_destination_deliveries d
    where d.dealer_id = src.dealer_id and d.destination_type = src.destination_type and d.submission_id = src.submission_id
      and (d.delivery_status in ('succeeded', 'attempting') or d.attempt_number > src.attempt_number)
  ) then
    return;
  end if;
  next_attempt := src.attempt_number + 1;
  insert into public.dealer_lead_webhook_destination_deliveries (
    destination_id, dealer_id, submission_id, destination_type, payload_format, destination_fingerprint, payload,
    delivery_status, attempt_number, lease_expires_at, resent_from_delivery_id, requested_by
  ) values (
    src.destination_id, src.dealer_id, src.submission_id, src.destination_type, src.payload_format, src.destination_fingerprint, src.payload,
    'attempting', next_attempt, now() + make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 120), 600))), src.id, p_requested_by
  ) returning id into inserted;
  return query select inserted, next_attempt, src.submission_id, src.payload;
end;
$fn$;

revoke all on function public.claim_dealer_lead_webhook_resend(uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_dealer_lead_webhook_resend(uuid, text, uuid, integer) to service_role;

comment on table public.dealer_lead_webhook_destinations is
  'Direct dealer lead webhooks (not Zapier), one per dealer and type. The URL is AES-256-GCM ciphertext (DOOR_BUILDER_WEBHOOK_ENCRYPTION_KEY). enabled starts false; the Door Builder also needs DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED=true.';
comment on column public.dealer_lead_webhook_destinations.payload_format is
  'hubspot_pha_v1 = the 11-field Prairie Home Alliance HubSpot payload. The Door Builder only accepts it for dealer slug psw.';
comment on table public.dealer_lead_webhook_destination_deliveries is
  'One row per delivery attempt. A succeeded row is never resent. payload is the copy that was sent and is not granted to browser roles. The webhook URL is not stored here.';

commit;
