# Euro-Tech Door & Window • Lead Perfection LP Post v8.1

Disabled by default. No migration, deployment or test lead is part of this change.
The Portal DEV dealer lookup on 15 December 2026 returned active dealer
`f465dcd5-018b-4f48-a814-aa6072893144` (`euro-tech`) in project `udbcnpjtwhmjzpjjhoph`.
Do not reuse that ID in another project without verification.

## Before requesting a test

1. Euro-Tech’s **srs_id** is **710**, confirmed by Pedro at Eurotech. It is the default and the only allowed value on `lp_settings`. Do not substitute another source id. Visit tracking is optional. Pedro said to send whatever tracking the customer’s visit already has, and not to invent campaign values when it has none. `utm_content` and `utm_term` are no longer required dealer settings. The screen does not ask for them, and a save stores null rather than a placeholder. Confirm sender Home Guard Industries, website origin, ZIP/phone conventions, Comments visibility and whether another Zap already feeds LP.
2. Review and test `supabase/proposed/NOT_APPLIED_eurotech_lp.sql` in an authorized isolated environment. Do not apply it to HGI Portal Dev as part of this change. Applying that one file later would create the LP tables and view, restrict them to Euro-Tech, default `srs_id` to 710, and leave the UTM columns null. It inserts no settings row and turns nothing on. The first Super Admin save writes the row. Confirm anonymous and authenticated users cannot access either table and service-role claims are unique. No LP password is specified. The destination is fixed in server code. Keep Supabase service keys server-only. Obtain separate migration and deployment approvals.
3. In Dealer Details → CRM, a Super Admin saves the approved settings disabled. Saving always disables delivery. Both Portal Supabase URLs must point to the pinned project. The Builder uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Verify the dealer again and keep LP_DELIVERY_ENABLED unset until authorized.
4. Agree on an isolated synthetic test, downstream effects (including Zapier and notifications), and an unused submission UUID. Set LP_ONLY_SUBMISSION_ID to that exact lowercase UUID before enabling either switch. Confirm separate authorization for the LP record, then enable saved settings and set the Builder server flag LP_DELIVERY_ENABLED=true only for the controlled window. Send once through the normal submission path. Disable both switches immediately after. An absent, empty, malformed or different UUID blocks delivery even if both switches are enabled. There is no unrestricted mode in this implementation. A broader rollout needs a separate code review and approval. Keep the approved UUID private until the controlled submission. The UUID gates delivery and does not verify the identity of the submitter.

## Access and reconciliation

Open Dealer Details → CRM → Lead Perfection → Delivery history. Filter by status and page through results, newest saved first. Refresh reads the ledger without sending anything. The view shows submission ID, saved, claimed and updated times, status and LP lead ID. Missing means no claim exists. It includes historical and intentionally excluded leads, so compare with the approved UUID and test window. Pending means the attempt has no recorded outcome. Uncertain corresponds to review in the database. Never assume that an absence of confirmation means LP did not receive the lead.

The Portal checks HGI admin membership plus the access manager flag returned by is_billing_access_manager(). The service-role API verifies the same manager membership for the authenticated user because auth.uid() would be unset on that client. A separate billing_internal_admins record is not required. The view and base tables have no browser role grants.


The Builder requests the inserted row only for eligible Euro-Tech submissions. Ignored duplicates return no row. A background task checks settings, inserts a unique pending claim, then posts once via HTTPS JSON to the fixed g234 addlead endpoint. No automatic retries, historical replay or resend control. A settings lookup or scheduling failure can leave a saved lead without a claim. Compare new Euro-Tech door_builder submissions against lp_deliveries by submission_id during the approved window.

Only HTTP 2xx with exact status OK and a numeric ID in the documented lead added message becomes succeeded. Verify lead_id against LP. For stale pending, review, missing outcomes or failed, reconcile with LP by LogNumber before considering any separately authorized manual action. Never clear a claim to force a retry. Invalid means validation stopped the POST. Correct source data before any new authorized attempt. No response body or duplicate contact payload is stored.

The full saved snapshot is formatted as indented labels. Up to 2,000 characters go in notes. Longer details up to 8,000 go in Comments with a pointer in notes. Above 8,000 read notes then Comments. Over 10,000 or an unsafe split is held as invalid. Limits use conservative UTF-16 lengths.

## Tracking and consent on the LP body

`eurotechLpAttribution` in `api/_lib/leadPerfection.ts` is the Portal rule for Euro-Tech’s source id, visit tracking, and consent. It does not post anything. Door Builder draft #68 still builds and posts the lead. It must follow this rule and must not copy `lp_settings.utm_content` or `lp_settings.utm_term` onto the body.

