# PSW single-use HubSpot test

For review only. Do not merge, deploy, arm or send without authorization.

The existing Validate Only action checks an entered address. Resend needs an enabled destination and a replayable failed delivery. The temporary actions use the existing POST /api/dealer-hubspot-webhook handler instead. They add no function, migration, cron, customer lead or normal delivery flag.

## Approval and deployment

1. Review the exact synthetic fixture in api/_lib/pswOneTimeTest.ts. Its SHA-256 is
   `485e88e0f8e5f53a538f596bc945128123a5c87809566e7584f613f4acc44e28`.
   Keep the fixed submitted_at, reserved .invalid address and marker HGI-PSW-1215.
   Test UUID `709227de-71d5-4e54-b165-bb5554022b6e` is the ledger and idempotency key only.
2. Before deployment, confirm the Portal and server use the pinned HGI project, the existing encryption key remains in place, the PSW destination is saved and off, and the Builder production DOOR_BUILDER_HUBSPOT_DELIVERY_ENABLED flag is absent or false. Portal cannot read a separate Vercel project's runtime flag. Verify it independently again immediately before sending. Never turn on either normal switch.
3. The existing ledger must retain the unique constraint on dealer_id, destination_type, submission_id and attempt_number. The existing resend RPC rejects null payloads. Confirm both and verify zero matching deliveries and leads. Stop if any prerequisite is missing.
4. After deployment approval, merge to Portal main and deploy through the normal production process. The draft branch disables automatic previews. With no PSW_TEST_WINDOW_START_UTC the controls are hidden and both actions refuse requests.
5. Coordinate a UTC start with Ianne and confirm suppression of follow-ups, sales routing, emails and texts on her side. After explicit window approval, set only the Portal production server variable PSW_TEST_WINDOW_START_UTC to the agreed ISO timestamp ending in Z. Deploy that configuration before the start. A single approved deployment can include the future window. It lasts 15 minutes from that timestamp. Do not use VITE_ or copy the encryption key. Old deployment URLs retain their own environment until expiration. Protect or revoke access to superseded deployments.
6. During the window, sign in as a Super Admin and refresh PSW → Leads → HubSpot Webhook. Select **Check saved test destination**. This checks the encrypted envelope, decryption, pinned host, public DNS, original destination revision, dealer and unused ID. No webhook or write occurs. A changed destination requires new review. Do not re-save the URL.
7. Only after separate send approval and confirmation from Ianne, type **SEND HGI-PSW-1215 ONCE** and select **Send one synthetic test** once. The server repeats the checks, claims attempt 1 with the operator ID and no replayable payload, then verifies the destination and window again. The transport permits one TLS POST, no redirects or retries and an eight-second timeout. No customer handler, Zapier, Sheets or HGI email workflow runs. HubSpot may create a contact or run downstream actions.

## Reconciliation and removal

Verify exactly one PSW ledger row for the UUID, attempt 1, timestamp, operator, status, HTTP code and sanitized error code. The normal destination summary is unchanged. A 2xx means HTTP acceptance only. Ianne should confirm one workflow run, the marker, peoriasiding, all 11 fields and the 7/5/4 multiline door sections. Verify no extra workflows or lead rows. Never reset a claim. Stop on failed, needs_review, attempting, missing outcome or a lost response and reconcile manually. No automatic or Portal resend is permitted.

The send control locks immediately. The unique ledger claim remains authoritative after refresh and across concurrent instances. Both actions close at window expiry. To retire early remove the window variable, redeploy and restrict the prior deployment. Remove the variable even after expiry. Revert this temporary PR in a reviewed cleanup deployment, retaining the claim and null payload. After removal, the generic UI may label a failed attempt as resendable, but the database RPC still rejects a null payload. Leave both normal switches off.

## Mock verification

Run npm run build and the following from the Portal project:

    node --import ./scripts/test-module-loader.mjs --test --experimental-strip-types tests/pswOneTimeTest.test.ts tests/dealerHubSpotWebhook.test.ts tests/doorBuilderLeadWebhook.test.ts tests/doorBuilderZapierContract.test.ts

The tests inject a disposable encryption key, simulated PostgREST responses, DNS and fake transport. No credentials or live requests are required.
