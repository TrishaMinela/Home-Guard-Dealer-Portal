#!/usr/bin/env bash
# Throwaway database only. Never point this at the live Supabase project.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
db_name="dealer_onboarding_checklist_grants_test"

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is not installed. Install PostgreSQL locally before running this isolated test." >&2
  exit 1
fi

sudo -u postgres psql -v ON_ERROR_STOP=1 -c "drop database if exists ${db_name} with (force);" >/dev/null
sudo -u postgres psql -v ON_ERROR_STOP=1 -c "create database ${db_name};" >/dev/null
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$db_name" \
  -f "$root/supabase/tests/inactive_dealer_access_fixture.sql" \
  -f "$root/supabase/tests/dealer_onboarding_checklist_grants.test.sql"
echo "Isolated checklist grant test passed."
