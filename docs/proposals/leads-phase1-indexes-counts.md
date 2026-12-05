# Proposal: leads Phase 1, indexes and a counts function (NOT APPLIED)

**Status:** proposal for review. Nothing here has been applied to any hosted database. There has been no `db push` and no migration run. The SQL sits in `supabase/proposed/`, which the Supabase CLI does not read. **It needs Trisha's explicit approval** before anyone moves it to `supabase/migrations/`.

Related: Phase 0 (code only; separate PR, branch `cursor/leads-no-silent-truncation`) and Phase 2 (stacked draft PR, branch `cursor/leads-phase2-server-contacts-proposal`).

## What it adds
File: `supabase/proposed/NOT_APPLIED_20261202000000_leads_phase1_indexes_and_counts.sql`

| Object | Purpose |
|---|---|
| index `leads_dealer_id_created_at_id_idx (dealer_id, created_at desc, id desc)` | Matches the dealer lead read (`dealer_id = X order by created_at desc, id desc`), including Phase 0's page-after-cursor reads |
| index `leads_created_at_id_idx (created_at desc, id desc)` | The same order for the admin read (all leads) |
| function `lead_contact_key(dealer_id, email, phone, first_name, last_name, id)` | The database twin of `contactKeyFor()` in `src/utils/leadContacts.ts`. Its rules: one contact per dealership by trimmed lowercased email; otherwise a 10-digit phone plus the name; otherwise the submission on its own. It is IMMUTABLE and reads no table. |
| function `lead_contact_metrics(p_dealer_id, p_hgi_only, p_month_start, p_since)` | The dashboard numbers: Total Contacts, Total Submissions, New Contacts This Month and Last 30 Days, submissions in each period, and how many are marked New. |

Nothing else changes: no table, column, policy, trigger, data, auth, email or integration change.

## Security model
- `lead_contact_metrics` is **SECURITY INVOKER**. It reads `public.leads` as the signed-in user, so the existing RLS policies decide what is counted:
  - a dealer user counts only their own active dealership
  - a Home Guard admin counts everything
  - anyone else counts nothing
  - passing another dealership's id returns zeros
- `search_path` is pinned to `''`, and every name is schema-qualified.
- The live default privileges grant EXECUTE on new public functions to `anon`. So the file runs `REVOKE ALL ... FROM PUBLIC, anon` explicitly and grants `authenticated` (and `service_role`) only.
- Both functions are STABLE or IMMUTABLE (read-only). They run inside a read-only transaction.

## Tests (disposable local Postgres 17, ICU en-US, the hosted instance's memory settings; synthetic data only)
The harness is in `supabase/tests/proposed/leads/` (see its README). It was run with this file only; the Phase 2 file was absent.
- **Security: 28 of 28 pass.**
  - All of the following hold:
    - Both functions are SECURITY INVOKER and have an empty `search_path`.
    - Both are read-only.
    - Neither anon nor PUBLIC has EXECUTE; authenticated does.
    - anon calls fail with "permission denied".
  - Admins count every row, every contact and HGI-only correctly.
  - Dealer isolation holds: a dealer user counts only their own dealership. Asking for another dealership or HGI direct returns zeros.
  - A second dealer is isolated the same way.
  - A member of an inactive dealership, and a user with no dealership, count nothing.
  - Applying the file changes no lead row, policy or table grant. The rollback removes exactly the added objects and leaves the 6 live indexes. The file re-applies cleanly, twice.
- **Parity: pass.** `lead_contact_metrics` equals the portal's `leadContactMetrics()` for all leads and for one dealership, at 1,000 rows (and at 10,000 in the full run).

### Performance (final run; median of 5, as `authenticated`, 8 s timeout; local disposable Postgres)
| Leads | Admin keyset page of 1,000 (live indexes → with Phase 1) | Dealer keyset page, first | Dealer keyset page, middle | Admin counts (Phase 1) | Dealer counts (Phase 1) | Admin counts with Phase 2's stored key |
|---|---|---|---|---|---|---|
| 1,000 | 11.1 ms → 9.9 ms | 0.8 ms → 0.9 ms | 0.6 ms → 0.7 ms | 13.3 ms | 1.4 ms | 1.8 ms |
| 10,000 | 9.9 ms → 10.6 ms | 5.7 ms → 5.6 ms | 3.0 ms → 2.9 ms | 143 ms | 7.9 ms | 12.4 ms |
| 100,000 | 9.9 ms → 10.3 ms | 33.5 ms → 16.1 ms | 22.8 ms → 23.5 ms | 1.5 s | 87.8 ms | 175 ms |
| 500,000 | 10.1 ms → 10.1 ms | 23.6 ms → 15.7 ms | 26.4 ms → 15.4 ms | **7.1 s** | 498 ms | 1.0 s |

Dealer rows are about 3% of the total, for example 15,000 at 500,000. The raw numbers are in `docs/proposals/results/leads-phase1/perf.json`.

**Reading the numbers:**
- The indexes mostly help dealer reads at 100k and above. The admin read is already served by the live `created_at` index.
- The admin counts are fine up to about 100,000 leads (1.5 s). Near 500,000 they approach the 8-second limit (7.1 s), because the contact key is recomputed for every row.
- Phase 2 stores the key in a generated column, and the same function then takes 1.0 s at 500,000.
- If Phase 1 ships alone and admin-wide volume is expected to pass about 150,000 leads, apply Phase 2 soon after.

## Portal code (after approval only)
No portal code in this PR. That is deliberate: code that calls a function that does not exist yet would break the dashboards if it merged first. Once the function is applied, `DashboardPage` and `AdminDashboardPage` would read their cards from `supabase.rpc('lead_contact_metrics', { p_dealer_id, p_month_start })`. The browser's month start would be passed in, as the dashboards use today. The client-side calculation stays as a fallback behind a flag until the numbers have been compared live.

## Applying (only after approval)
1. Record the current production deployment and take the read-only fingerprint (lead counts and md5s), as before.
2. Copy the file to `supabase/migrations/<new timestamp>_leads_phase1_indexes_and_counts.sql` unchanged, in its own PR.
3. Apply it through the normal reviewed migration path, then compare the before and after fingerprints (lead rows unchanged).
4. Check grants live: `has_function_privilege('anon', 'public.lead_contact_metrics(uuid,boolean,timestamptz,timestamptz)', 'EXECUTE')` must be false.

## Rollback
- File: `NOT_APPLIED_20261202000000_leads_phase1_indexes_and_counts_rollback.sql`. It drops the two functions and the two indexes. Lead data, policies and table grants are untouched.
- Revert any portal code that calls `lead_contact_metrics` first.
- If Phase 2 was applied, roll Phase 2 back first, because its generated column depends on `lead_contact_key`.
