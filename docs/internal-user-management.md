# Internal User Management (Super Admin)

Super Admin → System → **User Management** (`/admin/users`). Super Admins can invite and manage Home Guard Industries staff. Dealer Admins and Dealer Members stay in each dealer's own Access page. Nothing about dealer invitations, memberships or data isolation was changed.

## The three roles and where they live

There is no new role column and no new user table. A role is the same combination of existing tables that the Billing Access page already writes.

| Role on the page | `home_guard_admins` | `billing_internal_admins` | `billing_access_managers` | What it can do today |
| --- | :-: | :-: | :-: | --- |
| Super Admin | yes | yes | yes | Everything, including this page, Billing Access, dealer credentials and Portal administrators. The sidebar footer calls this "Access manager · Billing admin". |
| Billing Admin | yes | yes | no | Home Guard admin tools plus AI Usage and Billing. Cannot manage internal users or dealer credentials. |
| HGI Representative | yes | no | no | Home Guard admin tools (dealers, leads, inventory, AI Usage). No billing administration, no user management. |

A person is internal only if they have a `home_guard_admins` row. The Portal already decides what each admin sees from these three tables, so a role takes effect on the person's next sign-in without any other change.

On HGI Portal Dev today (counts only): 4 internal users, 3 Super Admins, 1 Billing Admin, 0 HGI Representatives, none pending or disabled. Nobody is both internal and a dealer user.

## What was built

- `src/pages/InternalUsersPage.tsx`: summary counts, the table, the Invite User dialog, a Manage dialog and confirmation dialogs.
- `api/_lib/internalUserManagement.ts`: the server. It is reached at `/api/internal-users`, which `vercel.json` rewrites to the existing `billing-access-management` function (`?resource=internal-users`), so the project does not need a new serverless function.
- `src/features/internal-users/internalRoles.ts`: the role mapping and the safety rulebook, shared by the server, the tests and the screen.
- `supabase/proposed/NOT_APPLIED_20261202160000_internal_user_management.sql` (and rollback): see below.

## How an invitation works

1. The browser sends only the signed-in person's own token. The server checks that it belongs to a billing access manager (Super Admin) using the existing `is_billing_access_manager()` check. Everyone else gets 401 or 403 before any data is read.
2. The server validates the email and role, then asks the database function to confirm the caller is a full Super Admin (a preflight that changes nothing). This also proves the function exists before any email can be sent.
3. It looks for an existing Supabase Auth account by email.
   - No account: it sends the invitation with the existing Supabase `inviteUserByEmail` flow and the existing `/auth/invite` link, so the existing password-setup page, branded email template and SMTP settings are reused unchanged.
   - Confirmed account: no email, no new account. The role is assigned and the page says so.
   - Account with an unaccepted invitation: a fresh invitation is sent to the same account.
   - Already internal: refused as a duplicate. Dealer or billing-client accounts: refused.
4. The role is written by one database function in one transaction. The page shows a success message only after that succeeds.

## Safety rules (server rulebook and database function both enforce them)

- Only a Super Admin can list or change anything. Hiding the link is not the protection; the API and the database function refuse everyone else.
- Nobody can change, disable or remove their own access, so nobody can raise their own role.
- The last usable Super Admin (confirmed, has signed in, not disabled) cannot be demoted, removed or disabled. The database function checks this under a lock so two simultaneous requests cannot both succeed.
- A person never holds two internal memberships.
- Supabase Auth users are never deleted. Removing access deletes only the internal membership rows. Disabling blocks sign-in with Supabase Auth's per-user block and keeps the role, so Reactivate restores it. A browser session that was already open can last up to an hour after a disable. Removing access takes effect immediately because every database rule reads the membership tables.
- Canceling a pending invitation removes the role. The emailed link can still be used to set a password, but it then grants no access.
- The service-role key is read only from the server environment. The browser never sees it.
- Every change writes a credential-free row to `billing_access_audit_log`.

## Backend change that needs approval (not applied)

`supabase/proposed/NOT_APPLIED_20261202160000_internal_user_management.sql`

- Adds one function, `public.manage_internal_user_access(...)`. Only the server (`service_role`) can run it. Signed-in browser users, anonymous users and the public cannot.
- Allows eight new `internal_*` event names in `billing_access_audit_log`.
- Changes no existing table, row, policy, sign-in setting, email setting, dealer, lead, webhook or integration.
- Apply this one file by name on HGI Portal Dev (`udbcnpjtwhmjzpjjhoph`). Never run a database push and never run it twice.
- Rollback: `NOT_APPLIED_20261202160000_internal_user_management_rollback.sql`, also run by name. It drops the function and restores the earlier audit-log check as NOT VALID so history rows are kept. Role changes already made are not undone.

Until it is applied, the page still loads and lists everyone (read only), shows a plain notice, disables Invite and the change buttons, and sends nothing.

## Not changed on purpose

- The existing Billing Access page and its "Portal administrators" section still work. They write the same three tables, so both screens agree. The new page is the general home for all three roles.
- The sidebar footer label ("Access manager · Billing admin") was left as is. Renaming it to "Super Admin" is a small follow-up.
- Dealer Access invitations, Door Builder, CRM, Opta, Personify, leads and webhooks are untouched.

## Tests

```
npm test                                           # includes the rulebook, API and page tests
./scripts/run-internal-user-management-test.sh     # SQL function on a throwaway local Postgres
./scripts/run-internal-user-management-integration.sh   # real server code + real SQL function, mock email
node --experimental-strip-types scripts/verify-internal-users-ui.mjs <port> <shots-dir>   # browser flows, 5 widths
```

Only synthetic people are used. Email is mocked and no real project is contacted.

Still to verify after approval and deployment, with real services: the real HGI-branded invitation email arrives through Personify SMTP, the invited person completes real account setup from the emailed link, and a real sign-in lands with the assigned role. These cannot be exercised without sending real email and changing the live database.
