# Dealer Member access review (2 Dec 2026)

Scope: what a signed-in **Dealer Member** can reach in the Dealer Portal, checked at every layer. Dealer Admins, Home Guard staff and billing users are unchanged.

## Result

A Dealer Member could already change nothing through the API or the database. Every write path checks for Dealer Admin or Home Guard staff. The gaps were in the UI: Members saw **Company Profile**, **Website Branding Studio** and **Settings** in read-only mode. This PR removes those from the Member sidebar and blocks their URLs. **No database change is required.**

| Layer | Before | After |
|---|---|---|
| Sidebar | 5 items, including Company Profile and Settings | Members: Dashboard, Leads, Marketing Tools. Admins: unchanged |
| Direct URLs `/company`, `/company/branding`, `/settings` | Pages opened read-only | "Access denied" panel with a Dashboard link. The page never mounts, so none of its data is fetched |
| Marketing Tools | "Add a logo in Company Profile" link | Members see "Ask a Dealer Admin at your dealership to add a logo." (text, no link) |
| Lead notifications | Built from every row the leads query returned | Also filtered to this dealership (RLS already does this) |
| `api/` endpoints | Dealer Admin or Home Guard staff only | Unchanged. Tested with a Member token: all answer 401 or 403 and write nothing |
| RLS and database functions | Admin and staff only for writes | Unchanged (read-only review below) |

## API endpoints (`api/`)

| Endpoint | Gate | Member result in tests |
|---|---|---|
| `dealer-light-logo` | Home Guard staff, or `dealer_users.role = 'dealer_admin'` for that dealer | 403 |
| `dealer-marketing-context` | Billing access operator or manager (Home Guard) | 403 |
| `dealer-crm-integrations` | Billing access manager (Home Guard) | 403 |
| `dealer-door-builder-webhook` | `can_manage_door_builder_webhooks()` (Home Guard) | 403 |
| `dealer-user-access` | Billing access operator; password actions need an access manager | 403 |
| `marketing-banners` | Home Guard admin | 403 |
| `billing-access-management` | Billing access operator or manager | 403 |
| `openai-*`, `cron-*` | Home Guard billing admin or the cron secret | Not dealer-facing |

## Live database review (read-only, project udbcnpjtwhmjzpjjhoph)

Queried `pg_policies`, `pg_proc`, and the table and function grants. Nothing was written.

- Every table in `public` has RLS enabled. There are no views.
- The only write policy in `public` that isn't limited to Home Guard staff is `notification_reads` INSERT, and that one still requires a Home Guard admin.
- `dealers`
  - SELECT: `is_active_dealer_member(id)` or Home Guard staff.
  - UPDATE and INSERT: Home Guard staff only.
  - **A Member cannot UPDATE `dealers` directly.** Neither can a Dealer Admin. Dealer edits go through the gated functions.
- `leads`: SELECT only through `is_active_dealer_member(dealer_id)`, so each dealer sees its own leads. There are no dealer write policies.
- `dealer_users`: a user can read only their own membership row.
- CRM, webhook, onboarding and audit tables: Home Guard staff only.
- Storage (`dealer-logos`, `dealer-fonts`): writes need `is_active_dealer_admin(...)` or Home Guard staff. Deletes need `role = 'dealer_admin'`.
- Every `update_my_dealer_*` function and `request_my_dealer_slug` (SECURITY DEFINER) raises `42501 Dealer Admin access is required` unless the caller's role for that dealer is `dealer_admin`.

`tests/sql/dealerMemberRlsHarness.sql` copies these policies onto a throwaway local Postgres. There, a Member updates 0 dealer rows, 0 lead rows and 0 role rows, cannot insert a dealer, and sees only their own dealer and leads. Home Guard staff can still read and update everything.

## Minor findings (not exploitable by Members; optional)

1. **anon can execute five functions:** `request_my_dealer_slug`, `update_my_dealer_logo_placement`, `update_my_dealer_typography`, `approve_dealer_slug_request` and `reject_dealer_slug_request`.
   - Each one rejects a caller who isn't signed in, so this isn't exploitable today.
   - An optional proposal revokes anon EXECUTE: `supabase/proposed/NOT_APPLIED_20261202150000_revoke_anon_dealer_rpc_execute.sql`, with a rollback file. **Not applied.**
2. **`update_my_dealer_typography` doesn't check that the dealership is active,** unlike the newer functions. A Dealer Admin of a disabled dealership could still change fonts. This is Admin-only and low impact, so I wrote no proposal.
3. **Public Door Builder functions are executable by anon:** `submit_public_lead`, `capture_ai_admin_issue`, `complete_ai_visualization_workflow` and `sync_ai_visualization_workflow_usage`. This looks intentional for the public builder and is out of scope here.
4. **Members can read the whole `dealers` row for their own dealership.** The Portal needs that for branding and marketing. Secrets such as webhook and CRM credentials are in separate tables that only Home Guard staff can read.

## Passwords

Members no longer see Settings, which is where Change password lived. They reset their password with **Forgot password?** on the sign-in page, which still works. Dealer Admins keep Settings and Change password.
