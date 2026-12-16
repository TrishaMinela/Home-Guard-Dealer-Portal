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

Saving a domain in the Portal does **not** update Vercel and does **not** change `HGI_EMBED_ORIGINS`. Automatic sync would require a Door Builder change (that app would have to read the Portal table, or the Portal would have to write the Door Builder project’s env and redeploy). Neither exists. The Portal therefore has no “active” status. Every recorded origin stays **Pending Door Builder release** until a person merges that exact origin into `HGI_EMBED_ORIGINS` and redeploys the Door Builder.

The embed route itself is not on the production `visualizer` branch until PR #71 is released. The installation screen says that. Copying the snippet before that release does not show the visualizer.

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
2. The Portal records it as **Pending Door Builder release**, if the proposed table has been applied. Until then the screen says the origin was checked and not saved.
3. Copy the dealer’s JSON fragment. It is one key, not the whole variable. Merge it into the existing `HGI_EMBED_ORIGINS` value in the Door Builder project. Replacing the whole variable with the fragment would drop other dealers.
4. Redeploy the Door Builder. Framing changes only then. The Portal status does not flip to active, because this app cannot see that variable.

Example fragment (not a production value):

```json
{"euro-tech":["https://eurotech.example"]}
```

## Proposed database change (not applied)

`supabase/proposed/NOT_APPLIED_20261216140000_dealer_embed_origins.sql`

Do not run `supabase db push`. Apply that one file by name on HGI Portal Dev only after approval. Rollback file: `NOT_APPLIED_20261216140000_dealer_embed_origins_rollback.sql`.

The installation snippets work without the table. Only the saved domain list needs it.

`/api/dealer-embed-origins` is a rewrite to the existing marketing-context function (`resource=embed-origins`). It does not add a Vercel function. The handler uses the signed-in Super Admin’s own session, and row-level security is the second check. Dealer users receive no rows.

## Deploy

1. Merge this Portal pull request when it is ready. That publishes the installation screen. It does not enable framing and it does not set env vars.
2. Release Door Builder PR #71 to the `visualizer` production branch when its own checks and origin approvals are done. Until then the embed URL is not served.
3. After the origins for a dealer are approved, set `HGI_EMBED_ORIGINS` on the Door Builder project (server-only, per environment) and redeploy that project. Do not put webhook URLs or other secrets in that variable.

## Rollback

1. Revert this Portal pull request. The Visualizer tab returns to the URL request only. Company Profile drops the installation card. No lead, branding, or CRM behavior depends on the new screen.
2. If the proposed SQL was applied, run the rollback file by name. That deletes the recorded origin list. It does not change `HGI_EMBED_ORIGINS`.
3. To stop framing on the Door Builder, remove the dealer’s origins from `HGI_EMBED_ORIGINS` (or unset it) and redeploy. An invalid or missing list denies framing. Reverting PR #71 removes the embed route; standalone dealer URLs stay as they are.
