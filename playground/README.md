# Orbyte introductory website

## Browser regression checks

With Google Chrome installed, run `npm --prefix playground ci`,
`npm --prefix playground run build` and `node scripts/browser.js` from the
repository root. Set `CHROME_BIN` to the Chrome executable if it is outside
the standard Windows installation or unavailable as `google-chrome` on PATH.

The check serves the built files on loopback using Orbyte and a temporary
Chrome profile. It checks all published pages in 390 and 1440 pixel frames,
and the 404 template, including heading count, stylesheet loading, horizontal overflow and
documentation breadcrumbs. It exercises React stage and example selection,
checks Copy button labels and tests opening and dismissing mobile navigation.
This exercises browser behavior without comparing screenshots or modifying
the published build. Run the build again after changing the website.

## Local preview

From the repository root, run the following commands.

```sh
npm --prefix playground ci
node playground/server.js
```

Repeat the install only after a lockfile change or on a fresh checkout. Open
[localhost on port 3000](http://127.0.0.1:3000/). Append a port to change it.
Use Ctrl+C to stop the server. Restart after editing files because Orbyte
checks static assets against its startup inventory. The quick-start examples
use port 8080 independently.

The website has its own package and lockfile. Local startup runs `build.js` to
pre-render the React components in `src/` and bundle the client for hydration.
Orbyte serves only `dist/`. Run `npm --prefix playground run build` for a
standalone build. Edit the components, CSS and SVG sources, never the output.

The hero scatters text within reserved areas on wide screens and uses a
stacked layout on smaller screens. The cursor ring and trailing dots are
enabled for mouse input with fine pointer and hover support. Reduced motion
disables the cursor effect and server animation.

The 404 page shares the homepage cursor logic in `src/cursor.js`. Its own
small module, `src/missing.js`, rotates the robot's messages. Click the bubble
to change the message or pause animation to stop automatic updates. Reduced
motion keeps the robot still and leaves message changes under manual control.

Keep the developer name in [pages.js](pages.js) in sync with the author in
[package.json](../package.json). Edit `developer` in [App.jsx](src/App.jsx)
to change the email or phone number. These details appear in the public repository,
generated HTML and JavaScript bundle. Run
`node --test tests/integration/playground.test.js` to check the contact links,
navigation and assets through Orbyte's HTTP engine.

## Render Static Site

The public site uses Render's free static CDN. Build from the repository root
with the command in [render.yaml](../render.yaml) and publish only
`playground/dist`. Keep the root directory blank and avoid a catch-all rewrite.

The build fingerprints JavaScript and CSS under `/bundles/`. Apply the
`Cache-Control: public, max-age=31536000, immutable` rule in `render.yaml`
only to `/bundles/*`. For manually configured services, mirror the rule in
the Render dashboard. Leave HTML and stable URLs revalidatable. Orbyte previews
apply the same immutable policy only to current bundles whose filename hash
matches the digest recorded during the static file scan.
After deployment check the live bundle headers and confirm an unknown URL
returns HTTP 404 with the generated `404.html` page and working recovery links.
The existing site is managed manually. Do not create a duplicate Blueprint.
Keep the workspace on Hobby without a card and monitor included usage.

The original Render Node service redirects known page URLs to the canonical
origin when awake. The hostname and effective HTTPS port must both match
to serve pages directly. An omitted port equals 443. A different port
redirects to the configured origin, preserving the path and query.
The verification file stays
available on both hosts.
Local previews continue to use Orbyte.

## Search and public routes

The build defaults to the root package's `homepage`. For a custom domain,
set `ORBYTE_CANONICAL_ORIGIN` to a bare HTTPS origin on both the static build
and legacy service. Rebuild and restart after changing it. Paths, credentials,
queries and fragments are rejected. This setting does not configure DNS.

The latest tag and npm and GitHub links follow [published.json](published.json).
After publication, run `npm run check:release -- --record-published` from the
repository root and follow the [release checks](../docs/release.md).
Optional release descriptions in [pages.js](pages.js) apply only to their
matching version. Unlisted versions use generic release text.
The [page list](pages.js) drives canonical links, the sitemap and the public
allowlist. Add new guides there and register their body in [Docs.jsx](src/Docs.jsx).
Each page needs a unique title, description and slash-terminated path.
The homepage hydrates after rendering. The guides work without JavaScript.
Hash links, redirects, verification files, repository documents and assets
stay out of the sitemap. GitHub hosts the longer reference documents.

Keep [Google's verification file](public/google970fbb28caf0d059.html) and
[Bing's original XML](public/BingSiteAuth.xml) in the public assets and
the `copiedAssets` list permanently, including after verification. The build copies both
byte for byte and generates `robots.txt` and `sitemap.xml` in `dist/`.
After deploying, check that [BingSiteAuth.xml](https://orbyte-server.onrender.com/BingSiteAuth.xml)
returns HTTP 200 and the original XML without a redirect. Then select Verify in
Bing Webmaster Tools and submit the [sitemap](https://orbyte-server.onrender.com/sitemap.xml).
The social banner is for link previews and isn't loaded as a page image.

### IndexNow

Generate a unique 32-character lowercase hexadecimal key using
`node -p "require('node:crypto').randomBytes(16).toString('hex')"`.
Set the same `INDEXNOW_KEY` in the Render static site's build environment
and the GitHub Actions repository secrets. Never reuse a password or API
credential. The [IndexNow protocol](https://www.indexnow.org/documentation)
requires a publicly accessible ownership file at `/<key>.txt`.

Redeploy the static site, then run the IndexNow workflow on main. It checks
the ownership file and live canonical pages daily at 05:37 UTC. The first
run or a cache miss submits all eligible pages. Later runs compare HTML
hashes and submit changed or new pages. Removed URLs need separate handling.
An accepted notification does not guarantee indexing.

### Deployment checklist

1. Run `npm --prefix playground run build` and `npm test` from the repository root.
   Commit the source files, including the verification file. Leave generated
   output out of Git. Push to `main` when ready and check GitHub Actions.
2. In the [Render dashboard](https://dashboard.render.com/), open the existing
   **orbyte-server** service and select **Manual Deploy → Deploy latest commit**.
   Check the commit and wait for **Live**. Keep the current build and publish
   commands in [render.yaml](../render.yaml). See [Render deploys](https://render.com/docs/deploys).
3. Open the [verification file](https://orbyte-server.onrender.com/google970fbb28caf0d059.html)
   in a private window. Confirm HTTP 200 without a redirect or sign-in and
   exactly `google-site-verification: google970fbb28caf0d059.html`.
   Check [robots.txt](https://orbyte-server.onrender.com/robots.txt) and
   [sitemap.xml](https://orbyte-server.onrender.com/sitemap.xml). Open each
   listed URL directly. Confirm HTTPS, HTTP 200 and the expected canonical link.
4. Check the guides in Google's [Rich Results Test](https://search.google.com/test/rich-results)
   and the homepage in the [Schema.org validator](https://validator.schema.org/).

### Google Search Console checklist

1. In [Search Console](https://search.google.com/search-console), select the
   URL-prefix property `https://orbyte-server.onrender.com/`. Choose **HTML file**
   and **Verify**. A Domain property requires DNS verification. Use the
   URL-prefix option for this file. See [ownership verification](https://support.google.com/webmasters/answer/9008080).
2. Under **Indexing → Sitemaps**, enter `sitemap.xml` after the site prefix.
   If the field has no prefix, use the complete sitemap URL linked above.
   Select **Submit** and check for **Success** in the
   [Sitemaps report](https://support.google.com/webmasters/answer/7451001).
3. Paste the full homepage URL into **URL inspection**. Choose **Test live URL**.
   Check that crawling and indexing are allowed and inspect the returned HTML.
   Select **Request indexing** for new or updated content. Repeat for
   [Documentation](https://orbyte-server.onrender.com/docs/),
   [What is Orbyte?](https://orbyte-server.onrender.com/docs/what-is-orbyte/),
   [Getting started](https://orbyte-server.onrender.com/docs/getting-started/),
   [Routing](https://orbyte-server.onrender.com/docs/routing/) and
   [Middleware](https://orbyte-server.onrender.com/docs/middleware/).
   A live test or request does not confirm indexing. Check the indexed result
   later in [URL inspection](https://support.google.com/webmasters/answer/9012289).
4. Review **Indexing → Pages** for submitted URLs. Inspect affected pages,
   check Render logs for timeouts and 5xx errors, and check paths, the allowlist,
   robots directives and canonicals for unexpected exclusions. Fix the cause,
   redeploy, retest and use **Validate fix** where available. Intentional
   redirects and missing URLs can remain excluded. See the
   [Page indexing report](https://support.google.com/webmasters/answer/7440203).
5. Under **Experience → Core Web Vitals**, compare mobile and desktop LCP,
   INP and CLS when [field data](https://support.google.com/webmasters/answer/9205520)
   becomes available. Use [PageSpeed Insights](https://pagespeed.web.dev/)
   for lab diagnostics. Under **Performance → Search results**, compare
   impressions, clicks, click-through rate and position by page and query.

## Website security

The local preview serves only the public files listed in `assets.js`. Never put
credentials in client code, public assets or build definitions. Contact
details in the footer are public. The site has no accounts, cookies,
database or write endpoints. The listener accepts zero body bytes, caps
each connection at 100 requests and applies 10-second request and idle
timeouts. These limits apply only to the Node listener.

Render handles HTTPS. Configure static response headers in the dashboard as listed in render.yaml. Local previews use HTTP.

Run `npm audit`, `npm --prefix playground audit` and
`npm --prefix tests/types audit` from the repository root to check all
three lockfiles.

## Dependencies and notices

React and React DOM 19.3.1 and Scheduler 0.28.0 use the MIT license.
The build copies their licenses into `dist/notices.txt`, linked in the footer.
The MIT-licensed esbuild-wasm 0.28.2 runs only during the build. These packages
stay out of the Orbyte engine and its npm archive.

## Brand assets

| Use | Original design file | Original size |
| --- | --- | --- |
| Site logo | [orbyte-logo.png](design/orbyte-logo.png) | 1254 × 1254 |
| Banner | [orbyte-banner.png](design/orbyte-banner.png) | 2172 × 724 |
| Browser tab icon | [orbyte-favicon.png](design/orbyte-favicon.png) | 1254 × 1254 |

The build publishes a 96 × 96 PNG favicon under 20 KB and a full-resolution
indexed PNG sharing banner under 500 KB from `public/assets/brand/`.
The build also wraps that PNG in `/favicon.ico` for clients that request the default icon.
Navigation uses the compact [vector mark](public/assets/brand/mark.svg).
The original PNG logo stays out of the build. The
[server illustration](public/assets/server.svg) uses the same geometry.
