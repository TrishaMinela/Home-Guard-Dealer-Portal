# Visualizer Installation

Dealer Portal screen for copying a dealer’s standalone Door Builder link and the website embed snippet. A dealer opens the section, copies their own embed code, and pastes it into their website. There is no approved-domain list in the Portal.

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
| Framing | `/embed/:dealerSlug` for a valid public dealer can be embedded on any website. Standalone routes (`/` and `/:slug`) send no framing header. The Portal does not read `HGI_EMBED_ORIGINS` and does not record parent domains. |
| PSW source | Only slug `psw` reads `?source=`. Approved values: `peoriasiding`, `cramersiding`, `jbdsiding`, `americansidingandwindow`, `stjoesiding`, `prairiehomealliance`. Any other value, or any other dealer, leaves the source blank. |
| Compact embed | The embed route uses the compact finder layout from PR #71. The Portal preview draws that shape with the dealer’s saved logo and colors. It does not load the Door Builder. |

The installation screen does not name a pull request. A signed-in Home Guard admin, or a Dealer Admin checking their own slug, calls `/api/dealer-embed-availability`. That is a read-only GET, from the server, of `https://www.hgidoorbuilder.com/door-builder-v1.js` and `https://www.hgidoorbuilder.com/embed/<slug>`, with a four-second timeout and a one-minute cache. It does not request the standalone pages. It does not read `HGI_EMBED_ORIGINS` and it does not change Vercel.

Door Builder PR #71 at `3e9a926` removes `middleware.ts` and does not send `Content-Security-Policy` or `X-Frame-Options` on the embed. The Portal therefore does not look for `frame-ancestors`. Release uses the headers that remain:

- **Embed can be installed:** `/embed/<slug>` is 200 `text/html` with `Cache-Control: private, no-store`, and `/door-builder-v1.js` is 200 JavaScript (`public, max-age=300, must-revalidate`) whose body contains `hgi:measure`, `hgi:height`, and `data-hgi-door`. No framing header is required. `frame-ancestors 'none'` is not a missing route and is not reported as domain approval.
- **Embed not released:** either URL is a 404 (today’s production), the script is not that helper, or the HTML is the standalone shell (`200` with `Cache-Control: no-cache, max-age=0, must-revalidate` and no `private, no-store`). Status 200 by itself is not enough.
- **Availability not verified:** the check timed out or the network failed.

An unknown slug on that Door Builder commit uses the same embed headers, then the app says the dealer link is unavailable. That sentence is drawn by the app after load, so this check reports that the embed route is released. It does not decide whether the slug is an active dealer.

Dealer Members do not see the section and cannot check another dealership.

## Who can do what

| Person | Installation section |
| --- | --- |
| Super Admin and other Home Guard admins | View and copy any dealer they already open (Dealer Details > Visualizer) |
| Dealer Admin | Copy their own dealership only (Company Profile) |
| Dealer Member | No new page. Dashboard, Leads and Marketing Tools only |

Dealer Admins have no dealer picker. The snippet is built from the signed-in dealership. The availability API allows a Home Guard admin to check any slug and a Dealer Admin to check only their own slug. Another dealership returns 403.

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

## No domain table

The earlier proposed tables `dealer_embed_origins` and `dealer_embed_origin_audit` are not part of this change. They were never applied. Do not apply them. There is no domain API and no Super Admin domain form.

`/api/dealer-embed-availability` is a rewrite to the existing marketing-context function (`resource=embed-availability`). It does not add a Vercel function. The Portal stays within the 12-function limit.

## Deploy

Do these in order. None of them is done by this pull request.

1. Release Door Builder PR #71 onto the production `visualizer` branch and deploy that project so `/embed/<slug>` and `/door-builder-v1.js` are live. Until that ships, those URLs stay 404 and the Portal screen says the embed is not released. The standalone link still works. Do not set `HGI_EMBED_ORIGINS` for this feature.
2. Merge Portal PR #92 and deploy the Portal. That publishes the screen. It does not set env vars, apply SQL, or change the Door Builder.

After the embed is deployed, the screen follows the live check. It does not keep a hardcoded “not available” sentence.

## Rollback

Revert this Portal pull request. The Visualizer tab returns to the URL request only. Company Profile drops the installation card. No lead, branding, CRM, or database object depends on the new screen. Standalone dealer URLs stay as they are.