Optional keys are left out of the JSON. They are not sent as null or as an empty string. The earlier sample used null only as a placeholder, and this same note said those placeholders were not sendable. Pedro confirmed the UTM fields are optional. The public ActiveProspect field list (updated 17 February 2026) does not list the UTM names and does not tell senders to post empty placeholders. Lead Perfection’s own API help page for LeadAdd has no field documentation. Until LP says otherwise, omit a tracking or consent key when there is no real value.

The five tracking names are `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, and `utm_term`. Each is included only when the visit has a non-blank value of at most 1,000 characters. The Door Builder quote payload does not capture those values today, and `leads` has no `utm_term` column. Do not add a column or a form field in this change. A later, separate change would have to store the real query-string values before they can be forwarded.

The quote form’s “I agree to be contacted about this door configuration” box is checked by default, is not read by the submit code, and is about this quote. It is not marketing consent. Do not map it, or the fact that a quote was submitted, to `HasConsent`, `CallOptIn`, `TextOptIn`, `EmailOptIn`, or their dates. Those names are optional on the ActiveProspect field list (“True if the vendor has consent”, plus separate call, text, and email opt-in flags). This code includes one only when an explicit true flag is passed in, and includes a date only alongside that true flag. Nothing in the database or the form supplies that flag yet. See the proposed follow-up at the end of this note. Do not build it here.

Other dealers, including Prairie Home Alliance and PSW, get no LP attribution object. Their HubSpot, Zapier, email, and Supabase paths are unchanged.

## Duplicate delivery

One `lp_deliveries` row per `submission_id` is the lock. The primary key rejects a second claim. The Builder inserts that claim before the LP POST and treats HTTP 409 as a duplicate, so it does not post again. The trigger refuses to reopen a claim that has already left `pending`. There is no automatic retry. The service role cannot delete a claim. Supabase also ignores a second insert of the same lead `submission_id`, so a repeated save does not schedule another LP post.

Gaps that remain: LP itself does not deduplicate, so a second successful POST would create a second LP lead. If the worker stops after LP accepts and before the outcome is saved, the claim stays `pending` and is not retried. If settings cannot be read before the claim is inserted, the lead is saved and the history shows `missing`, with no automatic catch-up. `LP_ONLY_SUBMISSION_ID` only allows one approved test id; it is not the duplicate lock. Zapier is separate and is not changed by this work.

## Synthetic shape only

No network call is part of this example. Source 710 is the confirmed Euro-Tech id. Tracking keys that the visit does not have are absent, not null.

```json
{
  "firstname": "Alex",
  "lastname": "Example",
  "email": "alex@example.invalid",
  "phone1": "2025550142",
  "zip": "01234",
  "sender": "Home Guard Industries",
  "srs_id": 710,
  "LogNumber": "d13fe431-0f98-4ea0-a969-965542d163f6",
  "WebsiteOrigin": "https://www.hgidoorbuilder.com/",
  "notes": "Customer comments: Call Friday\nDoor configuration:\ndoor style: Oak\nhardware:\n  finish: Black"
}
```

A visit that already has tracking adds only those keys, for example `"utm_source": "google"` and `"utm_content": "ad-a"`. An explicit email opt-in, which this form does not collect, would add `"EmailOptIn": true` and, when a real date was stored, `"EmailOptInDate"`.

## Proposed consent follow-up (do not build in this change)

If Euro-Tech wants marketing permission on the lead, add a separate unchecked checkbox whose words match the permission, store that answer on the lead (null when the question was not answered; do not default it), and pass only a stored true value into `eurotechLpAttribution`. Ask Lead Perfection whether the JSON value is boolean true or another token, and which date format they expect, before writing the column. Do not treat `preferred_contact_method` as an opt-in.

## Isolated validation and rollback

Use tests/sql/eurotechLpHarness.sql only with an empty disposable PostgreSQL 17 cluster. It creates fixture roles and only the columns needed from dealers and leads. It exercises the forward SQL, empty rollback, reapplication, constraints, privileges, read-only projection and claim lifecycle. PostgreSQL 17.12 also passed a two-connection race and rejected rollback with claims present. Hosted PostgREST, actual hosted role grants and the production schema were not exercised.

Before any authorized rollback, turn off both switches. The proposed rollback refuses to remove an enabled configuration or any existing claims. Preserve the ledger and reconcile all outcomes before planning a separate data-preserving rollback if the integration has been used. An empty rollback removes disabled settings as well.
