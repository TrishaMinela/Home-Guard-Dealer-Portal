# Expired invitation link requests

When an invitation link has expired (or is damaged), the `/auth/invite` page lets the person ask for a new one. The right administrators see the request in their notification bell and can resend the invitation, or dismiss the request, right inside the bell.

## What the invited person sees

- **Expired link:** "Your invitation has expired", Trisha's description and pending notice, an email field, and one **Request New Invitation Link** button. No Contact, Sign In or Forgot Password links.
- **Damaged or incomplete link:** the same request form, plus **Return to Portal Sign In**.
- **Used link:** unchanged (sign in, or contact Home Guard).

The expired link carries no email or token, so the person types the address. After they submit, the page always shows the same confirmation, whatever the address is. Nobody is signed in, and no invitation is sent at this step. The button is disabled while the request is sending, so repeated clicks send one request.

All wording is in `src/features/invite-requests/inviteRequestCopy.ts`. Strings marked VERBATIM are Trisha's exact text.

### The 24-hour sentence

"Invitation links expire 24 hours after they are sent." stays hidden until the live Supabase email link expiry is confirmed at 86400 seconds (Supabase Dashboard > Authentication > Email > Email OTP Expiration, `mailer_otp_exp`). To turn it on:

1. Set `VITE_INVITE_LINK_24H_CONFIRMED=true` in the Vercel project (Production).
2. Redeploy.

Any other value, or no value, keeps the sentence off. The switch is in `src/features/invite-requests/inviteRequestConfig.ts`.

## Server

`POST /api/invite-link-requests` is rewritten to `/api/dealer-user-access?resource=invite-requests`, so the project still has 12 functions. The code is in `api/_lib/inviteLinkRequests.ts`.

| Action | Who | What it does |
| --- | --- | --- |
| `submit` `{ email }` | Anyone | Calls `submit_invite_link_request`. It always returns `200 { message }` with the same confirmation. |
| `check` `{ requestId }` | An admin who may act on it | Run when an admin opens a request. If the person finished setup or lost the invited access, the request is closed as **No longer pending** (logged, nothing sent). |
| `resend` `{ requestId }` | Super Admin; Dealer Admin of that dealership; Billing Admin for billing-client requests | Takes a server lock, runs the existing resend endpoint for that person in-process with the caller's own token, and marks the request resolved only if that endpoint returns 200. Answers "A new invitation has been sent successfully." On failure the request stays open with the error and the lock is released, so the admin can retry. |
| `dismiss` `{ requestId }` | Same as resend | Closes the request. Nothing is sent. |

A `resend` goes through the endpoint that matches the request and the admin:

| Request | Admin | Existing endpoint |
| --- | --- | --- |
| Dealer | Dealer Admin | Team Management resend |
| Dealer | Super Admin | Dealer Details > Access resend |
| Internal | Super Admin | Internal User Management resend |
| Billing client | Super Admin or Billing Admin | Billing Access `resend_client` |

If a request isn't found, or the caller isn't allowed to act on it, the answer is 404 either way. That way a request id from another dealership reveals nothing.

### Repeated clicks

- The bell and the request panel ignore clicks while an action is running, and disable the buttons.
- The server takes a lock on the request (`claim`) before sending. A second resend, or a dismiss, while one is running gets 409 `in_progress`. A lock left by a crashed call expires after two minutes.
- A resolved request can't be resent again (409 `not_open`).

### Audit

Every admin action is logged in `invite_link_request_events` with who (`actor_user_id`, `actor_email`) and when (`created_at`). The request keeps `resolved_by`, `resolved_by_email` and `resolved_at`. The existing resend endpoints also write their own audit rows, as before. No token or password is ever stored or shown.

### Rate limits

Rate limits are kept in Postgres, so they need no new service or secret:

- 10 requests per IP per 15 minutes.
- 3 requests per email per hour.

A throttled request gets the same answer as any other and is simply not recorded. The keys are HMAC-SHA256 hashes made with the server-only service-role key, so the table never holds a raw IP or email. Rows older than one day are deleted.

### Dedupe

There is one open request per person, enforced by a partial unique index. A repeat raises `request_count` and adds a history event, so there is still only one bell entry.

## Who is notified

- **Internal invitations** (Super Admin, Billing Admin, HGI Representative): Super Admins.
- **Dealer invitations:** that dealership's active Dealer Admins, plus Super Admins.
- **Billing-client invitations:** Super Admins and Billing Admins.
- HGI Representatives and Dealer Members never see requests. Billing Admins see only billing-client requests.

Row-level security on the new tables enforces all of this. The bells also only load requests for Super Admins, Billing Admins and Dealer Admins.

## In the bell

Each request shows: User email, Requested role, Dealer / company (dealer requests only), Requested (date and time), Request status, and, once handled, who handled it and when. Open requests have **Resend Invitation** (primary), **View User** and **Dismiss**. The result appears on the entry straight away, and the status updates without leaving the page.

View User opens the matching record, where the same request panel shows the fields, actions and full history:

- Dealer request (admin console): `/admin/dealers/<id>/access?inviteRequest=<id>`
- Internal request: `/admin/users?inviteRequest=<id>`
- Billing-client request: `/admin/billing/access?inviteRequest=<id>`
- Dealer request (dealer portal): `/company/team?inviteRequest=<id>`

Unread means the request is open and this admin hasn't opened it yet. Each admin has their own read receipts in `invite_link_request_reads`. Resolved, dismissed and no-longer-pending requests stay in the bell as read history.

## Database (not applied)

The SQL is in `supabase/proposed/`:

- `NOT_APPLIED_20261204200000_invite_link_requests.sql`
- `..._precheck.sql`: read-only.
- `..._rollback.sql`

The change is purely additive. It adds four new tables, row-level security and grants for those four tables only, and three new functions. It changes no existing table, policy, function, role or Auth setting. Apply the forward file only after Trisha approves, by name, on `udbcnpjtwhmjzpjjhoph`. Never run `supabase db push`.

**Deploy order:** apply the database change before or together with the release that ships this code. Until it is applied, the page still shows its confirmation, but requests are not recorded and the bell shows nothing extra.

## Tests

- `tests/inviteLinkRequestsApi.test.ts`: the server against fakes, plus the real Team Management handler. Authorization, the lock, resolve-on-success, audit and auto-close.
- `tests/inviteLinkRequestsSql.test.ts`: static checks, then `scripts/run-invite-link-requests-test.sh` on a throwaway local Postgres (`supabase/tests/invite_link_requests.test.sql`, plus request and resend-claim races).
- `tests/inviteRequestNotifications.test.ts`
- `tests/inviteRequestsBrowser.test.ts`: the bell actions, panel, roles and auto-close, at 1440 and 390.
- `tests/expiredInviteBrowser.test.ts`: the expired, used and invalid pages.
