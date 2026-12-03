# Dealer Team Management (Company Profile > Team Management)

Dealer Admins invite and manage the Dealer Admins and Dealer Members of **their own dealership**.
It reuses the existing dealer membership table (`dealer_users`), the existing audit log
(`dealer_user_access_audit_log`), the existing Supabase invitation (the HGI-branded template sent
through Personify SMTP) and the existing `/auth/invite` account setup page.

## Who sees what

| Person | Team Management tab | `/company/team` | `/api/dealer-team` |
| --- | --- | --- | --- |
| Dealer Admin (one dealership, active) | Yes | Team list and actions | 200 |
| Dealer Member | No (Company Profile is hidden) | Access denied, nothing fetched | 403 |
| Super Admin, Billing Admin, HGI Representative, billing client | Not in the dealer portal | n/a | 403 |
| Dealer Admin of an inactive dealership | No (portal paused) | n/a | 403 `dealer_unavailable` |

## Security model

1. The browser sends only its own sign-in token and the action (`invite`, `resend`, `change_role`,
   `remove`, `cancel_invite`) with an email and, where needed, a role. It never sends a dealer id; if it
   does, the server answers 400 `dealer_id_not_allowed` and does nothing.
2. `/api/dealer-team` (a rewrite onto the existing `api/dealer-user-access` function, so no new
   serverless function) verifies the token, then asks the database function
   `manage_dealer_team_member(actor, 'preflight')` which dealership the caller administers. The database
   decides from the caller's single `dealer_users` row; a Dealer Member, a person with two memberships,
   internal staff, billing clients and inactive dealerships are refused.
3. Every write (`add`, `change_role`, `remove`, `cancel_invite`, `resend` audit) goes through the same
   function, which re-checks everything in one transaction under a per-dealership lock: role is
   `dealer_admin` or `dealer_member` only; the target must be in the caller's dealership (for add: must
   not be in another dealership, internal staff or a billing client); the last active Dealer Admin
   (confirmed, has signed in, not disabled) cannot be demoted or removed.
4. The function is `SECURITY DEFINER`, `search_path = ''`, and executable only by `service_role`.
   Signed-in browsers cannot call it. Direct PostgREST writes to `dealer_users` by any signed-in user are
   already blocked by the existing RLS (no write policy); the throwaway-Postgres test proves it.
5. Invitations: a new email gets `auth.admin.inviteUserByEmail` (same call and redirect as the Super Admin
   flow). An existing account gets a membership with no new Auth user (and a fresh invitation if it never
   finished setup). Access is only ever created by a Dealer Admin's explicit invite; signing in never
   creates a membership. Remove and Cancel invite delete only the membership; the sign-in account stays.

## Files

- `api/_lib/dealerTeamManagement.ts` server handler; routed from `api/dealer-user-access.ts` (`?resource=team`).
- `src/pages/DealerTeamPage.tsx`, `src/features/dealer-team/*`, `src/styles/dealerTeam.css` the page.
- `supabase/proposed/NOT_APPLIED_20261203210000_dealer_team_management.sql` (+ `_rollback.sql`) the function.
- `scripts/run-dealer-team-management-test.sh` throwaway-Postgres test (adversarial cases and a race).

Until the SQL is applied, the page lists the team read-only and every change answers 503 `backend_not_enabled`.

## Not tested automatically

Real email delivery through Personify SMTP and a real account setup need a real inbox. The code path is
the existing invitation call, unchanged. A live check needs a test inbox chosen by Trisha.
