# Lead proposals: local database checks (disposable Postgres only)

These scripts test the **proposed, not applied** SQL in `supabase/proposed/NOT_APPLIED_2026120200*_leads_*`.
They run **only** against a throwaway local Postgres reached through a unix-socket directory. The script refuses anything else, so it cannot reach the hosted Supabase project. All data is synthetic (`seed.sql`).

| File | What it is |
|---|---|
| `leads_local_fixture.sql` | Replica of the live objects the functions read: the roles, `auth.uid()`, the `leads` columns, the two live SELECT policies on `leads`, `is_active_dealer_member()` and the live default privileges (which grant anon EXECUTE on new functions unless revoked). It was read from the live catalogs with SELECT only on 2026-12-01. |
| `seed.sql` | Synthetic leads (`-v n=...`) spread across 20 dealerships (one of them inactive) and HGI direct. It includes repeated contacts, mixed-case emails with stray spaces, missing emails, the same email at two dealerships, accented names and tied timestamps. |
| `leads_db_check.py` | `security`, `parity [sizes]` and `perf [sizes]`. When the Phase 2 file is absent (the Phase 1 PR), it runs the Phase 1 checks only. |
| `parity.ts` | Compares the SQL results with the portal's own TypeScript (`src/utils/leadContacts.ts`). |

## Setup (PostgreSQL 17, ICU en-US like the hosted project; settings match the hosted instance)
```sh
initdb -D /tmp/leadspg/data -U postgres -A trust --encoding=UTF8 --locale-provider=icu --icu-locale=en-US --locale=C.UTF-8
cat >> /tmp/leadspg/data/postgresql.conf <<'CONF'
unix_socket_directories='/tmp/leadspg'
listen_addresses=''
port=55467
shared_buffers=224MB
work_mem=2184kB
jit=off
CONF
pg_ctl -D /tmp/leadspg/data -l /tmp/leadspg/log.txt start
python3 -m venv /tmp/leadsvenv && /tmp/leadsvenv/bin/pip install "psycopg[binary]"
export PGTEST_SOCKET=/tmp/leadspg PGTEST_PORT=55467
/tmp/leadsvenv/bin/python supabase/tests/proposed/leads/leads_db_check.py security
/tmp/leadsvenv/bin/python supabase/tests/proposed/leads/leads_db_check.py parity 1000 10000
/tmp/leadsvenv/bin/python supabase/tests/proposed/leads/leads_db_check.py perf 1000 10000 100000 500000
```
Each run creates and drops its own databases (`sec1k`, `par<n>`, `perf<n>`) on that local server.
Timings are measured from the client as the `authenticated` role, with the live 8-second `statement_timeout`. Each figure is the median of 5 runs.
