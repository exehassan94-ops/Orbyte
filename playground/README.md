# Orbyte introductory website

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

Keep the developer name in [pages.js](pages.js) in sync with the author in
[package.json](../package.json). Edit `developer` in [App.jsx](src/App.jsx)
to change the email or phone number. These details appear in the public repository,
generated HTML and JavaScript bundle. Run
`node --test tests/integration/playground.test.js` to check the contact links,
navigation and assets through Orbyte's HTTP engine.

## Render free web service

The repository's [Render Blueprint](../render.yaml) defines one Free Node
web service. Use the repository root as the working directory so the
website can import Orbyte's engine from `src/`. The build installs the
locked website dependencies, including the build tool, and generates
`playground/dist/`. No database, disk or custom domain is required.

Render sets `RENDER=true` and supplies `PORT`. On Render, the start command
serves prebuilt assets on `0.0.0.0` using Orbyte. Locally it keeps the
loopback address and optional command-line port. The health check requests
`/` so a missing home page fails the check. Render handles public HTTPS.

Before creating a service, make sure the intended changes are on GitHub
and review the Blueprint preview. Use a free workspace without a payment
method and confirm the instance is **Free**. Stop if prompted for payment.
The Blueprint disables automatic service deploys. Use the assigned
`onrender.com` URL and check the home page, interactive examples and CSS
after deployment. [Free services](https://render.com/docs/free) can sleep
after 15 idle minutes and have monthly allowances.

## Search and public routes

The build reads the production URL from the root package's `homepage`.
The [page list](pages.js) drives canonical links, the sitemap and the public
allowlist. Add new guides there and register their body in [Docs.jsx](src/Docs.jsx).
Each page needs a unique title, description and slash-terminated path.
The homepage hydrates after rendering. The guides work without JavaScript.
Hash links, redirects, verification files, repository documents and assets
stay out of the sitemap. GitHub hosts the longer reference documents.

Keep [Google's verification file](public/google970fbb28caf0d059.html) in
the public assets permanently, including after verification. The build copies it
byte for byte and generates `robots.txt` and `sitemap.xml` in `dist/`.
The social banner is for link previews and isn't loaded as a page image.

### Deployment checklist

1. Run `npm --prefix playground run build` and `npm test` from the repository root.
   Commit the source files, including the verification file. Leave generated
   output out of Git. Push to `main` when ready and check GitHub Actions.
2. In the [Render dashboard](https://dashboard.render.com/), open the existing
   **orbyte** service and select **Manual Deploy → Deploy latest commit**.
   Check the commit and wait for **Live**. Keep the current build and start
   commands in [render.yaml](../render.yaml). See [Render deploys](https://render.com/docs/deploys).
3. Open the [verification file](https://orbyte-qs8g.onrender.com/google970fbb28caf0d059.html)
   in a private window. Confirm HTTP 200 without a redirect or sign-in and
   exactly `google-site-verification: google970fbb28caf0d059.html`.
   Check [robots.txt](https://orbyte-qs8g.onrender.com/robots.txt) and
   [sitemap.xml](https://orbyte-qs8g.onrender.com/sitemap.xml). Open each
   listed URL directly. Confirm HTTPS, HTTP 200 and the expected canonical link.
4. Check the guides in Google's [Rich Results Test](https://search.google.com/test/rich-results)
   and the homepage in the [Schema.org validator](https://validator.schema.org/).

### Google Search Console checklist

1. In [Search Console](https://search.google.com/search-console), select the
   URL-prefix property `https://orbyte-qs8g.onrender.com/`. Choose **HTML file**
   and **Verify**. A Domain property requires DNS verification. Use the
   URL-prefix option for this file. See [ownership verification](https://support.google.com/webmasters/answer/9008080).
2. Under **Indexing → Sitemaps**, enter `sitemap.xml` after the site prefix.
   If the field has no prefix, use the complete sitemap URL linked above.
   Select **Submit** and check for **Success** in the
   [Sitemaps report](https://support.google.com/webmasters/answer/7451001).
3. Paste the full homepage URL into **URL inspection**. Choose **Test live URL**.
   Check that crawling and indexing are allowed and inspect the returned HTML.
   Select **Request indexing** for new or updated content. Repeat for
   [Documentation](https://orbyte-qs8g.onrender.com/docs/),
   [What is Orbyte?](https://orbyte-qs8g.onrender.com/docs/what-is-orbyte/),
   [Getting started](https://orbyte-qs8g.onrender.com/docs/getting-started/),
   [Routing](https://orbyte-qs8g.onrender.com/docs/routing/) and
   [Middleware](https://orbyte-qs8g.onrender.com/docs/middleware/).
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

The website serves only the public files listed in `assets.js`. Never put
credentials in client code, public assets or build definitions. Contact
details in the footer are public. The site has no accounts, cookies,
database or write endpoints. The listener accepts zero body bytes, caps
each connection at 100 requests and applies 10-second request and idle
timeouts. These limits apply only to the website.

Render handles HTTP redirects and TLS. The site sends a one-year HSTS policy
on Render. Local previews use HTTP. The content security policy blocks
outbound script connections, form submissions and framing.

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
| Site logo | [orbyte-logo.png](public/assets/brand/orbyte-logo.png) | 1254 × 1254 |
| Banner | [orbyte-banner.png](public/assets/brand/orbyte-banner.png) | 2172 × 724 |
| Browser tab icon | [orbyte-favicon.png](public/assets/brand/orbyte-favicon.png) | 1254 × 1254 |

The original images remain intact. A compact [vector mark](public/assets/brand/mark.svg)
based on the logo appears in navigation. The square PNG serves as the favicon. The
[server illustration](public/assets/server.svg) uses the same geometry.
