# Proposal: leads Phase 2, server-side contacts (NOT APPLIED)

**Status:** proposal for review, stacked on Phase 1. Nothing has been applied to any hosted database. There has been no `db push`. **It needs Trisha's explicit approval**, including for the one table change described below.

## What it adds
File: `supabase/proposed/NOT_APPLIED_20261202010000_leads_phase2_server_contacts.sql`. It requires Phase 1.

| Object | Purpose |
|---|---|
| **column** `leads.contact_key` (text, `GENERATED ALWAYS AS (lead_contact_key(...)) STORED`) and index `(contact_key, created_at desc, id desc)` | The contact grouping key, computed by Postgres from each row. It is never written by anyone. |
| `lead_contact_metrics(...)` (replaced) | The same signature and results as Phase 1, but grouping by the stored key, so it is about 7x faster at 500k |
| `lead_contacts_page(p_dealer_id, p_hgi_only, p_search, p_status, p_sort, p_after, p_limit, p_search_dealer_names)` | One page of contacts (25 by default, clamped to 1–1,000), with totals and a `cursor` for the next page |
| `lead_contact_history(p_lead_id, p_limit)` | Every submission of the contact that owns a lead id, newest first. This serves View Lead and the `/leads/:id` and `/admin/leads/:id` deep links. |
| `lead_submissions_export(..., p_after_created_at, p_after_id, p_limit)` | "Export Leads" in keyset chunks (clamped to 1–5,000), with the CSV's Contact ID and Contact Submissions columns |
| `lead_contacts_export(..., p_after_key, p_limit)` | "Export Contacts" in contact-key chunks for very large lists |

### Why a stored column (a table change; needs explicit approval)
- Under RLS, Postgres uses an index for a condition only if every function in it is LEAKPROOF, and only a superuser can mark a function LEAKPROOF. An index on the expression `lead_contact_key(...)` is therefore never used for a signed-in user. Measured on the local copy, a 1,000-row export chunk hit the 8-second timeout.
- A stored column compared with plain `=` (leakproof) does use its index.
- Checked read-only on live:
  - there are no triggers, views or publications on `leads`
  - ingestion (`submit_public_lead`) inserts explicit columns
  - the portal and `api/` select explicit column lists
- So no CRM, Opta, Zapier, Personify or webhook payload changes. Adding the column rewrites the table under a brief exclusive lock, which takes milliseconds at 161 rows.
- **Caveat:** if the grouping rules ever change, the column must be dropped and re-added. That would be a new migration.

## Behavior, the same as the portal today (checked by golden parity tests)
- **Grouping.** Contacts are per dealership:
  - by trimmed, lowercased email
  - otherwise by a 10-digit phone plus the name
  - otherwise each submission on its own
- **Search.**
  - Search is a case-insensitive *partial* match on first name, last name, "first last", email, phone or ZIP, plus the dealership name on All Leads (`p_search_dealer_names`).
  - It uses plain `strpos`: `%`, `_`, quotes and backslashes are ordinary characters.
  - A contact is listed when any of its submissions matches. Its full history is still returned.
  - *Typo tolerance later:* it would need the `pg_trgm` extension (not installed live) and a trigram index on a search column. That is a separate approval.
- **Status filter** works the same way (`In_Progress` equals `In Progress`). The **dealer filter** takes a uuid, or `p_hgi_only` for HGI direct.
- **Sorts:**
  - latest (default)
  - oldest
  - name (A–Z, then email, then latest)
  - submissions (most first)
  - Ties are broken as the browser breaks them.
- **Paging** is keyset: pass the previous page's last `cursor`, with no offsets. Leads arriving during a walk cause no duplicates or gaps. The page also returns `total_contacts` and `total_matching_submissions` for the count line.

