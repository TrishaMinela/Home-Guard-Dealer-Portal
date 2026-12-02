#!/usr/bin/env bash
# Throwaway database only. Never point this at the live Supabase project.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
db_name="internal_user_management_test"

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is not installed. Install PostgreSQL locally before running this isolated test." >&2
  exit 1
fi

sudo -u postgres psql -v ON_ERROR_STOP=1 -c "drop database if exists ${db_name} with (force);" >/dev/null
sudo -u postgres psql -v ON_ERROR_STOP=1 -c "create database ${db_name};" >/dev/null
trap 'sudo -u postgres psql -c "drop database if exists ${db_name} with (force);" >/dev/null 2>&1 || true' EXIT
cd "$root"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$db_name" -q \
  -f supabase/tests/internal_user_management_fixture.sql \
  -f supabase/tests/internal_user_management.test.sql
echo "Isolated internal user management test passed."
