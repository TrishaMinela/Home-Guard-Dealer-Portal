#!/usr/bin/env bash
# Throwaway database only. Never point this at the live Supabase project.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
db_name="invite_link_requests_test"

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is not installed. Install PostgreSQL locally before running this isolated test." >&2
  exit 1
fi

pg() { sudo -u postgres psql -v ON_ERROR_STOP=1 "$@"; }
pg -q -c "drop database if exists ${db_name} with (force);" >/dev/null 2>&1
pg -q -c "create database ${db_name};" >/dev/null
trap 'sudo -u postgres psql -q -c "drop database if exists '"$db_name"' with (force);" >/dev/null 2>&1 || true' EXIT
cd "$root"
pg -d "$db_name" -q \
  -f supabase/tests/dealer_team_management_fixture.sql \
  -f supabase/tests/invite_link_requests_fixture.sql \
  -f supabase/tests/invite_link_requests.test.sql

# Race: two simultaneous first requests for one person must leave exactly one open row.
pg -d "$db_name" -q -f supabase/proposed/NOT_APPLIED_20261204200000_invite_link_requests_rollback.sql >/dev/null
pg -d "$db_name" -q -f supabase/proposed/NOT_APPLIED_20261204200000_invite_link_requests.sql >/dev/null
pg -d "$db_name" -q >/dev/null <<'SQL'
insert into public.dealers (id, company_name) values ('dddddddd-0000-4000-8000-000000000009', 'Race Doors (TEST)');
insert into auth.users (id, email, invited_at) values ('00000000-0000-4000-8000-000000000999', 'race.pending@synthetic.test', now());
insert into public.dealer_users (user_id, dealer_id, role) values ('00000000-0000-4000-8000-000000000999', 'dddddddd-0000-4000-8000-000000000009', 'dealer_member');
SQL
for i in 1 2 3 4; do
  sudo -u postgres psql -d "$db_name" -Atq -c "set role service_role; select public.submit_invite_link_request('race.pending@synthetic.test', 'ip:race0000$i', 'email:race-$i');" >/dev/null &
done
wait
open_rows="$(sudo -u postgres psql -d "$db_name" -Atq -c "select count(*) || '/' || sum(request_count) from public.invite_link_requests where status = 'open';")"
if [[ "$open_rows" != "1/4" ]]; then
  echo "Race check failed: open/requests=${open_rows}" >&2
  exit 1
fi
echo "Race check passed: four simultaneous requests made one open request counted four times."

# Double click: four simultaneous resend claims by the same Super Admin; exactly one may send.
req_id="$(sudo -u postgres psql -d "$db_name" -Atq -c "select id from public.invite_link_requests where status = 'open' and target_email = 'race.pending@synthetic.test';")"
claims_dir="$(mktemp -d)"
for i in 1 2 3 4; do
  sudo -u postgres psql -d "$db_name" -Atq -c "set role service_role; select public.record_invite_link_request_outcome('$req_id', '00000000-0000-4000-8000-000000000051', 'claim');" >"$claims_dir/$i" 2>&1 &
done
wait
won="$(cat "$claims_dir"/* | grep -c '^super_admin$' || true)"
blocked="$(cat "$claims_dir"/* | grep -c 'in_progress' || true)"
rm -rf "$claims_dir"
if [[ "$won" != "1" || "$blocked" != "3" ]]; then
  echo "Claim race failed: won=${won} blocked=${blocked}" >&2
  exit 1
fi
echo "Claim race passed: four simultaneous resend clicks took the lock once; three were refused as in progress."
echo "Isolated invite link requests test passed."