## Export design
- **Export Leads (submissions):**
  - Call `lead_submissions_export` with `p_limit` 1,000, passing the last row's `(created_at, id)` until a short chunk comes back. Append each chunk to the CSV in the browser, using Blob parts so the page doesn't freeze.
  - Each chunk is an index range read, so cost does not grow with the table. At 500k leads the first chunk takes 16 ms and a middle chunk about 0.23 s for admins.
  - 50,000 rows means about 50 calls, a few seconds in total.
- **Export Contacts:**
  - Up to tens of thousands of contacts, walk `lead_contacts_page` with `p_limit` 1,000. This keeps the on-screen sort.
  - For hundreds of thousands, use `lead_contacts_export`, which reads only its chunk through the `contact_key` index but returns contacts in key order. A finished-file email or download is out of scope; it would need a server job and storage, a separate approval.

## Security model
- Every function is **SECURITY INVOKER** with `search_path = ''`. It reads `public.leads` as the caller, so the existing RLS decides what is visible:
  - a dealer user sees only their own active dealership
  - a Home Guard admin sees everything
  - anyone else sees nothing
  - another dealership's id, or a lead id from another dealership, returns nothing
- `REVOKE ALL ... FROM PUBLIC, anon` is explicit (the live default privileges would otherwise grant anon), with GRANT to `authenticated` and `service_role` only.
- All the functions are STABLE (read-only) and run inside read-only transactions. No function writes anything.

