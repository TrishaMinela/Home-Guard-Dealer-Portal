# Euro-Tech Door & Window • Lead Perfection LP Post v8.1

Disabled by default. No migration, deployment or test lead is part of this change.
The Portal DEV dealer lookup on 15 December 2026 returned active dealer
`f465dcd5-018b-4f48-a814-aa6072893144` (`euro-tech`) in project `udbcnpjtwhmjzpjjhoph`.
Do not reuse that ID in another project without verification.

## Before requesting a test

1. Euro-Tech’s **srs_id** is **710**, confirmed by Pedro at Eurotech. It is the default and the only allowed value on `lp_settings`. Do not substitute another source id. Visit tracking is optional. Pedro said to send whatever tracking the customer’s visit already has, and not to invent campaign values when it has none. `utm_content` and `utm_term` are no longer required dealer settings. The screen does not ask for them, and a save stores null rather than a placeholder. Confirm sender Home Guard Industries, website origin, ZIP/phone conventions, Comments visibility and whether another Zap already feeds LP.
2. Review and test `supabase/proposed/NOT_APPLIED_eurotech_lp.sql` in an authorized isolated environment. Do not apply it to HGI Portal Dev as part of this change. Applying that one file later would create the LP tables and view, restrict them to Euro-Tech, default `srs_id` to 710, and leave the UTM columns null. It inserts no settings row and turns nothing on. The first Super Admin save writes the row. Confirm anonymous and authenticated users cannot access either table and service-role claims are unique. No LP password is specified. The destination is fixed in server code. Keep Supabase service keys server-only. Obtain separate migration and deployment approvals.
3. In Dealer Details → CRM, a Super Admin can save the source id. Saving always stores delivery as off. The screen has no control that turns delivery on, and the API refuses an enable request. Both Portal Supabase URLs must point to the pinned project. The Builder uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Verify the dealer again and keep LP_DELIVERY_ENABLED unset. Turning delivery on needs a separate reviewed change.
4. Agree on an isolated synthetic test, downstream effects (including Zapier and notifications), and an unused submission UUID. Set LP_ONLY_SUBMISSION_ID to that exact lowercase UUID before enabling either switch. Confirm separate authorization for the LP record, then enable saved settings and set the Builder server flag LP_DELIVERY_ENABLED=true only for the controlled window. Send once through the normal submission path. Disable both switches immediately after. An absent, empty, malformed or different UUID blocks delivery even if both switches are enabled. There is no unrestricted mode in this implementation. A broader rollout needs a separate code review and approval. Keep the approved UUID private until the controlled submission. The UUID gates delivery and does not verify the identity of the submitter.

## Access and reconciliation

Open Dealer Details → CRM → Lead Perfection → Delivery history. Filter by status and page through results, newest saved first. Refresh reads the ledger without sending anything. The view shows submission ID, saved, claimed and updated times, status and LP lead ID. Missing means no claim exists. It includes historical and intentionally excluded leads, so compare with the approved UUID and test window. Pending means the attempt has no recorded outcome. Uncertain corresponds to review in the database. Never assume that an absence of confirmation means LP did not receive the lead.

The Portal checks HGI admin membership plus the access manager flag returned by is_billing_access_manager(). The service-role API verifies the same manager membership for the authenticated user because auth.uid() would be unset on that client. A separate billing_internal_admins record is not required. The view and base tables have no browser role grants.


The Builder requests the inserted row only for eligible Euro-Tech submissions. Ignored duplicates return no row. A background task checks settings, inserts a unique pending claim, then posts once via HTTPS JSON to the fixed g234 addlead endpoint. No automatic retries, historical replay or resend control. A settings lookup or scheduling failure can leave a saved lead without a claim. Compare new Euro-Tech door_builder submissions against lp_deliveries by submission_id during the approved window.

Only HTTP 2xx with exact status OK and a numeric ID in the documented lead added message becomes succeeded. Verify lead_id against LP. For stale pending, review, missing outcomes or failed, reconcile with LP by LogNumber before considering any separately authorized manual action. Never clear a claim to force a retry. Invalid means validation stopped the POST. Correct source data before any new authorized attempt. No response body or duplicate contact payload is stored.

The full saved snapshot is formatted as indented labels. Up to 2,000 characters go in notes. Longer details up to 8,000 go in Comments with a pointer in notes. Above 8,000 read notes then Comments. Over 10,000 or an unsafe split is held as invalid. Limits use conservative UTF-16 lengths.

## Tracking

`eurotechLpAttribution` in `api/_lib/leadPerfection.ts` builds the Euro-Tech source id and visit tracking for an LP body. It does not post anything. Door Builder draft #68 posts the lead. Empty tracking keys are left off the JSON. They are not sent as null or as an empty string. Saved dealer settings are not copied in as campaign defaults.

The Portal lead record has room for `utm_source`, `utm_medium`, `utm_campaign`, and `utm_content`. It does not have a `utm_term` column. Door Builder #68 remembers and forwards only `utm_content` and `utm_term`, and only when the Euro-Tech page URL actually had that value. It does not send source, medium, or campaign. A Euro-Tech quote therefore omits those three. If a stored lead already has one of the Portal fields, that real value can be included. A blank value is omitted.

