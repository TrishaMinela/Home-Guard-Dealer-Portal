# Visualizer Installation

Dealer Portal screen for copying a dealer’s standalone Door Builder link and the website embed snippet, and for recording the HTTPS origins a Super Admin has approved to frame that embed.

This continues Door Builder draft pull request [#71](https://github.com/TrishaMinela/Door-Builder-HGI-Assets/pull/71) (`codex/dealer-visualizer-embed`, base `visualizer`). That pull request is not modified here. The Portal does not deploy it.

## What already existed

- Each dealer already has a public slug and a standalone visualizer URL from `src/config/visualizer.ts` (`https://www.hgidoorbuilder.com/<slug>`).
- Dealer Details already has a Visualizer tab for the URL-change request. Company Profile already shows that address to Dealer Admins.
- Saved logos and colors stay on the dealer record. The embed does not add a second branding store. Standalone pages are unchanged.
- Prairie Home Alliance (`psw`) already has a separate HubSpot webhook on Dealer Details > Leads. This feature does not read or write that integration.
- Marketing Tools still has its own banner embed (an image link). That is not the visualizer iframe.

## Embed architecture (from Door Builder PR #71)

| Piece | Where it lives |
| --- | --- |
| Embed route | `https://www.hgidoorbuilder.com/embed/<dealerSlug>` |
| Resizing script | `https://www.hgidoorbuilder.com/door-builder-v1.js` (`hgi:measure` / `hgi:height`, version 1) |
| Who may frame it | Server-only Door Builder env `HGI_EMBED_ORIGINS`, a JSON map of slug to exact HTTPS origins. Middleware sets `Content-Security-Policy: frame-ancestors`. A missing or invalid list denies framing. Limit 32 origins per dealer. |
| PSW source | Only slug `psw` reads `?source=`. Approved values: `peoriasiding`, `cramersiding`, `jbdsiding`, `americansidingandwindow`, `stjoesiding`, `prairiehomealliance`. Any other value, a repeated value, or any other dealer leaves the source blank. |
| Compact embed | The embed route uses the compact finder layout from PR #71 (no site footer, content-sized height). The Portal preview draws that shape with the dealer’s saved logo and colors. It does not load the Door Builder. |

Saving a domain in the Portal does **not** update Vercel and does **not** change `HGI_EMBED_ORIGINS`. Automatic sync would require a Door Builder change (that app would have to read the Portal table, or the Portal would have to write the Door Builder project’s env and redeploy). Neither exists. The Portal therefore has no Active status. Every recorded origin is labeled **Recorded in Portal — not enforced**. A person turns it on by editing `HGI_EMBED_ORIGINS` by hand, keeping every other dealer’s keys, setting only this dealer’s array, and redeploying the Door Builder.

The screen does not copy a JSON object shaped like the whole variable. The Portal cannot read the live mapping, so a one-dealer object would invite someone to paste it over the setting and drop every other dealer. It copies merge steps instead: open the current value, keep every existing key, replace only this dealer’s array, save, and redeploy.

The installation screen does not name a pull request. A signed-in Home Guard admin, or a Dealer Admin checking their own slug, calls `/api/dealer-embed-availability`. That is a read-only GET, from the server, of `https://www.hgidoorbuilder.com/door-builder-v1.js` and `https://www.hgidoorbuilder.com/embed/<slug>`, with a four-second timeout and a one-minute cache. It does not read `HGI_EMBED_ORIGINS` and it does not change Vercel.

- **Embed not released:** the script is not the resizing helper, or the embed URL is a 404 or the normal site HTML. A 200 page without the embed cache (`private, no-store`) and a `frame-ancestors` header is the standalone shell, not the embed.
- **Domain approval required:** both responses are the real embed, and `frame-ancestors` is `'none'`. A blocked frame is not treated as a missing route.
- **Embed can be installed:** both responses are the real embed, and `frame-ancestors` lists exact `https` origins. Those origins are shown. The word Active is not used.
- **Availability not verified:** the check timed out, the network failed, or the headers could not be read.

Dealer Members do not see the section and cannot check another dealership.

## Who can do what

| Person | Installation code | Approved domains |
| --- | --- | --- |
| Super Admin (`is_billing_access_manager`) | Copy any dealer they already open | Add and remove that dealer’s origins |
| Other Home Guard staff on the Visualizer tab | Copy the code | No. The section says a Super Admin records domains |
| Dealer Admin | Copy their own dealership only (Company Profile) | No |
| Dealer Member | No new page. Dashboard, Leads and Marketing Tools only | No |

Dealer Admins have no dealer picker. The snippet is built from the signed-in dealership. The domain API requires a Super Admin and a single dealer id, and returns only that dealer’s rows.

## Example snippets

Eurotech:

```html
<iframe
  data-hgi-door
  title="Find and customize your door"
  src="https://www.hgidoorbuilder.com/embed/euro-tech"
  width="100%"
  height="820"
  style="display:block;border:0"
  allow="camera"
  referrerpolicy="no-referrer">
</iframe>
<script defer src="https://www.hgidoorbuilder.com/door-builder-v1.js"></script>
```

Standalone link: `https://www.hgidoorbuilder.com/euro-tech`

Prairie Home Alliance, one source at a time:

- `https://www.hgidoorbuilder.com/embed/psw?source=peoriasiding`
- `https://www.hgidoorbuilder.com/embed/psw?source=cramersiding`
- `https://www.hgidoorbuilder.com/embed/psw?source=jbdsiding`
- `https://www.hgidoorbuilder.com/embed/psw?source=americansidingandwindow`
- `https://www.hgidoorbuilder.com/embed/psw?source=stjoesiding`
- `https://www.hgidoorbuilder.com/embed/psw?source=prairiehomealliance`

The iframe and script tags are the same. Only the iframe `src` changes. Standalone link: `https://www.hgidoorbuilder.com/psw` (no source; source is for the embed).

No webhook URL, credential, or HubSpot field is included.

## Domain approval

1. Super Admin opens the dealer’s Visualizer tab and adds an exact HTTPS origin, for example `https://www.example.com`. Bare and `www` hosts are separate entries. Wildcards, paths, credentials, HTTP, and the default port are rejected.
2. The Portal records it as **Recorded in Portal — not enforced**, if the proposed table has been applied. Until then the screen says the origin was checked and not saved.
3. Copy the merge steps. They are prose, not a JSON document. Open the current `HGI_EMBED_ORIGINS`, keep every dealer key, and replace only this dealer’s array with the listed origins.
4. Redeploy the Door Builder. Framing changes only then. The Portal status does not flip to active, because this app cannot see that variable.

## Proposed database change (not applied)

`supabase/proposed/NOT_APPLIED_20261216140000_dealer_embed_origins.sql`

Do not run `supabase db push`. Apply that one file by name on HGI Portal Dev only after approval. Rollback file: `NOT_APPLIED_20261216140000_dealer_embed_origins_rollback.sql`.

The installation snippets work without the table. Only the saved domain list needs it.

`/api/dealer-embed-origins` is a rewrite to the existing marketing-context function (`resource=embed-origins`). It does not add a Vercel function. The handler uses the signed-in Super Admin’s own session, and row-level security is the second check. Dealer users receive no rows.

## Deploy

Do these in order. None of them is done by this pull request.

1. Release Door Builder PR #71 onto the production `visualizer` branch and deploy that project. Until this ships, `/embed` and `/door-builder-v1.js` stay 404 and the Portal screen says the embed is not available. Leave `HGI_EMBED_ORIGINS` unset or invalid so framing stays denied.
2. When a Super Admin should be able to save domains, apply `NOT_APPLIED_20261216140000_dealer_embed_origins.sql` by name on HGI Portal Dev (`udbcnpjtwhmjzpjjhoph`) only. Do not run `supabase db push`. Do not apply it to `bslpxnbyndvdrarhwwac`.
3. Merge Portal PR #92 and deploy the Portal. That publishes the screen. It does not set env vars and it does not enable framing.
4. For each approved dealer, edit the current `HGI_EMBED_ORIGINS` value: keep every existing dealer key, set only that dealer’s array, save, and redeploy the Door Builder. The Portal copy is merge steps, not a replacement document.

After the embed is deployed, the screen follows the live check. It does not keep a hardcoded “not available” sentence.

## Rollback

1. Revert this Portal pull request. The Visualizer tab returns to the URL request only. Company Profile drops the installation card. No lead, branding, or CRM behavior depends on the new screen.
2. If the proposed SQL was applied, run the rollback file by name. That deletes the recorded origin list. It does not change `HGI_EMBED_ORIGINS`.
3. To stop framing on the Door Builder, remove the dealer’s origins from `HGI_EMBED_ORIGINS` (or unset it) and redeploy. An invalid or missing list denies framing. Reverting PR #71 removes the embed route; standalone dealer URLs stay as they are.