## Tests (disposable local Postgres 17, ICU en-US, the hosted instance's memory settings; synthetic data only)
The harness is in `supabase/tests/proposed/leads/`. Raw output is in `docs/proposals/results/leads-phase2/`.
- **Security: 92 of 92 pass.**
  - **Function properties.** All 6 functions:
    - are SECURITY INVOKER
    - have an empty `search_path`
    - are read-only
    - give no EXECUTE to anon or PUBLIC, and do give it to authenticated
  - **anon** gets "permission denied" on every function.
  - **`contact_key`** is a stored generated column. It cannot be written, and it equals `lead_contact_key()` on every row.
  - **Admin** sees every contact exactly once across pages, every submission once in the export, every contact once in the contacts export, and history for any dealership, HGI direct or inactive dealer.
  - **Dealer isolation.** A dealer user:
    - lists only their own contacts
    - gets nothing when asking for another dealership's id or HGI direct
    - gets no history for another dealership's lead id or an HGI lead id (deep links)
    - can open their own history
    - exports only their own submissions and contacts, and all of them
    - cannot see the same email at another dealership
  - A second dealer is isolated the same way. A member of an inactive dealership, and a user with no dealership, see nothing.
  - **Hostile input.** Hostile searches (`%`, `_`, `\`, `'; drop table ...`, regex characters) are plain text and change nothing. Page size is clamped (−5 becomes 1, 100,000 becomes 1,000). An unknown sort falls back to latest.
  - **Rollback.** Applying the file changes no lead values, RLS policy or table grant.
    - The Phase 2 rollback alone restores working Phase 1 counts and removes the column.
    - The full rollback removes every proposed object and leaves the 6 live indexes.
    - The file re-applies cleanly, twice.
- **Golden parity against the portal's TypeScript: pass at 1,000 (55 scenarios) and 10,000 (39 scenarios).** The scenarios cover all 4 sorts, searches (name, mixed case, phone fragment, ZIP, "first last" with spaces, accented names, dealership name), status filters, one dealership, HGI only, a dealer user, the contacts export and the metrics. Contacts, order, contact id, latest id, counts, matching counts and the display fields are identical.
- **Boundaries.**
  - A full keyset walk returns every contact once.
  - Inserting 30 leads mid-walk causes no duplicate or missing contact.
  - Export chunks of 37 return every dealer submission once, newest first.

### Performance (median of 5, as `authenticated`, 8 s timeout)

**Home Guard admin (all leads)**

| Leads | Counts | Page 1 | Page after 1,000 contacts | Name sort | Search | History | Export Leads chunk, first | Export Leads chunk, middle | Export Contacts chunk, first | Export Contacts chunk, middle |
|---|---|---|---|---|---|---|---|---|---|---|
| 1,000 | 2 ms | 5 ms | 4 ms | 7 ms | 9 ms | 0 ms | 15 ms | 8 ms | 6 ms | 4 ms |
| 10,000 | 12 ms | 26 ms | 28 ms | 48 ms | 78 ms | 0 ms | 39 ms | 24 ms | 13 ms | 16 ms |
| 100,000 | 175 ms | 358 ms | 348 ms | 553 ms | 778 ms | 1 ms | 14 ms | 33 ms | 13 ms | 40 ms |
| 500,000 | 1.0 s | 2.0 s | 2.1 s | 2.9 s | 4.1 s | 1 ms | 16 ms | 215 ms | 13 ms | 736 ms |

**Dealer user (about 3% of leads: 30 / 300 / 3,000 / 15,000)**

| Leads | Counts | Page 1 | Page after 1,000 contacts | Name sort | Search | History | Export Leads chunk, first | Export Leads chunk, middle | Export Contacts chunk, first | Export Contacts chunk, middle |
|---|---|---|---|---|---|---|---|---|---|---|
| 1,000 | 1 ms | 3 ms | 2 ms | 4 ms | 3 ms | 0 ms | 2 ms | 2 ms | 2 ms | 2 ms |
| 10,000 | 4 ms | 7 ms | 5 ms | 8 ms | 12 ms | 1 ms | 13 ms | 9 ms | 12 ms | 7 ms |
| 100,000 | 35 ms | 41 ms | 39 ms | 43 ms | 86 ms | 0 ms | 49 ms | 68 ms | 28 ms | 91 ms |
| 500,000 | 304 ms | 332 ms | 332 ms | 376 ms | 617 ms | 0 ms | 51 ms | 325 ms | 30 ms | 41 ms |

**Reading the numbers:**
- Dealer screens stay well under 1 s at every size.
- History, deep links and export chunks stay fast at every size, because they are index range reads.
- Admin page calls group all of the admin's leads on every call, so they grow with the table:
  - 1,000 leads: 5 ms
  - 100,000 leads: about 0.35 s
  - 500,000 leads: about 2 s (search about 4 s)
- 500,000 is still under the 8-second limit, but slow.
- **Path past a few hundred thousand admin-wide leads** (a later proposal, not here): a small `lead_contacts` summary table kept up to date at insert time. That makes admin pages index reads, but it touches the ingestion path, so it needs its own review.

## Portal code (after approval only)
No portal code in this PR. That is deliberate: calling functions that do not exist yet would break the Leads pages. After the migration is applied, a follow-up PR behind a flag would:
1. Switch `LeadsPage` and `AdminLeadsPage` to `supabase.rpc('lead_contacts_page', ...)`, sending the search, status, dealer and sort and keeping the cursor of each page.
2. Open View Lead and deep links through `lead_contact_history`.
3. Build both CSVs from the chunked export functions.
4. Read the dashboard cards from `lead_contact_metrics`.
5. Keep Phase 0's full load as the fallback until a live read-only comparison matches. Then retire it.

## Applying (only after approval)
1. Apply Phase 1 first (see its doc).
2. Record the production deployment and take the read-only fingerprint.
3. Copy the file to `supabase/migrations/<new timestamp>_leads_phase2_server_contacts.sql` unchanged, in its own PR, and apply it through the reviewed migration path.
4. Check that lead values are unchanged and that `has_function_privilege('anon', ..., 'EXECUTE')` is false for each function.

## Rollback
- File: `NOT_APPLIED_20261202010000_leads_phase2_server_contacts_rollback.sql`. Revert any portal code that calls these functions first. The file then:
  1. drops the five Phase 2 functions and the index
  2. restores Phase 1's `lead_contact_metrics`
  3. drops the `contact_key` column
- The column is derived from each row, so no data is lost.
- Lead rows, policies and grants are untouched.
- Phase 1 can then stay, or be rolled back with its own file.
