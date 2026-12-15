# Euro-Tech Door & Window • Lead Perfection LP Post v8.1

Disabled by default. No migration, deployment or test lead is part of this change.
The Portal DEV dealer lookup on 15 December 2026 returned active dealer
`f465dcd5-018b-4f48-a814-aa6072893144` (`euro-tech`) in project `udbcnpjtwhmjzpjjhoph`.
Do not reuse that ID in another project without verification.

## Before requesting a test

1. Obtain the integer **srs_id** from Euro-Tech or LP. The attached field table marks **utm_content** and **utm_term** required (1,000 each), while the UTM narrative says none are required. Get written confirmation for g234 and approved campaign values for submissions without tracking. Both fields are mandatory here and are fixed dealer values, not browser attribution. Do not use dummy values. Confirm sender Home Guard Industries, website origin, ZIP/phone conventions, Comments visibility and whether another Zap already feeds LP.
2. Review and test `supabase/proposed/NOT_APPLIED_eurotech_lp.sql` in an authorized isolated environment. Confirm anonymous and authenticated users cannot access either table and service-role claims are unique. The database holds campaign metadata and sanitized outcomes only. No LP password is specified. The destination is fixed in server code. Keep Supabase service keys server-only. Obtain separate migration and deployment approvals.
3. In Dealer Details → CRM, a Super Admin saves the approved settings disabled. Saving always disables delivery. Both Portal Supabase URLs must point to the pinned project. The Builder uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Verify the dealer again and keep LP_DELIVERY_ENABLED unset until authorized.
4. Agree on an isolated synthetic test, downstream effects (including Zapier and notifications), and an unused submission UUID. Set LP_ONLY_SUBMISSION_ID to that exact lowercase UUID before enabling either switch. Confirm separate authorization for the LP record, then enable saved settings and set the Builder server flag LP_DELIVERY_ENABLED=true only for the controlled window. Send once through the normal submission path. Disable both switches immediately after. An absent, empty, malformed or different UUID blocks delivery even if both switches are enabled. There is no unrestricted mode in this implementation. A broader rollout needs a separate code review and approval. Keep the approved UUID private until the controlled submission. The UUID gates delivery and does not verify the identity of the submitter.

## Access and reconciliation

Open Dealer Details → CRM → Lead Perfection → Delivery history. Filter by status and page through results, newest saved first. Refresh reads the ledger without sending anything. The view shows submission ID, saved, claimed and updated times, status and LP lead ID. Missing means no claim exists. It includes historical and intentionally excluded leads, so compare with the approved UUID and test window. Pending means the attempt has no recorded outcome. Uncertain corresponds to review in the database. Never assume that an absence of confirmation means LP did not receive the lead.

The Portal checks HGI admin membership plus the access manager flag returned by is_billing_access_manager(). The service-role API verifies the same manager membership for the authenticated user because auth.uid() would be unset on that client. A separate billing_internal_admins record is not required. The view and base tables have no browser role grants.


The Builder requests the inserted row only for eligible Euro-Tech submissions. Ignored duplicates return no row. A background task checks settings, inserts a unique pending claim, then posts once via HTTPS JSON to the fixed g234 addlead endpoint. No automatic retries, historical replay or resend control. A settings lookup or scheduling failure can leave a saved lead without a claim. Compare new Euro-Tech door_builder submissions against lp_deliveries by submission_id during the approved window.

Only HTTP 2xx with exact status OK and a numeric ID in the documented lead added message becomes succeeded. Verify lead_id against LP. For stale pending, review, missing outcomes or failed, reconcile with LP by LogNumber before considering any separately authorized manual action. Never clear a claim to force a retry. Invalid means validation stopped the POST. Correct source data before any new authorized attempt. No response body or duplicate contact payload is stored.

The full saved snapshot is formatted as indented labels. Up to 2,000 characters go in notes. Longer details up to 8,000 go in Comments with a pointer in notes. Above 8,000 read notes then Comments. Over 10,000 or an unsafe split is held as invalid. Limits use conservative UTF-16 lengths.

## Synthetic shape only

Null placeholders deliberately make this unsendable. The PDF requires an integer source ID.

```json
{
  "firstname": "Alex",
  "lastname": "Example",
  "email": "alex@example.invalid",
  "phone1": "2025550142",
  "zip": "01234",
  "sender": "Home Guard Industries",
  "srs_id": null,
  "LogNumber": "d13fe431-0f98-4ea0-a969-965542d163f6",
  "WebsiteOrigin": "https://www.hgidoorbuilder.com/",
  "notes": "Customer comments: Call Friday\nDoor configuration:\ndoor style: Oak\nhardware:\n  finish: Black",
  "utm_content": null,
  "utm_term": null
}
```

## Isolated validation and rollback

Use tests/sql/eurotechLpHarness.sql only with an empty disposable PostgreSQL 17 cluster. It creates fixture roles and only the columns needed from dealers and leads. It exercises the forward SQL, empty rollback, reapplication, constraints, privileges, read-only projection and claim lifecycle. PostgreSQL 17.12 also passed a two-connection race and rejected rollback with claims present. Hosted PostgREST, actual hosted role grants and the production schema were not exercised.

Before any authorized rollback, turn off both switches. The proposed rollback refuses to remove an enabled configuration or any existing claims. Preserve the ledger and reconcile all outcomes before planning a separate data-preserving rollback if the integration has been used. An empty rollback removes disabled settings as well.
