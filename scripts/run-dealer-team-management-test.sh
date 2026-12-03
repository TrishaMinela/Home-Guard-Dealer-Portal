#!/usr/bin/env bash
# Throwaway databases only. Never point this at the live Supabase project.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
db_name="dealer_team_management_test"
race_db="dealer_team_management_race_test"

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is not installed. Install PostgreSQL locally before running this isolated test." >&2
  exit 1
fi

pg() { sudo -u postgres psql -v ON_ERROR_STOP=1 "$@"; }
for db in "$db_name" "$race_db"; do
  pg -q -c "drop database if exists ${db} with (force);" >/dev/null 2>&1
  pg -q -c "create database ${db};" >/dev/null
done
trap 'for db in '"$db_name"' '"$race_db"'; do sudo -u postgres psql -q -c "drop database if exists ${db} with (force);" >/dev/null 2>&1 || true; done' EXIT
cd "$root"
pg -d "$db_name" -q \
  -f supabase/tests/dealer_team_management_fixture.sql \
  -f supabase/tests/dealer_team_management.test.sql

# Race: the two Dealer Admins of one dealership demote themselves at the same moment.
# The per-dealership lock must let exactly one succeed.
pg -d "$race_db" -q -f supabase/tests/dealer_team_management_fixture.sql \
  -f supabase/proposed/NOT_APPLIED_20261203210000_dealer_team_management.sql >/dev/null
pg -d "$race_db" -q >/dev/null <<'SQL'
insert into public.dealers (id, company_name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Race Doors (TEST)');
insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values
  ('00000000-0000-4000-8000-000000000001', 'race.x@synthetic.test', now(), now()),
  ('00000000-0000-4000-8000-000000000002', 'race.y@synthetic.test', now(), now());
insert into public.dealer_users (user_id, dealer_id, role) values
  ('00000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'dealer_admin'),
  ('00000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'dealer_admin');
SQL
first_log="$(mktemp)"
sudo -u postgres psql -d "$race_db" -Atq -c "begin; select public.manage_dealer_team_member('00000000-0000-4000-8000-000000000001','change_role','00000000-0000-4000-8000-000000000001','race.x@synthetic.test','dealer_member'); select pg_sleep(1.5); commit;" >"$first_log" 2>&1 &
first_pid=$!
sleep 0.4
second="$(sudo -u postgres psql -d "$race_db" -Atq -c "select public.manage_dealer_team_member('00000000-0000-4000-8000-000000000002','change_role','00000000-0000-4000-8000-000000000002','race.y@synthetic.test','dealer_member');" 2>&1 || true)"
wait "$first_pid"
admins="$(sudo -u postgres psql -d "$race_db" -Atq -c "select count(*) from public.dealer_users where role = 'dealer_admin';")"
rm -f "$first_log"
if [[ "$second" != *last_active_dealer_admin* || "$admins" != "1" ]]; then
  echo "Race check failed: second=${second} admins=${admins}" >&2
  exit 1
fi
echo "Race check passed: one self-demotion won, the other was refused (last_active_dealer_admin)."
echo "Isolated dealer team management test passed."