## Quote contact checkbox

Door Builder draft #68, commit `cc4c10d`, stores the quote checkbox inside the lead’s `door_configuration` JSON. It does not add a column. The key is `contactConsent`, next to `configuration`:

```json
{
  "schemaVersion": 1,
  "configuration": {},
  "contactConsent": {
    "accepted": true,
    "wording": "I agree to be contacted about this door configuration.",
    "recordedAt": "2026-12-16T20:40:00.000Z"
  }
}
```

`accepted` is the real checkbox state. `wording` is the sentence the customer saw. `recordedAt` is the server time. When there is no answer, Door Builder leaves `contactConsent` out. It does not store null. Older leads may have no `schemaVersion` wrapper. The Portal reads the key for Euro-Tech leads only. Checked and Unchecked need all three fields. A missing key, an older configuration, a null configuration, or a malformed value shows Not captured, and the wording and time stay hidden. Other dealers’ lead screens do not show the line. The lead list query does not ask for a new column.

This checkbox is about the quote. It is not marketing permission. The LP body does not receive HasConsent, CallOptIn, TextOptIn, EmailOptIn, or their dates. Those fields are not set to yes.

## Zapier routes to check before any Lead Perfection test

Two existing Zapier routes can also receive an Euro-Tech quote. Neither was changed.

1. The shared Home Guard Zapier hook. Door Builder sends every dealer’s quote there, including Euro-Tech.
2. Euro-Tech’s own Door Builder hook in `dealer_door_builder_webhooks`. It is verified, the host is `hooks.zapier.com`, and it had 2 successful test deliveries on 16 December 2026.

Before direct Lead Perfection delivery is turned on, someone must confirm in Zapier that neither Zap creates a Lead Perfection record, and decide whether to keep the email notification Zap. Sending the quote email by itself does not answer that question. Lead Perfection could still create a record if it reads Euro-Tech’s info@ inbox, or if one of these Zaps also posts to Lead Perfection.

Ask Pedro whether Lead Perfection automatically imports leads from Euro-Tech’s info@ email inbox.

Still open with Lead Perfection: written confirmation that an optional field should be left out when it has no value, which UTM names they expect (Door Builder sends content and term only; the Portal lead record can also hold source, medium, and campaign), and whether they treat LogNumber as a duplicate.

The proposed SQL does not create, change, or drop `media_assets` or the Media Library deletion trigger on `storage.objects`. Those objects come from the separate Media Library proposal, commit `521f31d`. Rolling the Lead Perfection file back removes only the Lead Perfection tables, view, and claim function.

## Proposed marketing opt-in (not active)

A separate marketing checkbox is only a proposal. It is not on the form, not in the database, and not in the LP body. If Euro-Tech later wants it, add an unchecked box whose words match the permission, store the answer without a default, and ask Lead Perfection for the yes token and the date format before sending it.

## Other ways an Euro-Tech lead can leave the Portal

This Portal code does not post to Lead Perfection. The proposed tables do not post anywhere, and delivery defaults to off. These existing paths can still carry an Euro-Tech lead. None of them were changed:

- Door Builder sends every dealer’s quote, including Euro-Tech, to the Home Guard Zapier catch hook, and to that dealer’s extra Zapier hooks when those environment values exist. Euro-Tech has no AB, WDM, or UHR extra hook in that code.
- Euro-Tech’s saved Door Builder hook in `dealer_door_builder_webhooks` is the second Zapier route. See the section above. It was not changed.
- Dealer Details → CRM still shows the generic CRM card (including Opta) for Euro-Tech, the same as for any dealer. A saved, enabled CRM row would deliver through that existing path.
- The direct HubSpot card and payload are limited to Prairie Home Alliance (`psw`). Euro-Tech does not get that screen.
- Email notifications and the public lead save stay on their current paths. They do not call Lead Perfection.
- Door Builder’s own Lead Perfection post, behind both off switches, is the only new LP route. It is in the companion draft, not in this Portal.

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

A Door Builder visit that has tracking adds only the fields that visit had, for example `"utm_content": "banner"`. Source, medium, and campaign stay off that message unless a stored lead already has them. Marketing opt-in fields are not in this body.

## Isolated validation and rollback

Use tests/sql/eurotechLpHarness.sql only with an empty disposable PostgreSQL 17 cluster. It creates fixture roles and only the columns needed from dealers and leads. It exercises the forward SQL, empty rollback, reapplication, constraints, privileges, read-only projection and claim lifecycle. PostgreSQL 17.12 also passed a two-connection race and rejected rollback with claims present. Hosted PostgREST, actual hosted role grants and the production schema were not exercised.

Before any authorized rollback, turn off both switches. The proposed rollback refuses to remove an enabled configuration or any existing claims. Preserve the ledger and reconcile all outcomes before planning a separate data-preserving rollback if the integration has been used. An empty rollback removes disabled settings as well.
