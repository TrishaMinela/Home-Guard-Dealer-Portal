#!/usr/bin/env bash
# Builds a throwaway database and runs the Main HGI branding proof (forward file, then rollback).
# Never point this at the live Supabase project. PSQL defaults to the local postgres superuser.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
db_name="main_hgi_branding_test"
log="/tmp/${db_name}.log"
PSQL=${PSQL:-"sudo -u postgres psql"}
$PSQL -v ON_ERROR_STOP=1 -c "drop database if exists ${db_name} with (force);" >/dev/null
$PSQL -v ON_ERROR_STOP=1 -c "create database ${db_name};" >/dev/null
$PSQL -v ON_ERROR_STOP=1 -d "$db_name" \
  -f "$root/supabase/tests/main_hgi_branding_fixture.sql" \
  -f "$root/supabase/proposed/NOT_APPLIED_20261204160000_main_hgi_door_builder_branding.sql" \
  -f "$root/supabase/tests/main_hgi_branding.test.sql" \
  -f "$root/supabase/proposed/NOT_APPLIED_20261204160000_main_hgi_door_builder_branding_rollback.sql" \
  -f "$root/supabase/tests/main_hgi_branding_rollback.test.sql" \
  >"$log" 2>&1 || { cat "$log" >&2; exit 1; }
$PSQL -d "$db_name" -At -c "select name from test_results order by name;"
echo "Isolated Main HGI branding test passed. Log: $log"
