#!/usr/bin/env bash
# Throwaway database only. Never point this at the live Supabase project.
# Runs the real server code against the real, unapplied SQL function with a stub Auth table and a mock mailbox.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
db_name="internal_users_api_it"
sudo -u postgres psql -v ON_ERROR_STOP=1 -c "drop database if exists ${db_name} with (force);" >/dev/null
sudo -u postgres psql -v ON_ERROR_STOP=1 -c "create database ${db_name};" >/dev/null
trap 'sudo -u postgres psql -c "drop database if exists ${db_name} with (force);" >/dev/null 2>&1 || true' EXIT
cd "$root"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$db_name" -q \
  -f supabase/tests/internal_user_management_fixture.sql \
  -f supabase/proposed/NOT_APPLIED_20261202160000_internal_user_management.sql >/dev/null
node --import ./scripts/test-module-loader.mjs --experimental-strip-types scripts/verify-internal-users-sql-api.ts "$db_name"
